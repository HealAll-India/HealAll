import json, pathlib, statistics as st, subprocess as sp, sys, time, urllib.request
EVENT = pathlib.Path("infra/aws/api/health-event.json").read_bytes()
BASE = ["--cpus=1", "--memory=1769m", "-p", "9000:9000", "-v", "/tmp/rie:/rie:ro", "--entrypoint", "/rie",
  "-e", "APP_SECRET_KEY=ci-test-app-secret-key-not-for-production", "-e", "JWT_SECRET_KEY=ci-test-jwt-secret-key-not-for-production",
  "-e", "DATABASE_URL=postgresql+asyncpg://a:b@127.0.0.1/x", "-e", "AWS_LAMBDA_FUNCTION_NAME=t", "-e", "PORT=8080",
  "-e", "AWS_LWA_READINESS_CHECK_PATH=/health", "-e", "AWS_LWA_ASYNC_INIT=true"]
RIE = ["--runtime-interface-emulator-address", "0.0.0.0:9000"]
KIND = {
 "container": ["healall-image", *RIE, "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"],
 "zip": ["-e", "AWS_LAMBDA_EXEC_WRAPPER=/opt/healall/start.sh", "healall-zip-emulator", *RIE, "/var/runtime/bootstrap", "app/main.app"],
}
def sh(*a): return sp.run(a, check=True, capture_output=True, text=True).stdout.strip()
def once(kind, cold):
    cid = sh("docker", "create", *BASE, *KIND[kind])
    if cold: sp.run("sync; echo 3 | sudo tee /proc/sys/vm/drop_caches >/dev/null", shell=True, check=True)
    t = time.perf_counter(); sh("docker", "start", cid)
    while True:
        try:
            r = urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:9000/2015-03-31/functions/function/invocations", EVENT), timeout=60)
            a = json.load(r); break
        except OSError: time.sleep(0.01)
        if time.perf_counter() - t > 60: print(sh("docker","logs",cid)); sys.exit("timeout")
    took = time.perf_counter() - t
    if a.get("statusCode") != 200: print(a, sp.run(["docker","logs",cid],capture_output=True,text=True)); sys.exit(1)
    sh("docker", "rm", "-f", cid)
    return took
out = {}
for cold in (False, True):
    for i in range(11):
        for kind in KIND:
            v = once(kind, cold)
            if i: out.setdefault((kind, cold), []).append(v)
for (kind, cold), v in out.items():
    print(f"RESULT {kind:10} {'disk cold' if cold else 'disk warm'} median {st.median(v):.2f} s  min {min(v):.2f} max {max(v):.2f} n={len(v)}", flush=True)
