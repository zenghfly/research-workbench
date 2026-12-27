"""Verify an app backup and restore it into a new local data directory."""

import argparse
import hashlib
import os
from pathlib import Path
import re
import sqlite3
import stat
import tempfile
from zipfile import BadZipFile, ZipFile

from workbench_store import MAX_ARTIFACT_BYTES, MAX_STORE_BYTES, read_object, sha_id


MANIFEST = "backup-manifest.json"
DATABASE = "metadata.sqlite3"
MANIFEST_LIMIT = 16 * 1024**2
DATABASE_LIMIT = 128 * 1024**2


def transfer(archive, name, output, expected_hash):
    sha = hashlib.sha256()
    with archive.open(name, "r") as source, os.fdopen(os.open(output, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "wb") as target:
        while block := source.read(1024**2):
            sha.update(block)
            target.write(block)
    if sha.hexdigest() != expected_hash:
        raise ValueError(f"备份条目指纹不一致：{name}")


def validate_index(archive):
    entries = archive.infolist()
    by_name = {entry.filename: entry for entry in entries}
    if len(entries) != len(by_name) or MANIFEST not in by_name or DATABASE not in by_name:
        raise ValueError("备份缺少必要文件或有重复条目。")
    for name, entry in by_name.items():
        if (name != entry.orig_filename or entry.is_dir() or entry.flag_bits & 1
                or stat.S_ISLNK(entry.external_attr >> 16)
                or (name not in (MANIFEST, DATABASE) and re.fullmatch(r"objects/[a-f0-9]{64}", name) is None)):
            raise ValueError("备份包含格式异常的条目。")
    if by_name[MANIFEST].file_size > MANIFEST_LIMIT or by_name[DATABASE].file_size > DATABASE_LIMIT:
        raise ValueError("备份的索引超出核验上限。")
    manifest = read_object(archive.read(MANIFEST))
    files = manifest.get("artifacts")
    db_hash = manifest.get("database_sha256")
    if manifest.get("schema") != "workbench.store-backup/v1" or not sha_id(db_hash) or not isinstance(files, list):
        raise ValueError("备份清单版本或指纹无效。")
    records = {}
    for entry in files:
        if not isinstance(entry, dict) or not sha_id(entry.get("id")) or type(entry.get("size")) is not int:
            raise ValueError("备份清单的工件记录无效。")
        artifact_id, size = entry["id"], entry["size"]
        item = by_name.get("objects/"+artifact_id)
        if item is None or size != item.file_size or not 0 < size <= MAX_ARTIFACT_BYTES or artifact_id in records:
            raise ValueError("备份中的工件缺失、重复或大小不一致。")
        records[artifact_id] = size
    if len(records) + 2 != len(by_name) or sum(records.values()) > MAX_STORE_BYTES:
        raise ValueError("备份清单不匹配或超出存储大小。")
    return db_hash, records


def verify_database(path, expected):
    connection = sqlite3.connect(path.as_uri()+"?mode=ro&immutable=1", uri=True)
    try:
        connection.execute("PRAGMA trusted_schema=OFF")
        if connection.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("SQLite 完整性检查未通过。")
        objects = dict(connection.execute("SELECT id, size FROM artifacts"))
        if objects != expected or connection.execute("PRAGMA foreign_key_check").fetchone():
            raise ValueError("数据库索引、作业引用或工件清单不一致。")
    finally:
        connection.close()


def restore(backup, destination):
    parent = destination.parent.resolve(strict=True)
    destination = parent / destination.name
    if destination.exists() or destination.is_symlink():
        raise ValueError("请选择一个尚不存在的新数据目录。")
    if destination.name in ("", ".", "..") or parent.as_posix().startswith("//"):
        raise ValueError("请选择本机的新数据目录。")
    with ZipFile(backup, "r") as archive, tempfile.TemporaryDirectory(dir=parent, prefix="workbench-restore-") as stage:
        root = Path(stage) / "verified"
        root.mkdir(mode=0o700)
        database = root / DATABASE
        objects = root / "objects"
        objects.mkdir(mode=0o700)
        db_hash, records = validate_index(archive)
        transfer(archive, DATABASE, database, db_hash)
        verify_database(database, records)
        for key in records:
            transfer(archive, "objects/"+key, objects / key, key)
        if root.resolve().parent.parent != parent or destination.parent.resolve() != parent:
            raise ValueError("还原位置需与临时验证目录位于同一本机目录。")
        if os.name == "nt":
            root.rename(destination)
        else:
            destination.mkdir(exist_ok=False)
            try:
                root.replace(destination)
            except OSError:
                destination.rmdir()
                raise
    return destination


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backup", type=Path, help="先前生成的备份 ZIP")
    parser.add_argument("--output-dir", type=Path, required=True, help="现有父目录中的新数据目录")
    args = parser.parse_args()
    try:
        destination = restore(args.backup, args.output_dir)
    except (BadZipFile, OSError, ValueError, sqlite3.Error) as error:
        parser.exit(1, f"还原失败：{error}\n")
    print(f"已校验并还原至 {destination}")


if __name__ == "__main__":
    main()
