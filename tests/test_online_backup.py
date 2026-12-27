"""Restore a live service snapshot and compare workspace and exchange visibility."""
from contextlib import closing
import hashlib
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "workbench"))
from online_backup import backup
from restore_backup import restore
from workbench_store import Store, StoreError


def record(identifier):
    value = {"schema": "workbench.research-iteration/v1",
             "records": [{"id": identifier, "recorded_at": "2026-12-11T00:00:00Z",
                          "round": 1, "task": "模拟运维验收", "decision": "planned", "mode": "demo"}]}
    return json.dumps(value, ensure_ascii=False).encode()


class LiveBackupTests(unittest.TestCase):
    def test_wal_snapshot_with_isolation_and_exchange_visibility(self):
        with tempfile.TemporaryDirectory(prefix="workbench-backup-test-", dir=Path.cwd()) as temp:
            base = Path(temp)
            with closing(Store(base / "alpha", start_worker=False)) as alpha, closing(Store(base / "beta", start_worker=False)) as beta:
                local = alpha.put_artifact("private.json", record("local"))
                public = alpha.put_artifact("export.json", record("allowed"), exchange=True)
                outside = beta.put_artifact("elsewhere.json", record("other"), exchange=True)
                snapshot = base / "live.zip"
                with closing(sqlite3.connect(alpha.database)) as writer:
                    self.assertEqual(writer.execute("PRAGMA journal_mode").fetchone(), ("wal",))
                    writer.execute("BEGIN IMMEDIATE")
                    writer.execute("INSERT INTO exchange_admissions VALUES (?,?)", (local["id"], "uncommitted"))
                    # CLI runs outside the service process while its ownership lock and a WAL writer are live.
                    subprocess.run([sys.executable, "-B", str(ROOT / "workbench" / "online_backup.py"),
                                    "--data-dir", str(alpha.root), "--output", str(snapshot)],
                                   check=True, capture_output=True, timeout=20)
                    writer.rollback()
                later = alpha.put_artifact("after.json", record("newer"), exchange=True)
                with ZipFile(snapshot) as archive:
                    manifest = json.loads(archive.read("backup-manifest.json"))
                    self.assertEqual({item["id"] for item in manifest["artifacts"]}, {local["id"], public["id"]})
                with self.assertRaises(StoreError):
                    backup(alpha.root, snapshot)
                restored = restore(snapshot, base / "restored")
                with closing(Store(restored, start_worker=False)) as result:
                    with closing(sqlite3.connect(result.database)) as index:
                        self.assertEqual(index.execute("PRAGMA user_version").fetchone(), (3,))
                    self.assertEqual({a["id"] for a in result.list_artifacts()}, {local["id"], public["id"]})
                    self.assertEqual([a["id"] for a in result.list_artifacts(exchange=True)], [public["id"]])
                    for item, code in [(local, "local"), (public, "allowed")]:
                        value = result.get_artifact(item["id"])["path"].read_bytes()
                        self.assertEqual(value, record(code))
                        self.assertEqual(hashlib.sha256(value).hexdigest(), item["id"])
                    self.assertEqual(result.get_artifact(public["id"], exchange=True)["id"], public["id"])
                    self.assertEqual(beta.list_artifacts(exchange=True)[0]["id"], outside["id"])
                    for instance, identifier, exchange in [(result, local["id"], True),
                                                          (result, outside["id"], False),
                                                          (result, later["id"], False),
                                                          (beta, public["id"], True)]:
                        with self.assertRaises(StoreError) as rejected:
                            instance.get_artifact(identifier, exchange=exchange)
                        self.assertEqual(rejected.exception.status, 404)

    def test_backup_of_older_store_keeps_original_user_version(self):
        with tempfile.TemporaryDirectory(prefix="workbench-backup-test-", dir=Path.cwd()) as temp:
            base = Path(temp)
            with closing(Store(base / "older", start_worker=False)) as store:
                row = store.put_artifact("private.json", record("old"))
                with closing(sqlite3.connect(store.database)) as index:
                    index.execute("DROP TABLE exchange_admissions")
                    index.execute("PRAGMA user_version=2")
                    index.commit()
            archive = backup(base / "older", base / "before.zip")
            restored = restore(archive, base / "rollback")
            for folder in (base / "older", restored):
                with closing(sqlite3.connect(folder / "metadata.sqlite3")) as index:
                    self.assertEqual(index.execute("PRAGMA user_version").fetchone(), (2,))
                    self.assertFalse(index.execute("SELECT name FROM sqlite_master WHERE name='exchange_admissions'").fetchone())
                    self.assertEqual(index.execute("SELECT id FROM artifacts").fetchone(), (row["id"],))
            with closing(Store(base / "older", start_worker=False)) as upgraded:
                self.assertFalse(upgraded.list_artifacts(exchange=True))
                self.assertEqual(upgraded.get_artifact(row["id"])["id"], row["id"])
