"""Check the API's zip package the way Lambda would use it (needs Docker).

Starts the package in AWS's own emulator, with the settings from
healall-api.yml, runs the migrations on an empty database with it, and asks for
a page that reads that database. Run from anywhere:

    python3 infra/aws/api/test_lambda_zip.py
"""

import json
import pathlib
import subprocess
import sys
import time
import urllib.error
import urllib.request

import yaml

HERE = pathlib.Path(__file__).resolve().parent
BACKEND = HERE.parents[2] / "backend"
NAMES = ("healall-zip-db", "healall-zip-api")
DATABASE = "postgresql+asyncpg://postgres:changeme@localhost:5432/postgres"
TEST_KEYS = {
    "APP_SECRET_KEY": "ci-test-app-secret-key-not-for-production",
    "JWT_SECRET_KEY": "ci-test-jwt-secret-key-not-for-production",
    "DATABASE_URL": DATABASE,
}


class Template(yaml.SafeLoader):
    pass


Template.add_multi_constructor("!", lambda _loader, tag, node: {f"!{tag}": _plain(node)})


def _plain(node):
    if isinstance(node, yaml.ScalarNode):
        return node.value
    if isinstance(node, yaml.SequenceNode):
        return [_plain(item) for item in node.value]
    return {_plain(key): _plain(value) for key, value in node.value}


def docker(*args, **kwargs):
    return subprocess.run(["docker", *args], check=True, text=True, **kwargs)


def build(target):
    tag = f"healall-zip-{target}"
    docker("buildx", "build", "--load", "--platform", "linux/amd64", "--target", target, "-t", tag,
           "-f", str(BACKEND / "Dockerfile.lambda-zip"), str(BACKEND))
    return tag


def invoke(event):
    request = urllib.request.Request(
        "http://localhost:8080/2015-03-31/functions/function/invocations", json.dumps(event).encode()
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)


def get(path):
    event = json.loads((HERE / "health-event.json").read_text())
    event["rawPath"] = event["requestContext"]["http"]["path"] = path
    return invoke(event)


def main():
    functions = yaml.load((HERE / "healall-api.yml").read_text(), Template)["Resources"]
    image, packed = (functions[name]["Properties"] for name in ("ApiFunction", "ZipFunction"))
    settings = dict(packed["Environment"]["Variables"])
    own = {name: settings.pop(name) for name in (
        "DEPLOY_ID", "AWS_LAMBDA_EXEC_WRAPPER", "PORT", "AWS_LWA_READINESS_CHECK_PATH", "AWS_LWA_ASYNC_INIT")}
    assert settings == image["Environment"]["Variables"], "the two functions' settings differ"
    for name in ("Architectures", "MemorySize", "Timeout", "Role"):
        assert packed[name] == image[name], f"the two functions' {name} differ"
    print("ok: both functions have the same settings")

    migrate, emulator = build("migrate"), build("emulator")
    docker("run", "-d", "--name", NAMES[0], "--network", "host", "-e", "POSTGRES_PASSWORD=changeme",
           "public.ecr.aws/docker/library/postgres:15-alpine", stdout=subprocess.DEVNULL)
    for _ in range(30):
        ready = subprocess.run(["docker", "exec", NAMES[0], "pg_isready", "-h", "localhost"], capture_output=True)
        if ready.returncode == 0:
            break
        time.sleep(1)
    keys = [part for name, value in TEST_KEYS.items() for part in ("-e", f"{name}={value}")]
    docker("run", "--rm", "--network", "host", *keys, migrate)
    print("ok: migrations run from the zip's packages")

    start = [part for name, value in own.items() if name != "DEPLOY_ID" for part in ("-e", f"{name}={value}")]
    # Port 8080 belongs to the emulator outside the container and to the app inside it on Lambda.
    docker("run", "-d", "--name", NAMES[1], "--read-only", "--tmpfs", "/tmp", "--user", "1000",
           "--add-host", "host.docker.internal:host-gateway", "-p", "8080:8080",
           *keys, "-e", "DATABASE_URL=" + DATABASE.replace("localhost", "host.docker.internal"),
           *start, "-e", "PORT=8000", "-e", "AWS_LAMBDA_FUNCTION_NAME=healall-api-test-zip", emulator,
           stdout=subprocess.DEVNULL)
    time.sleep(2)
    answer = get("/health")
    assert answer["statusCode"] == 200 and "healthy" in answer["body"], answer
    print("ok: /health answers")
    answer = get("/v1/public/stats")
    assert answer["statusCode"] == 200, answer
    print("ok: a page that reads the database answers")
    answer = invoke({"source": "healall.keepalive"})
    assert answer.get("statusCode", 200) == 200, answer
    print("ok: the keep-awake timer is answered")


if __name__ == "__main__":
    try:
        main()
    except BaseException:
        subprocess.run(["docker", "logs", "--tail", "80", NAMES[1]])
        raise
    finally:
        subprocess.run(["docker", "rm", "-f", *NAMES], capture_output=True)
