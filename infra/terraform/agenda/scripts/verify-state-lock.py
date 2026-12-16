"""Exercise Terraform's native S3 lock against a loopback-only fixture."""

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import threading
from urllib.parse import urlsplit

BUCKET = "/agenda-synthetic"
STATE = f"{BUCKET}/fixture.tfstate"
LOCKFILE = f"{STATE}.tflock"
EMPTY_STATE = json.dumps(
    {
        "version": 4,
        "terraform_version": "1.9.5",
        "serial": 1,
        "lineage": "c001cafe-0329-4f00-8000-000000000029",
        "outputs": {},
        "resources": [],
    }
).encode()


class FixtureS3(ThreadingHTTPServer):
    def __init__(self):
        super().__init__(("127.0.0.1", 0), S3Request)
        self.lock_guard = threading.Lock()
        self.lockfile = None
        self.lock_held_read = threading.Event()
        self.resume_read = threading.Event()
        self.lock_puts = 0
        self.conflicts = 0
        self.lock_deletes = 0
        self.invalid_requests = []


class S3Request(BaseHTTPRequestHandler):
    def log_message(self, _format, *_args):
        pass

    def reply(self, status, body=b"", content_type="application/xml"):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("ETag", '"synthetic-object"')
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def reject(self):
        with self.server.lock_guard:
            self.server.invalid_requests.append((self.command, self.path))
        self.reply(400, b"<Error><Code>InvalidRequest</Code></Error>")

    def read_object(self, wait_for_test):
        path = urlsplit(self.path).path
        with self.server.lock_guard:
            lockfile = self.server.lockfile
        if path == STATE:
            if wait_for_test and lockfile is not None:
                self.server.lock_held_read.set()
                if not self.server.resume_read.wait(35):
                    self.reject()
                    return
            self.reply(200, EMPTY_STATE, "application/json")
        elif path == LOCKFILE and lockfile is not None:
            self.reply(200, lockfile, "application/json")
        elif path in {STATE, LOCKFILE}:
            self.reply(404, b"<Error><Code>NoSuchKey</Code></Error>")
        else:
            self.reject()

    def do_HEAD(self):
        self.read_object(wait_for_test=False)

    def do_GET(self):
        path = urlsplit(self.path)
        if path.path in {BUCKET, f"{BUCKET}/"} and "list-type=2" in path.query:
            self.reply(
                200,
                b'<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">'
                b"<KeyCount>0</KeyCount><IsTruncated>false</IsTruncated></ListBucketResult>",
            )
            return
        self.read_object(wait_for_test=True)

    def do_PUT(self):
        length = self.headers.get("Content-Length", "")
        if (
            urlsplit(self.path).path != LOCKFILE
            or self.headers.get("If-None-Match") != "*"
            or not length.isdigit()
            or not 0 < int(length) <= 65536
        ):
            self.reject()
            return
        payload = self.rfile.read(int(length))
        with self.server.lock_guard:
            if self.server.lockfile is None:
                self.server.lockfile = payload
                self.server.lock_puts += 1
                status = 200
                body = b""
            else:
                self.server.conflicts += 1
                status = 412
                body = b"<Error><Code>PreconditionFailed</Code></Error>"
        self.reply(status, body)

    def do_DELETE(self):
        if urlsplit(self.path).path != LOCKFILE:
            self.reject()
            return
        with self.server.lock_guard:
            self.server.lockfile = None
            self.server.lock_deletes += 1
        self.reply(204)


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def environment(root):
    allowed = ("PATH", "SystemRoot", "WINDIR", "TEMP", "TMP")
    env = {name: os.environ[name] for name in allowed if name in os.environ}
    cli_config = root / "empty.tfrc"
    cli_config.touch()
    return env | {
        "AWS_ACCESS_KEY_ID": "agenda-synthetic",
        "AWS_SECRET_ACCESS_KEY": "agenda-synthetic",
        "AWS_EC2_METADATA_DISABLED": "true",
        "AWS_CONFIG_FILE": str(cli_config),
        "AWS_SHARED_CREDENTIALS_FILE": str(cli_config),
        "CHECKPOINT_DISABLE": "1",
        "NO_PROXY": "127.0.0.1",
        "TF_CLI_CONFIG_FILE": str(cli_config),
        "TF_IN_AUTOMATION": "1",
    }


