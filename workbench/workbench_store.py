"""Local immutable artifact registry and bounded numerical job runner."""

from contextlib import contextmanager
import csv
from datetime import datetime, timezone
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sqlite3
import stat
import subprocess
import sys
import tempfile
import threading
import zipfile


MAX_ARTIFACT_BYTES = 32 * 1024**2
MAX_STORE_BYTES = 1024**3
MAX_PENDING_JOBS = 50
JOB_TIMEOUT_SECONDS = 45
STATUSES = ("queued", "running", "succeeded", "failed", "cancelled", "interrupted")
RETRYABLE_STATUSES = ("failed", "cancelled", "interrupted")
SHA = re.compile(r"[0-9a-f]{64}")
FEATURE = re.compile(r"feature_[A-Za-z0-9][A-Za-z0-9_]{0,47}")
UNSAFE_NAME = re.compile(r"[<>:\"/\\|?*\x00-\x1f\x7f]")
TABLES = {
    "paired-csv": "case source_group feature version observed baseline predicted",
    "predictions-csv": "case source_group feature version baseline predicted unit",
    "observations-csv": "batch condition sample_id value",
    "ranking-csv": "candidate_id baseline_score model_score status measured_pass",
    "production-csv": "product scope batch split product_g volume_l input_g hours predicted_yield",
    "evidence-csv": "record_id subject scope status source_url note",
    "generalization-csv": "candidate partition group batch observed predicted baseline unit",
}


class StoreError(ValueError):
    """Expected store failures with a public, path-free HTTP status and message."""

    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def utc():
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")


def sha_id(value):
    return isinstance(value, str) and SHA.fullmatch(value) is not None


def valid_name(name):
    return (isinstance(name, str) and 1 <= len(name) <= 255 and name == name.strip()
            and name not in (".", "..") and not name.endswith(".") and not UNSAFE_NAME.search(name))


def read_object(data):
    def unique(items):
        result = dict(items)
        if len(result) != len(items):
            raise ValueError("duplicate JSON keys")
        return result

    def invalid_constant(value):
        raise ValueError("non-finite JSON constant")

    payload = json.loads(data.decode("utf-8-sig"), object_pairs_hook=unique, parse_constant=invalid_constant)
    if not isinstance(payload, dict):
        raise ValueError("JSON object required")
    return payload


def json_kind(payload):
    meta, model = payload.get("provenance"), payload.get("model")
    if (payload.get("report_type") == "local_regression_iteration"
            and type(payload.get("schema_version")) is int and payload["schema_version"] == 1
            and isinstance(meta, dict) and isinstance(meta.get("target_unit"), str)
            and isinstance(payload.get("model_version"), str) and isinstance(model, dict)
            and model.get("engine_version") == "calibration-ridge-1"
            and isinstance(model.get("feature_names"), list) and isinstance(payload.get("training_manifest"), dict)):
        return "ridge-model"
    schema = payload.get("schema")
    if (schema == "workbench.numeric-model-run/v1" and payload.get("mode") in ("prediction", "paired")
            and all(isinstance(payload.get(key), dict) for key in ("row_counts", "input_hashes", "output_hashes", "evaluation"))):
        return "numeric-run"
    if (schema == "workbench.compute-probe/v1"
            and all(isinstance(payload.get(key), dict) for key in ("environment", "input", "outcome"))):
        return "compute-probe"
    if schema == "workbench.dependency-review/v1" and isinstance(payload.get("records"), list):
        return "dependency-review"
    if schema == "workbench.research-iteration/v1" and isinstance(payload.get("records"), list):
        return "research-iteration"
    if schema == "workbench.handoff/v1" and all(key in payload for key in ("task_id", "version", "files")) and isinstance(payload["files"], list):
        return "handoff-manifest"
    if schema == "workbench.handoff-receipt/v1" and sha_id(payload.get("manifest_sha256")) and isinstance(payload.get("files"), list):
        return "handoff-receipt"
    if (type(schema) is int and schema == 1 and payload.get("kind") in
            ("single", "four", "ranking", "predictions", "production", "evidence", "generalization")
            and payload.get("mode") in ("demo", "user_import") and isinstance(payload.get("output"), dict)
            and isinstance(payload.get("source"), dict) and isinstance(payload.get("settings"), dict)):
        return "validation-report"
    raise ValueError("unrecognized JSON shape")


