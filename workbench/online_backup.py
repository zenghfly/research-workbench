"""Create an owner-only backup from the live SQLite snapshot and immutable objects."""
import argparse
from contextlib import closing
import hashlib
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import zipfile

from workbench_store import StoreError, json_bytes, sha_id, utc


def add_object(archive, objects, identifier, expected_size):
    if not sha_id(identifier):
        raise StoreError(503, "数据库中存在无效的工件编号。")
    path = objects / identifier
    if path.is_symlink() or not path.is_file():
        raise StoreError(503, "备份发现对象损坏或缺失。")
    checksum = hashlib.sha256()
    size = 0
    with path.open("rb") as source, archive.open(f"objects/{identifier}", "w") as target:
        while chunk := source.read(1024**2):
            size += len(chunk)
            if size > expected_size:
                raise StoreError(503, "备份发现对象大小不一致。")
            checksum.update(chunk)
            target.write(chunk)
    if size != expected_size or checksum.hexdigest() != identifier:
        raise StoreError(503, "备份发现对象指纹不一致。")


def backup(data_dir, dest):
    root, destination = Path(data_dir).resolve(strict=True), Path(dest).absolute()
    database, objects = root / "metadata.sqlite3", root / "objects"
    if database.is_symlink() or not database.is_file() or objects.is_symlink() or not objects.is_dir():
        raise StoreError(400, "请选择有效的现有工作区。")
    if destination.suffix.lower() != ".zip":
        raise StoreError(400, "备份目标须为新的 ZIP 文件。")
    if destination.exists() or destination.is_symlink():
        raise StoreError(409, "备份目标须为新的 ZIP 文件。")

    with tempfile.TemporaryDirectory(dir=destination.parent, prefix=".wb-backup-") as staging:
        snapshot = Path(staging) / "metadata.sqlite3"
        with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True, timeout=15)) as live:
            with closing(sqlite3.connect(snapshot)) as frozen:
                live.backup(frozen, pages=512, sleep=0.05)
                if frozen.execute("PRAGMA integrity_check").fetchone() != ("ok",):
                    raise StoreError(503, "SQLite 快照完整性检查失败。")
                items = frozen.execute("SELECT id, size FROM artifacts ORDER BY id").fetchall()
        checksum = hashlib.sha256()
        with snapshot.open("rb") as stream:
            while chunk := stream.read(1024**2):
                checksum.update(chunk)
        try:
            descriptor = os.open(destination, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        except FileExistsError:
            raise StoreError(409, "备份文件已存在，请使用新文件名。") from None
        try:
            with os.fdopen(descriptor, "wb") as sink, zipfile.ZipFile(sink, "w", zipfile.ZIP_DEFLATED) as archive:
                archive.write(snapshot, "metadata.sqlite3")
                for identifier, size in items:
                    add_object(archive, objects, identifier, size)
                archive.writestr("backup-manifest.json", json_bytes({
                    "schema": "workbench.store-backup/v1", "created_at": utc(), "database_sha256": checksum.hexdigest(),
                    "artifacts": [{"id": identifier, "size": size} for identifier, size in items],
                }))
        except BaseException:
            destination.unlink(missing_ok=True)
            raise
    return destination


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    try:
        print(backup(args.data_dir, args.output))
    except (OSError, sqlite3.Error, ValueError) as error:
        print(error, file=sys.stderr)
        sys.exit(1)
