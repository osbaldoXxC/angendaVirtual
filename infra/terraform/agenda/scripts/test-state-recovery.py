"""Exercise changes to the destination while reading an approved local snapshot."""

from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
import runpy
import threading
import unittest

fixture = runpy.run_path(str(Path(__file__).with_name("verify-state-lock.py")))


class StateRecoveryTest(unittest.TestCase):
    def test_lock_acquired_during_download(self):
        self.check_race("state locked")

    def test_version_changed_during_download(self):
        self.check_race("current version changed")

    def check_race(self, reason):
        reading = threading.Event()
        resume = threading.Event()

        class PausedResponse(fixture["S3Request"]):
            def reply(self, status, body=b"", content_type="application/xml", version=None):
                if version == "initial":
                    reading.set()
                    if not resume.wait(5):
                        return self.reject()
                super().reply(status, body, content_type, version)

        data = fixture["EMPTY_STATE"]
        approval = fixture["RecoveryApproval"](
            "initial", sha256(data).hexdigest(), json.loads(data)["lineage"], 1, "initial"
        )
        with fixture["FixtureS3"]() as server, ThreadPoolExecutor(max_workers=1) as pool:
            server.RequestHandlerClass = PausedResponse
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                task = pool.submit(fixture["restore_fixture_version"], server, approval, "initial")
                self.assertTrue(reading.wait(4), "Snapshot request was not observed")
                with server.lock_guard:
                    if reason == "state locked":
                        server.lockfile = b"synthetic-owner"
                    else:
                        server.state_versions["later"] = data
                        server.current_version = "later"
                    current = server.current_version
                    history = dict(server.state_versions)
                    lock = server.lockfile
                resume.set()
                with self.assertRaisesRegex(fixture["RecoveryRejected"], f"^{reason}$"):
                    task.result(timeout=8)
                self.assertEqual(server.current_version, current)
                self.assertTrue(server.state_versions == history, "Version history changed")
                self.assertTrue(server.lockfile == lock, "Owner lock changed")
            finally:
                resume.set()
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    unittest.main()