def csv_kind(data):
    content = data.decode("utf-8-sig")
    if "\x00" in content:
        raise ValueError("null bytes in CSV")
    reader = csv.reader(io.StringIO(content, newline=""), strict=True)
    raw_header = next((row for row in reader if row), [])
    header = [field.strip() for field in raw_header]
    columns = set(header)
    if not 1 <= len(header) <= 64 or len(header) != len(columns) or "" in columns:
        raise ValueError("invalid CSV header")
    if header[:2] == ["id", "batch"]:
        features = header[3:] if header[2:3] == ["target"] else header[2:]
        if not 1 <= len(features) <= 16 or not all(FEATURE.fullmatch(field) for field in features):
            raise ValueError("numeric prediction CSV feature header mismatch")
        kind = "ridge-input"
    else:
        kind = next((name for name, fields in TABLES.items() if set(fields.split()) <= columns), None)
        if kind is None:
            raise ValueError("unrecognized CSV header")
    count = 0
    for row in reader:
        if not row or (len(row) == 1 and not row[0].strip()):
            continue
        if len(row) != len(header) or any(len(field) > 8192 for field in row):
            raise ValueError("invalid CSV field count or length")
        count += 1
        if count > 10_000:
            raise ValueError("too many CSV rows")
    if not count:
        raise ValueError("missing CSV data rows")
    return kind


def archive_kind(data):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if not 2 <= len(entries) <= 13:
            raise ValueError("invalid compute bundle size")
        by_name = {entry.filename: entry for entry in entries}
        if len(entries) != len(by_name):
            raise ValueError("duplicate ZIP entries")
        if any(entry.filename != entry.orig_filename or entry.is_dir() or entry.flag_bits & 1
               or entry.compress_type != zipfile.ZIP_STORED or stat.S_ISLNK(entry.external_attr >> 16)
               or entry.file_size > 25 * 1024**2 for entry in entries):
            raise ValueError("invalid compute attachment")
        manifest_entry = by_name.get("manifest.json")
        external = by_name.get("模型结果登记.json")
        if manifest_entry is None and external is not None:
            if external.file_size > 64 * 1024 or len(entries) != 2:
                raise ValueError("invalid external-model archive")
            metadata = read_object(archive.read(external))
            file_entry = next(entry for entry in entries if entry is not external)
            if (not all(isinstance(metadata.get(key), str) and metadata[key].strip()
                        for key in ("tool", "version", "unit", "originalName"))
                    or not file_entry.filename.startswith("原件/") or not valid_name(file_entry.filename[3:])
                    or type(metadata.get("size")) is not int or metadata["size"] != file_entry.file_size
                    or not sha_id(metadata.get("sha256")) or digest(archive.read(file_entry)) != metadata["sha256"]):
                raise ValueError("invalid external-model attachment")
            return "external-model-bundle"
        if manifest_entry is None or manifest_entry.file_size > 64 * 1024:
            raise ValueError("missing or invalid compute manifest")
        manifest = read_object(archive.read(manifest_entry))
        files = manifest.get("files")
        if (manifest.get("schema") != "workbench.compute-bundle/v1" or not isinstance(manifest.get("run"), dict)
                or not isinstance(files, list) or len(files) != len(entries) - 1):
            raise ValueError("invalid compute bundle manifest")
        checked = {"manifest.json"}
        for index, record in enumerate(files, start=1):
            if not isinstance(record, dict) or not valid_name(record.get("name")):
                raise ValueError("invalid attachment name")
            entry_path = record.get("path")
            entry_hash = record.get("sha256")
            if (not isinstance(entry_path, str) or not entry_path.startswith(f"files/{index:02d}_")
                    or not valid_name(entry_path[6:]) or entry_path in checked or entry_path not in by_name
                    or not sha_id(entry_hash)):
                raise ValueError("invalid attachment path or hash")
            entry = by_name[entry_path]
            if type(record.get("size")) is not int or record["size"] != entry.file_size:
                raise ValueError("invalid attachment length")
            if digest(archive.read(entry)) != entry_hash:
                raise ValueError("attachment hash mismatch")
            checked.add(entry_path)
    return "compute-bundle"


