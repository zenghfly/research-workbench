#!/usr/bin/env python3
"""Package workbench sources and restore the exact recorded HTML release."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile

import platform_release as release


PACKAGE = "科研工作台平台"
RECORDS = ("manifest.json", "source-files.json")
TREES = ("src", "tools", "tests", "workbench")
ROOT_FILES = (
    ".dockerignore", ".env.example", ".gitattributes", ".gitignore", "Caddyfile",
    "Dockerfile", "compose.restore.yaml", "compose.yaml", "requirements.lock",
    "README.md", "API.md", "服务器部署与运维.md",
)
EXCLUDED_DIRS = {
    ".git", ".mypy_cache", ".pytest_cache", ".ruff_cache", ".venv",
    "__pycache__", "backups", "node_modules", "restore", "runtime",
}


def regular_file(path, root):
    if not path.is_file() or path.resolve() != path or not path.is_relative_to(root):
        raise release.ReleaseError(f"缺少常规文件或路径指向其他位置。{path}")
    return path


def package_files(root):
    for filename in ROOT_FILES:
        path = root / filename
        yield filename, regular_file(path, root)
    for tree in TREES:
        folder = root / tree
        if not folder.is_dir() or folder.resolve() != folder:
            raise release.ReleaseError(f"缺少打包目录或目录指向其他位置。{folder}")
        for base, directories, files in os.walk(folder):
            path = Path(base)
            directories[:] = sorted(
                name for name in directories
                if name.casefold() not in EXCLUDED_DIRS and not name.startswith(".")
            )
            if any((path / name).resolve() != path / name for name in directories):
                raise release.ReleaseError(f"待打包目录含有文件系统链接。{path}")
            for name in sorted(files):
                if name.startswith(".") or name.lower().endswith((".pyc", ".pyo", ".tmp", ".log", ".zip")):
                    continue
                source = regular_file(path / name, root)
                yield source.relative_to(root).as_posix(), source


def load_records(directory, root):
    raw = {name: regular_file(directory / name, root).read_bytes() for name in RECORDS}
    manifest = json.loads(raw["manifest.json"])
    snapshot = json.loads(raw["source-files.json"])
    if (
        not isinstance(manifest, dict)
        or release.sha256(raw["source-files.json"]) != manifest.get("source_files_sha256")
        or not isinstance(snapshot, dict)
        or snapshot.get("schema") != release.SOURCE_SNAPSHOT
        or not isinstance(snapshot.get("paths"), dict)
        or not isinstance(manifest.get("release"), dict)
    ):
        raise release.ReleaseError("发布记录或源码清单校验失败。")
    return raw, manifest, snapshot["paths"]


def active_records(root, expected_version):
    active = regular_file(root / "html" / "index.html", root)
    active_raw = active.read_bytes()
    embedded = release.extract_manifest(active_raw)
    version = embedded.get("version")
    if expected_version is not None and version != expected_version:
        raise release.ReleaseError("活动版本与指定打包版本不同。")
    archive = release.archive_path(root, version)
    frozen = regular_file(archive / "index.html", root)
    records, manifest, source_files = load_records(archive, root)
    artifact_hash = release.sha256(active_raw)
    if (
        manifest["release"] != embedded
        or manifest.get("artifact_sha256") != artifact_hash
        or manifest.get("bytes") != len(active_raw)
        or release.file_sha256(frozen) != artifact_hash
    ):
        raise release.ReleaseError("活动 HTML 与发布归档不一致。")
    return records, embedded, source_files


def verify_source_snapshot(archive, source_files):
    for filename, expected in source_files.items():
        digest = hashlib.sha256()
        with archive.open(f"{PACKAGE}/{filename}") as source:
            for block in iter(lambda: source.read(1024 * 1024), b""):
                digest.update(block)
        if digest.hexdigest() != expected:
            raise release.ReleaseError(f"源码与已发布版本不同。{filename}")


def create_package(root, output, expected_version):
    with release.exclusive(root):
        records, embedded, source_files = active_records(root, expected_version)
        version = embedded["version"]
        target = output or root.parent / f"{PACKAGE}-{version}-源码与部署.zip"
        target = target.resolve()
        if target.suffix.lower() != ".zip" or target.is_relative_to(root):
            raise release.ReleaseError("请将 ZIP 保存到工作台根目录之外。")
        target.parent.mkdir(parents=True, exist_ok=True)
        files = dict(package_files(root))
        if not source_files.keys() <= files.keys():
            raise release.ReleaseError("构建源码清单与 ZIP 收录范围不一致。")
        descriptor, stage = tempfile.mkstemp(prefix=".workbench-package-", suffix=".tmp", dir=target.parent)
        os.close(descriptor)
        temporary = Path(stage)
        try:
            with ZipFile(temporary, "w", compression=ZIP_DEFLATED, compresslevel=6, strict_timestamps=False) as archive:
                for relative, source in files.items():
                    archive.write(source, f"{PACKAGE}/{relative}")
                for name, raw in records.items():
                    archive.writestr(f"{PACKAGE}/package-info/{name}", raw)
            with ZipFile(temporary) as archive:
                verify_source_snapshot(archive, source_files)
            with temporary.open("rb+") as stream:
                os.fsync(stream.fileno())
            os.replace(temporary, target)
            release.flush_directory(target.parent)
        finally:
            temporary.unlink(missing_ok=True)
    return {
        "output": str(target), "bytes": target.stat().st_size, "version": version,
        "source_sha256": embedded["source_sha256"], "sha256": release.file_sha256(target),
    }


def record_release(root, package_records, embedded, html, metadata):
    target = release.archive_path(root, embedded["version"])
    if target.exists():
        _, stored = release.archived(root, embedded["version"])
        if stored != metadata or any((target / name).read_bytes() != raw for name, raw in package_records.items()):
            raise release.ReleaseError("该版本已归档，但内容与发布包不同。")
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix=".platform-candidate-", dir=target.parent))
    try:
        release.flush_file(stage / "index.html", html)
        for name, raw in package_records.items():
            release.flush_file(stage / name, raw)
        os.replace(stage, target)
        release.flush_directory(target.parent)
    finally:
        release.remove_stage(stage, target.parent, ".platform-candidate-")


def restore_package(root, expected_version):
    with release.exclusive(root):
        records, metadata, expected_hashes = load_records(root / "package-info", root)
        embedded = metadata["release"]
        version = embedded["version"]
        if expected_version is not None and version != expected_version:
            raise release.ReleaseError("包内记录与指定还原版本不同。")
        active_path = release.active_path(root)
        if active_path.exists() and release.file_sha256(active_path) != metadata.get("artifact_sha256"):
            raise release.ReleaseError("现有活动 HTML 属于另一个版本。请在独立解压目录还原。")
        rebuilt_hashes = {}
        html, rebuilt = release.pack(root, version, embedded["notes"], embedded["released_at"], rebuilt_hashes)
        if (
            rebuilt_hashes != expected_hashes or rebuilt != embedded
            or release.sha256(html) != metadata.get("artifact_sha256")
            or len(html) != metadata.get("bytes")
        ):
            raise release.ReleaseError("重建结果与发布指纹不一致。请核对解压文件和版本。")
        release.prepare_web(root, html, embedded)
        record_release(root, records, embedded, html, metadata)
        if not active_path.exists():
            release.atomic_write(active_path, html)
            if os.name != "nt":
                active_path.chmod(0o644)
    return {
        "version": version, "source_sha256": rebuilt["source_sha256"],
        "artifact_sha256": metadata["artifact_sha256"], "active": str(active_path),
    }


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", nargs="?", choices=("package", "restore"), default="package")
    parser.add_argument("--root", type=Path, default=release.ROOT)
    parser.add_argument("--version", help="核对要打包或还原的版本号")
    parser.add_argument("--output", type=Path, help="可选 ZIP 输出路径")
    args = parser.parse_args()
    if args.command == "restore" and args.output is not None:
        parser.error("restore 使用解压目录的 html/index.html。")
    try:
        root = args.root.resolve(strict=True)
        if args.command == "restore":
            result = restore_package(root, args.version)
        else:
            result = create_package(root, args.output, args.version)
        print(json.dumps(result, ensure_ascii=False, indent=2))
    except (OSError, TypeError, ValueError, KeyError, release.ReleaseError) as error:
        print(f"操作失败。{error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
