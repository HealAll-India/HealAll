"""Stands in for what the simulator can't reach during UI tests (this machine only).

GET  /code?email=...   the newest sign-in code, read from the local API's log
POST /push             sends the JSON body to the booted simulator as a push
PUT/GET /<anything>    a photo store in memory, in place of S3
"""

import json
import re
import subprocess
import sys
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

API_LOG = Path(sys.argv[1])
BUNDLE_ID = "com.healallindia.app"
FILES: dict[str, tuple[str, bytes]] = {}


class Handler(BaseHTTPRequestHandler):
    def answer(self, status: int, body: bytes = b"", content_type: str = "text/plain") -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def body(self) -> bytes:
        return self.rfile.read(int(self.headers.get("Content-Length", 0)))

    def do_GET(self) -> None:
        url = urlsplit(self.path)
        if url.path == "/code":
            email = re.escape(parse_qs(url.query)["email"][0])
            codes = re.findall(rf"To: {email} \| Subject: (\d{{6}}) ", API_LOG.read_text())
            return self.answer(200, codes[-1].encode()) if codes else self.answer(404)
        content_type, data = FILES.get(url.path, ("text/plain", b""))
        return self.answer(200 if data else 404, data, content_type)

    def do_PUT(self) -> None:
        FILES[urlsplit(self.path).path] = (self.headers.get("Content-Type", ""), self.body())
        self.answer(200)

    def do_POST(self) -> None:
        payload = json.loads(self.body())
        with tempfile.NamedTemporaryFile("w", suffix=".apns") as file:
            json.dump(payload, file)
            file.flush()
            result = subprocess.run(
                ["xcrun", "simctl", "push", "booted", BUNDLE_ID, file.name], capture_output=True, text=True
            )
        self.answer(200 if result.returncode == 0 else 500, result.stderr.encode())


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8099), Handler).serve_forever()