def classify(name, data):
    if not valid_name(name) or not isinstance(data, bytes) or not data:
        raise StoreError(400, "请输入有效文件名和非空文件内容。")
    if len(data) > MAX_ARTIFACT_BYTES:
        raise StoreError(413, "文件超过单件 32 MiB 上限。")
    extension = Path(name).suffix.lower()
    try:
        if extension == ".json":
            return json_kind(read_object(data))
        if extension == ".csv":
            return csv_kind(data)
        if extension == ".zip":
            return archive_kind(data)
    except (ValueError, csv.Error, zipfile.BadZipFile, OSError, OverflowError, RecursionError):
        raise StoreError(422, "文件结构不符合工作台的 JSON、CSV 或复现包格式。") from None
    raise StoreError(415, "仅接收工作台支持的 JSON、CSV 和 ZIP 文件。")


def process_lock(path):
    """Keep a non-blocking OS lock for this Store object's lifetime."""
    handle = path.open("a+b")
    try:
        if os.name == "nt":
            import msvcrt

            if handle.tell() == 0:
                handle.write(b"\0")
                handle.flush()
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        raise StoreError(409, "这个数据目录已经由另一个服务或备份进程打开。") from None
    return handle


class Store:
    def __init__(self, data_dir, *, start_worker=True):
        self.root = Path(data_dir).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self._owner = process_lock(self.root / ".server.lock")
        self.objects = self.root / "objects"
        self.work = self.root / "work"
        self.database = self.root / "metadata.sqlite3"
        self.runner = Path(__file__).resolve().with_name("xirang-apply-model.py")
        self._stop = threading.Event()
        self._wake = threading.Event()
        self._worker = None
        self._worker_enabled = start_worker
        self._worker_error = None
        try:
            for directory in (self.objects, self.work):
                directory.mkdir(exist_ok=True)
                if directory.is_symlink():
                    raise StoreError(400, "对象和临时目录须位于实际数据目录下。")
            if self.database.is_symlink():
                raise StoreError(400, "数据库须位于实际数据目录下。")
            self._initialize()
            if start_worker:
                with self._transaction() as conn:
                    conn.execute("UPDATE jobs SET status='interrupted', finished_at=?, error=? WHERE status='running'",
                                 (utc(), "服务重启前运行未完成，已保留作业记录。"))
            if start_worker and self.runner.is_file():
                self._worker = threading.Thread(target=self._worker_loop, name="numeric-jobs", daemon=True)
                self._worker.start()
        except BaseException:
            self._owner.close()
            raise

    @contextmanager
    def _connect(self):
        conn = sqlite3.connect(self.database, timeout=10, isolation_level=None)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA foreign_keys=ON")
            yield conn
        finally:
            conn.close()

    @contextmanager
    def _transaction(self):
        with self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            try:
                yield conn
                conn.commit()
            except BaseException:
                conn.rollback()
                raise

    def _initialize(self):
        with self._connect() as conn:
            if conn.execute("PRAGMA journal_mode=WAL").fetchone()[0] != "wal":
                raise StoreError(503, "数据目录必须支持 SQLite WAL，请使用可写的本地文件系统。")
        with self._transaction() as conn:
            version = conn.execute("PRAGMA user_version").fetchone()[0]
            if version not in (0, 1, 2, 3):
                raise StoreError(409, "数据库版本与当前服务不兼容。")
            conn.execute("""CREATE TABLE IF NOT EXISTS artifacts (
                id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL,
                size INTEGER NOT NULL CHECK(size > 0), created_at TEXT NOT NULL)""")
            conn.execute("""CREATE TABLE IF NOT EXISTS jobs (
                id TEXT PRIMARY KEY, model_id TEXT NOT NULL REFERENCES artifacts(id),
                input_id TEXT NOT NULL REFERENCES artifacts(id), unit TEXT NOT NULL, input_kind TEXT NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('queued','running','succeeded','failed','cancelled','interrupted')),
                created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT, error TEXT,
                result_artifact_ids TEXT NOT NULL DEFAULT '{}')""")
            conn.execute("CREATE INDEX IF NOT EXISTS jobs_queue ON jobs (status, created_at, id)")
            if version < 2:
                conn.execute("ALTER TABLE jobs ADD COLUMN retry_of TEXT REFERENCES jobs(id)")
                conn.execute("CREATE UNIQUE INDEX jobs_one_retry ON jobs (retry_of) WHERE retry_of IS NOT NULL")
            conn.execute("""CREATE TABLE IF NOT EXISTS exchange_admissions (
                artifact_id TEXT PRIMARY KEY REFERENCES artifacts(id),
                admitted_at TEXT NOT NULL)""")
            conn.execute("PRAGMA user_version=3")

    def status(self):
        with self._connect() as conn:
            totals = conn.execute("SELECT count(*), coalesce(sum(size), 0) FROM artifacts").fetchone()
            counts = dict(conn.execute("SELECT status, count(*) FROM jobs GROUP BY status"))
        return {
            "schema": "workbench.local-store/v1", "artifact_count": totals[0], "artifact_bytes": totals[1],
            "max_artifact_bytes": MAX_ARTIFACT_BYTES, "max_store_bytes": MAX_STORE_BYTES,
            "job_counts": {status: counts.get(status, 0) for status in STATUSES},
            "worker_enabled": self._worker_enabled, "worker_available": self._worker is not None and self._worker.is_alive(),
            "runner_available": self.runner.is_file(), "worker_error": self._worker_error,
        }

    @staticmethod
    def _pagination(limit, offset):
        if type(limit) is not int or not 1 <= limit <= 200 or type(offset) is not int or not 0 <= offset <= 1_000_000:
            raise StoreError(400, "分页参数超出范围。")
        return limit, offset

    def list_artifacts(self, limit=100, offset=0, kinds=None, *, exchange=False):
        page = self._pagination(limit, offset)
        if kinds is None:
            restriction, arguments = "", page
        else:
            selected = tuple(kinds)
            if not selected:
                return []
            placeholders = ", ".join("?" for _ in selected)
            restriction, arguments = f" WHERE kind IN ({placeholders})", (*selected, *page)
        if exchange:
            restriction += (" AND " if restriction else " WHERE ") + "id IN (SELECT artifact_id FROM exchange_admissions)"
        with self._connect() as conn:
            rows = conn.execute(
                f"SELECT * FROM artifacts{restriction} ORDER BY created_at DESC, id LIMIT ? OFFSET ?", arguments,
            )
            return [dict(row) for row in rows]

    def _object_matches(self, identifier, size):
        path = self.objects / identifier
        if path.is_symlink():
            raise StoreError(503, "工件路径异常，请检查本地对象目录。")
        try:
            info = path.stat()
            if not stat.S_ISREG(info.st_mode) or info.st_size != size:
                return False
            with path.open("rb") as stream:
                return hashlib.file_digest(stream, "sha256").hexdigest() == identifier
        except FileNotFoundError:
            return False
        except OSError as error:
            raise StoreError(503, "无法读取工件，请检查本地对象目录。") from error

    def _put_artifact(self, conn, name, data, kind):
        artifact_id = digest(data)
        row = conn.execute("SELECT * FROM artifacts WHERE id=?", (artifact_id,)).fetchone()
        if row:
            if row["size"] != len(data) or row["kind"] != kind:
                raise StoreError(409, "已存档的工件大小或类型与本次提交不一致。")
            if self._object_matches(artifact_id, row["size"]):
                return dict(row)
            # A valid retransmission can repair a missing or damaged object in place.
        else:
            used = conn.execute("SELECT coalesce(sum(size), 0) FROM artifacts").fetchone()[0]
            if used + len(data) > MAX_STORE_BYTES:
                raise StoreError(507, "工作台工件存储配额已满。")
        with tempfile.NamedTemporaryFile(dir=self.work, prefix="object-", delete=False) as stream:
            staging = Path(stream.name)
            try:
                stream.write(data)
                stream.flush()
                os.fsync(stream.fileno())
            except OSError:
                stream.close()
                staging.unlink(missing_ok=True)
                raise
        try:
            os.replace(staging, self.objects / artifact_id)
        finally:
            staging.unlink(missing_ok=True)
        if row:
            return dict(row)
        created = utc()
        conn.execute("INSERT INTO artifacts VALUES (?,?,?,?,?)", (artifact_id, name, kind, len(data), created))
        return {"id": artifact_id, "name": name, "kind": kind, "size": len(data), "created_at": created}

    def put_artifact(self, name, data, kind=None, *, exchange=False):
        detected = classify(name, data)
        if kind is not None and kind != detected:
            raise StoreError(422, "声明的工件类型与文件内容不一致。")
        if exchange:
            from exchange_semantics import review_exchange
            review_exchange(detected, data)
        with self._transaction() as conn:
            row = self._put_artifact(conn, name, data, detected)
            if exchange:
                conn.execute("INSERT OR IGNORE INTO exchange_admissions VALUES (?,?)", (row["id"], utc()))
            return row

    def get_artifact(self, artifact_id, *, exchange=False):
        if not sha_id(artifact_id):
            raise StoreError(400, "工件编号格式无效。")
        with self._connect() as conn:
            if exchange and not conn.execute("SELECT 1 FROM exchange_admissions WHERE artifact_id=?", (artifact_id,)).fetchone():
                raise StoreError(404, "未找到已登记的交换工件。")
            row = conn.execute("SELECT * FROM artifacts WHERE id=?", (artifact_id,)).fetchone()
        if row is None:
            raise StoreError(404, "工件不存在。")
        if not self._object_matches(artifact_id, row["size"]):
            raise StoreError(503, "工件内容已损坏或不在本地目录。")
        return {**dict(row), "path": self.objects / artifact_id}

    @staticmethod
    def _job(row):
        item = dict(row)
        item["result_artifact_ids"] = json.loads(item["result_artifact_ids"])
        return item

    def list_jobs(self, limit=100, offset=0):
        with self._connect() as conn:
            return [self._job(row) for row in conn.execute("SELECT * FROM jobs ORDER BY created_at DESC, id LIMIT ? OFFSET ?",
                                                           self._pagination(limit, offset))]

    def get_job(self, job_id):
        if not sha_id(job_id):
            raise StoreError(400, "作业编号格式无效。")
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
        if row is None:
            raise StoreError(404, "作业不存在。")
        return self._job(row)

    def create_job(self, model_id, input_id, unit, input_kind="local"):
        if (not isinstance(unit, str) or not 1 <= len(unit) <= 100 or not unit.strip()
                or any(ord(char) < 32 for char in unit) or input_kind not in ("local", "demo")):
            raise StoreError(400, "请填写模型登记的单位和有效的数据来源类型。")
        model = self.get_artifact(model_id)
        samples = self.get_artifact(input_id)
        if model["kind"] != "ridge-model" or samples["kind"] != "ridge-input":
            raise StoreError(422, "作业需要一个数值模型 JSON 和一个有序特征 CSV。")
        model_data = read_object(model["path"].read_bytes())
        if unit != model_data["provenance"]["target_unit"]:
            raise StoreError(422, "输入单位须与模型所登记的 target_unit 逐字一致。")
        config = [model_id, input_id, unit, input_kind]
        job_id = digest(json.dumps(config, ensure_ascii=True, separators=(",", ":")).encode("ascii"))
        with self._transaction() as conn:
            row = conn.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
            if row:
                return self._job(row)
            row = self._enqueue(conn, job_id, config)
        self._wake.set()
        return self._job(row)

    def _enqueue(self, conn, job_id, config, retry_of=None):
        if not self.runner.is_file():
            raise StoreError(503, "当前安装缺少数值模型运行器。")
        queued = conn.execute("SELECT count(*) FROM jobs WHERE status IN ('queued','running')").fetchone()[0]
        if queued >= MAX_PENDING_JOBS:
            raise StoreError(429, "数值作业队列已满。")
        conn.execute("""INSERT INTO jobs(id,model_id,input_id,unit,input_kind,status,created_at,retry_of)
                      VALUES (?,?,?,?,?,'queued',?,?)""", (job_id, *config, utc(), retry_of))
        return conn.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()

    def retry_job(self, job_id):
        if not sha_id(job_id):
            raise StoreError(400, "作业编号格式无效。")
        with self._transaction() as conn:
            prior = conn.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
            if prior is None:
                raise StoreError(404, "作业不存在。")
            if prior["status"] not in RETRYABLE_STATUSES:
                raise StoreError(409, "只能重试失败、已取消或已中断的作业。")
            existing = conn.execute("SELECT * FROM jobs WHERE retry_of=?", (job_id,)).fetchone()
            if existing is not None:
                return self._job(existing)
            child_id = digest(f"workbench.numeric-retry/v1:{job_id}".encode("ascii"))
            config = [prior[key] for key in ("model_id", "input_id", "unit", "input_kind")]
            child = self._enqueue(conn, child_id, config, retry_of=job_id)
        self._wake.set()
        return self._job(child)

    def cancel_job(self, job_id):
        self.get_job(job_id)
        with self._transaction() as conn:
            change = conn.execute("UPDATE jobs SET status='cancelled', finished_at=? WHERE id=? AND status='queued'", (utc(), job_id))
            if not change.rowcount:
                raise StoreError(409, "仅能取消尚未运行的作业。")
            return self._job(conn.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone())

    def _claim(self):
        with self._transaction() as conn:
            row = conn.execute("SELECT * FROM jobs WHERE status='queued' ORDER BY created_at, id LIMIT 1").fetchone()
            if row is None:
                return None
            conn.execute("UPDATE jobs SET status='running', started_at=? WHERE id=?", (utc(), row["id"]))
            return self._job(row)

    def _worker_loop(self):
        while not self._stop.is_set():
            self._wake.clear()
            if self._stop.is_set():
                return
            try:
                job = self._claim()
                if job is not None:
                    self._execute_job(job)
                self._worker_error = None
            except (OSError, sqlite3.Error):
                self._worker_error = "后台存储操作失败，请检查本地目录和磁盘；未完成作业仍有状态记录。"
                self._wake.wait(1)
                continue
            if job is None:
                self._wake.wait()

    def _execute_job(self, job):
        try:
            with tempfile.TemporaryDirectory(dir=self.work, prefix="numeric-") as raw_dir:
                working_dir = Path(raw_dir)
                output = working_dir / "results"
                command = [sys.executable, "-I", "-B", "-u", "-X", "utf8", str(self.runner), "--model", str(self.get_artifact(job["model_id"])["path"]),
                           "--input", str(self.get_artifact(job["input_id"])["path"]), "--unit=" + job["unit"],
                           "--output-dir", str(output), "--input-kind", job["input_kind"]]
                result = subprocess.run(command, cwd=working_dir, stdin=subprocess.DEVNULL, capture_output=True,
                                        timeout=JOB_TIMEOUT_SECONDS, check=False)
                if result.returncode:
                    text = result.stderr.decode("utf-8", errors="replace")
                    explanation = "数值运行器拒绝了输入。请检查有序特征列、数据格式及训练与留出批次。"
                    # Only forward a known, path-free diagnostic from the fixed runner.
                    overlap = re.search(r"输入有 [0-9]{1,4} 行命中训练编号或批次。配对检验须使用独立留出集。", text)
                    raise StoreError(422, overlap.group() if overlap else explanation)
                self._publish(job, output)
        except subprocess.TimeoutExpired:
            self._fail_job(job["id"], "数值作业运行超时，子进程已终止。")
        except StoreError as error:
            self._fail_job(job["id"], str(error))
        except (OSError, ValueError, sqlite3.Error):
            self._fail_job(job["id"], "无法保存数值运行结果，请检查本地数据目录和磁盘。")

    def _publish(self, job, output):
        with (output / "run-manifest.json").open("rb") as source:
            report_bytes = source.read(MAX_ARTIFACT_BYTES + 1)
        manifest = read_object(report_bytes)
        hashes = manifest.get("input_hashes")
        records = manifest.get("output_hashes")
        if (classify("run-manifest.json", report_bytes) != "numeric-run"
                or hashes != {"model_sha256": job["model_id"], "data_sha256": job["input_id"]}
                or manifest.get("target_unit") != job["unit"]):
            raise ValueError("numerical result manifest mismatch")
        names = {"predictions.csv": "predictions"}
        if manifest["mode"] == "paired":
            names["paired.csv"] = "paired"
        if set(names) != set(records):
            raise ValueError("numerical result file set mismatch")
        payload = [("manifest", "run-manifest.json", report_bytes, "numeric-run")]
        for name, key in names.items():
            with (output / name).open("rb") as source:
                data = source.read(MAX_ARTIFACT_BYTES + 1)
            if digest(data) != records[name]:
                raise ValueError("numerical result digest mismatch")
            payload.append((key, name, data, classify(name, data)))
        with self._transaction() as conn:
            stored = {key: self._put_artifact(conn, name, data, kind)["id"] for key, name, data, kind in payload}
            conn.execute("UPDATE jobs SET status='succeeded', finished_at=?, result_artifact_ids=? WHERE id=? AND status='running'",
                         (utc(), json.dumps(stored, sort_keys=True), job["id"]))

    def _fail_job(self, job_id, message):
        with self._transaction() as conn:
            conn.execute("UPDATE jobs SET status='failed', finished_at=?, error=? WHERE id=? AND status='running'",
                         (utc(), message, job_id))

    def close(self):
        self._stop.set()
        self._wake.set()
        if self._worker is not None:
            self._worker.join()
        self._owner.close()

    def backup(self, dest):
        from online_backup import backup
        return backup(self.root, dest)
