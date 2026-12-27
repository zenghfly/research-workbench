"""Retries, interrupted transfers and repair of content-addressed archives."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from email.message import Message
from email.utils import formatdate
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import exchange
from workbench_store import Store, StoreError


CONTENT = b'case,source_group,feature,version,baseline,predicted,unit\nrecord,group,temperature,1,22,23,C\n'
IDENTIFIER = sha256(CONTENT).hexdigest()
KIND = "predictions-csv"


class ArchiveTests(unittest.TestCase):
    def test_retransmit_repairs_content_without_changing_identity_or_visibility(self):
        with TemporaryDirectory(dir=Path.cwd()) as temp, closing(Store(temp, start_worker=False)) as store:
            original = store.put_artifact("original.csv", CONTENT, KIND)
            path = store.objects / IDENTIFIER
            path.write_bytes(b"x" * len(CONTENT))
            with self.assertRaises(StoreError) as damaged:
                store.get_artifact(IDENTIFIER)
            self.assertEqual(damaged.exception.status, 503)
            self.assertEqual(store.put_artifact("again.csv", CONTENT, KIND), original)
            self.assertEqual(store.list_artifacts(exchange=True), [])
            self.assertEqual(path.read_bytes(), CONTENT)
            path.unlink()
            with ThreadPoolExecutor(max_workers=3) as pool:
                tasks = [pool.submit(store.put_artifact, "publish.csv", CONTENT, KIND, exchange=True) for _ in range(3)]
                self.assertEqual([task.result() for task in tasks], [original] * 3)
            self.assertEqual(store.list_artifacts(exchange=True), [original])
            self.assertEqual(store.get_artifact(IDENTIFIER, exchange=True)["path"].read_bytes(), CONTENT)
            self.assertEqual(store.status()["artifact_bytes"], len(CONTENT))


def reply(status=200, data=b"{}", size=None):
    response = BytesIO(data)
    response.status = status
    response.headers = Message()
    response.headers["Content-Type"] = "application/json"
    response.headers["Content-Length"] = str(len(data) if size is None else size)
    return response


def unavailable(code, after="2"):
    headers = Message()
    headers["Retry-After"] = after
    return HTTPError("https://example.test/", code, "unavailable", headers, BytesIO())


class RetryTests(unittest.TestCase):
    def setUp(self):
        with patch.object(exchange, "credentials", return_value="Bearer test"):
            self.peer = exchange.Peer("https://example.test", "SOURCE")
        self.wait = self.enterContext(patch.object(exchange.time, "sleep"))
        self.open = self.enterContext(patch.object(self.peer.http, "open"))

    def test_transient_uploads_replay_identical_content_and_validate_receipt(self):
        self.peer.kinds = {KIND}
        self.peer.capabilities = {"artifact.upload"}
        metadata = {"id": IDENTIFIER, "kind": KIND, "name": "a.csv", "size": len(CONTENT), "created_at": "now"}
        self.open.side_effect = [
            unavailable(503), URLError(TimeoutError()), reply(201, json.dumps({"artifact": metadata}).encode())
        ]
        self.assertEqual(self.peer.upload("a.csv", CONTENT, KIND), metadata)
        self.assertEqual([call.args[0] for call in self.wait.call_args_list], [2, 1.5])
        for call in self.open.call_args_list:
            self.assertEqual(call.args[0].data, CONTENT)
            self.assertEqual(call.args[0].get_header("X-artifact-sha256"), IDENTIFIER)

    def test_retry_short_read_and_respect_http_date(self):
        self.open.side_effect = [reply(size=5), unavailable(429, formatdate(1006, usegmt=True)), reply()]
        with patch.object(exchange.time, "time", return_value=1000):
            self.assertEqual(self.peer.request("/discovery"), {})
        self.assertEqual([call.args[0] for call in self.wait.call_args_list], [0.5, 6])

    def test_permanent_failures_long_waits_and_other_writes_never_replay(self):
        for error in [unavailable(401), unavailable(422), unavailable(429, "60"), unavailable(503, "invalid"),
                      URLError("verification failed"), reply(data=b"invalid")]:
            self.open.side_effect = [error]
            with self.assertRaises(exchange.ExchangeError):
                self.peer.request("/discovery")
        self.open.side_effect = [unavailable(503)]
        with self.assertRaises(exchange.ExchangeError):
            self.peer.request("/other", body=b"data")
        self.wait.assert_not_called()

    def test_retry_count_has_a_limit(self):
        self.open.side_effect = [unavailable(502) for _ in range(3)]
        with self.assertRaisesRegex(exchange.ExchangeError, "502"):
            self.peer.request("/discovery")
        self.assertEqual(self.open.call_count, 3)
        self.assertEqual(self.wait.call_count, 2)

