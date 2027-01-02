#!/usr/bin/env bash
#
# Build the API's zip package (backend/Dockerfile.lambda-zip) into a folder:
#   code.zip    our code, which the Lambda console shows
#   layer.zip   the Python packages, the Lambda Web Adapter and the start script
# and stop if the package breaks one of Lambda's limits or holds a file that
# shouldn't be there. Used by deploy.sh and by CI.
#
# Usage: ./infra/aws/api/zip-package.sh <output folder>
set -euo pipefail

OUT="${1:?Usage: $0 <output folder>}"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
mkdir -p "${OUT}"
FILES="$(mktemp -d)"
trap 'rm -rf "${FILES:?}"' EXIT

docker buildx build --platform linux/amd64 --target files --output "type=local,dest=${FILES}" \
  -f "${ROOT}/backend/Dockerfile.lambda-zip" "${ROOT}/backend"

python3 - "${FILES}" "${OUT}" <<'PY'
import pathlib, shutil, sys

files, out = map(pathlib.Path, sys.argv[1:])
MB = 1024 * 1024


def size(folder):
    return sum(path.stat().st_size for path in folder.rglob("*") if path.is_file())


code = [path for path in (files / "code").rglob("*") if path.is_file()]
problems = []
# Anyone who may open the function can read these, so only known kinds of file.
for path in code:
    name = path.relative_to(files / "code").as_posix()
    if path.suffix not in {".py", ".txt", ".md", ".png", ".cer"}:
        problems.append(f"unexpected file in the code: {name}")
    if path.stat().st_size > 3 * MB:
        problems.append(f"the Lambda console can't show files over 3 MB: {name}")
if size(files / "code") > 50 * MB:
    problems.append("the Lambda console can't show code over 50 MB")
total = size(files / "code") + size(files / "layer")
if total > 250 * MB:
    problems.append("code and layer together pass Lambda's 250 MB limit")
if problems:
    sys.exit("\n".join(problems))

for part in ("code", "layer"):
    made = pathlib.Path(shutil.make_archive(str(out / part), "zip", files / part))  # keeps the executable bits
    print(f"{part}: {size(files / part) / MB:.1f} MB, zipped {made.stat().st_size / MB:.1f} MB")
print(f"together: {total / MB:.1f} of 250 MB")
PY