def create_client(root, port):
    root.mkdir()
    (root / "main.tf").write_text(
        f'''terraform {{
  backend "s3" {{
    bucket                      = "agenda-synthetic"
    key                         = "fixture.tfstate"
    region                      = "us-east-1"
    use_path_style              = true
    use_lockfile                = true
    skip_credentials_validation = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
    skip_s3_checksum            = true
    endpoints = {{
      s3 = "http://127.0.0.1:{port}"
    }}
  }}
}}

resource "terraform_data" "fixture" {{
  input = "synthetic"
}}
''',
        encoding="utf-8",
    )
    return root


def terraform_run(terraform, folder, env, *args):
    return subprocess.run(
        [str(terraform), *args],
        cwd=folder,
        env=env,
        capture_output=True,
        text=True,
        timeout=30,
    )


def verify_plans(terraform, owner, contender, env, server):
    plan = [str(terraform), "plan", "-input=false", "-no-color", "-refresh=false", "-lock-timeout=0s"]
    first = subprocess.Popen(
        plan, cwd=owner, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True
    )
    try:
        owner_holds_lock = server.lock_held_read.wait(15)
        if owner_holds_lock:
            with server.lock_guard:
                owner_lock = server.lockfile
            second = subprocess.run(plan, cwd=contender, env=env, capture_output=True, text=True, timeout=20)
            check(second.returncode != 0, "Concurrent plan did not fail")
            check("Error acquiring the state lock" in second.stderr, "Concurrent plan failed for another reason")
            with server.lock_guard:
                check(server.conflicts == 1, "Fixture did not reject one conditional lock request")
                check(server.lockfile == owner_lock and server.lock_deletes == 0, "Rejected plan changed the owner lock")
    finally:
        server.resume_read.set()
        try:
            output, errors = first.communicate(timeout=25)
        except subprocess.TimeoutExpired:
            first.kill()
            first.communicate()
            raise
    check(owner_holds_lock, f'First plan did not hold the lock: {errors}; invalid requests: {server.invalid_requests}')
    check(first.returncode == 0 and "Plan: 1 to add" in output, f"Owner plan failed: {errors}")
    third = subprocess.run(plan, cwd=contender, env=env, capture_output=True, text=True, timeout=20)
    check(third.returncode == 0 and "Plan: 1 to add" in third.stdout, f"Retry did not succeed: {third.stderr}")
    check(not server.invalid_requests, f"Unexpected fixture requests: {server.invalid_requests}")
    check(server.lock_puts == 2 and server.lock_deletes == 2, "Lock acquisition/release counts differed")
    check(server.lockfile is None, "Lockfile was left in the fixture")
    print("T029_TF_LOCK_PASS accepted=2 refused=1 released=2 retry=passed owner_lock_preserved=1 state_writes=0")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("terraform", type=Path, help="Path to the verified native-lock Terraform executable")
    parser.add_argument("--legacy", type=Path, help="Optional path to Terraform 1.9.5 for the version check")
    args = parser.parse_args()
    terraform = args.terraform.resolve(strict=True)
    with TemporaryDirectory(prefix="agenda-t029-lock-") as temp, FixtureS3() as server:
        root = Path(temp)
        env = environment(root)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            owner = create_client(root / "owner", server.server_port)
            contender = create_client(root / "contender", server.server_port)
            init_args = ("init", "-input=false", "-no-color")
            if args.legacy:
                legacy = create_client(root / "legacy", server.server_port)
                result = terraform_run(args.legacy.resolve(strict=True), legacy, env, *init_args)
                check(result.returncode != 0 and "use_lockfile" in result.stderr, "Legacy support check failed")
                print("T029_TF_LEGACY native_lock_argument=denied")
            for client in (owner, contender):
                result = terraform_run(terraform, client, env, *init_args)
                check(result.returncode == 0, f"Local fixture init failed: {result.stderr}")
            verify_plans(terraform, owner, contender, env, server)
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
