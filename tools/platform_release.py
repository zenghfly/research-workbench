#!/usr/bin/env python3
"""Split, build and publish the offline workbench using the Python standard library."""
from __future__ import annotations

import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import errno
import hashlib
from html.parser import HTMLParser
import io
import json
import os
from pathlib import Path
import re
import shutil
import stat
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "workbench"))
sys.path.insert(0, str(ROOT / "tools"))
import web_build
from web_assets import web_shell
SCHEMA = "workbench.release/v1"
SOURCE_SNAPSHOT = "workbench.source-snapshot/v1"
EXTENSION_SCHEMA = "workbench.extensions/v1"
MARKER = re.compile(rb"@@WORKBENCH_BLOCK_[0-9]{4}@@")
CHARSET = re.compile(rb"<meta\s+charset\s*=\s*[\"']?utf-8[\"']?\s*/?>", re.I)
HEAD_END = re.compile(rb"</head\s*>\s*<body\b", re.I)
BODY_END = re.compile(rb"</body\s*>\s*</html\s*>\s*\Z", re.I)
MANIFEST = re.compile(
    rb'<script type="application/json" id="platform-release-manifest">\n(.+?)\n</script>\n',
    re.S,
)
VERSION = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}\Z")
RESERVED = re.compile(r"(?i)(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)")
ASSET_ID = re.compile(r"[^a-zA-Z0-9_-]+")
WINDOWS_PATH_SPECIAL = re.compile(r'[\\:\x00-\x1f<>"|?*]')


class ReleaseError(Exception):
    """A clear failure that leaves the active release intact."""


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def json_bytes(data: dict | list) -> bytes:
    return (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def json_read(path: Path) -> dict:
    return json.loads(path.read_bytes())


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def contained(path: Path, parent: Path) -> Path:
    candidate = path.resolve()
    if not candidate.is_relative_to(parent.resolve()) or candidate == parent.resolve():
        raise ReleaseError(f"路径超出工作台目录：{path}")
    return candidate


def active_path(root: Path) -> Path:
    return contained(root / "html" / "index.html", root)


def archive_path(root: Path, version: str) -> Path:
    if not VERSION.fullmatch(version) or version.endswith(".") or RESERVED.match(version):
        raise ReleaseError("版本号需为 1–80 位字母、数字、点、下划线或短线，以字母或数字开头。")
    return contained(root / "releases" / version, root / "releases")


def html_boundaries(raw: bytes) -> tuple[re.Match[bytes], re.Match[bytes], re.Match[bytes]]:
    charset, head, tail = CHARSET.search(raw[:8192]), HEAD_END.search(raw), BODY_END.search(raw)
    if not (charset and head and tail and charset.end() < head.start() < tail.start()):
        raise ReleaseError("工作台缺少可定位的 UTF-8 页头或文档边界。")
    return charset, head, tail


class AssetScanner(HTMLParser):
    """Locate raw script/style contents using byte-aligned Latin-1 positions."""

    def __init__(self, raw: bytes):
        super().__init__(convert_charrefs=False)
        self.line_start = [0] + [match.end() for match in re.finditer(rb"\n", raw)]
        self.pending = None
        self.blocks = []

    def byte_position(self) -> int:
        line, column = self.getpos()
        return self.line_start[line - 1] + column

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style"}:
            self.pending = (tag, dict(attrs), self.byte_position() + len(self.get_starttag_text()))

    def handle_endtag(self, tag):
        if not self.pending or self.pending[0] != tag:
            return
        block, attributes, first = self.pending
        last = self.byte_position()
        if last > first:
            self.blocks.append((block, attributes, first, last))
        self.pending = None


def classify(tag: str, attributes: dict) -> tuple[str,str,str]:
    kind = (attributes.get("type") or "").lower()
    tag_id = ASSET_ID.sub("-", attributes.get("id") or "").strip("-")
    if tag == "style":
        return "styles", tag_id or "inline-style", ".css"
    if "json" in kind:
        return "data", tag_id or "inline-data", ".json"
    if kind in {"", "module", "application/javascript", "text/javascript", "text/ecmascript"}:
        return "scripts", tag_id or "inline-script", ".js"
    return "data", tag_id or "inline-resource", ".txt"


def remove_stage(stage: Path, parent: Path, label: str) -> None:
    if not stage.exists():
        return
    if stage.resolve().parent != parent.resolve() or not stage.name.startswith(label):
        raise ReleaseError("临时目录不属于工作台发布区。")
    shutil.rmtree(stage)


def split_source(root: Path, source: Path) -> int:
    """Split once. Authored platform files live alongside, outside the legacy folder."""
    src = contained(root / "src", root)
    target = src / "legacy"
    if target.exists():
        raise ReleaseError("src/legacy 已存在，可直接维护其中的模板和资产。重新拆分请使用独立工作台根目录。")
    raw = source.read_bytes()
    html_boundaries(raw)
    if MARKER.search(raw) or MANIFEST.search(raw[:32 * 1024]):
        raise ReleaseError("初始来源已含发布清单或源码占位符。请选择未拆分的工作台快照。")
    scanner = AssetScanner(raw)
    scanner.feed(raw.decode("latin-1"))
    scanner.close()
    if not scanner.blocks or len(scanner.blocks) > 9999:
        raise ReleaseError("未发现可拆分的 CSS/JS，或资产数量超过模板上限。")

    src.mkdir(parents=True, exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix=".legacy-split-", dir=src))
    try:
        inventory = {}
        previous = 0
        with (stage / "index.template.html").open("wb") as template:
            for number, (tag, attributes, first, last) in enumerate(scanner.blocks, 1):
                folder, stem, extension = classify(tag, attributes)
                path = f"{folder}/{number:04}-{stem[:64]}{extension}"
                marker = f"@@WORKBENCH_BLOCK_{number:04}@@"
                destination = stage / path
                destination.parent.mkdir(exist_ok=True)
                destination.write_bytes(raw[first:last])
                inventory[marker] = path
                template.write(raw[previous:first])
                template.write(marker.encode("ascii"))
                previous = last
            template.write(raw[previous:])
        (stage / "blocks.json").write_bytes(json_bytes({
            "schema": "workbench.source-blocks/v1",
            "original_filename": source.name,
            "original_sha256": sha256(raw),
            "blocks": inventory,
        }))
        if render_legacy(stage) != raw:
            raise ReleaseError("拆分后逐字节复原核对失败。")
        os.replace(stage, target)
    finally:
        remove_stage(stage, src, ".legacy-split-")
    return len(inventory)


def render_legacy(folder: Path, hashes: dict[str,str] | None = None) -> bytes:
    inventory_bytes = (folder / "blocks.json").read_bytes()
    inventory = json.loads(inventory_bytes)
    if inventory.get("schema") != "workbench.source-blocks/v1" or not isinstance(inventory.get("blocks"), dict):
        raise ReleaseError("源码索引 blocks.json 缺少正确的格式。")
    blocks = inventory["blocks"]
    shell = (folder / "index.template.html").read_bytes()
    if hashes is not None:
        hashes["src/legacy/blocks.json"] = sha256(inventory_bytes)
        hashes["src/legacy/index.template.html"] = sha256(shell)
    if b"<!--WB_PAGE_NAV-->" in shell:
        from page_registry import render_navigation
        try:
            shell = render_navigation(shell, (folder / "data/0134-result-manifest.json").read_bytes())
        except (ValueError, KeyError, TypeError) as error:
            raise ReleaseError(f"Page registry validation failed: {error}") from error
    consumed = set()
    position = 0
    with io.BytesIO() as result:
        for match in MARKER.finditer(shell):
            key = match.group().decode("ascii")
            if key in consumed or key not in blocks:
                raise ReleaseError(f"模板使用重复或未登记的占位符：{key}")
            asset = contained(folder / blocks[key], folder)
            value = asset.read_bytes()
            if hashes is not None:
                hashes["src/legacy/"+asset.relative_to(folder).as_posix()] = sha256(value)
            closing_tag = b"</style" if asset.suffix == ".css" else b"</script"
            if re.search(closing_tag + rb"\s*>", value, re.I):
                raise ReleaseError(f"资产内含提前关闭标签：{asset.name}")
            result.write(shell[position:match.start()])
            result.write(value)
            position = match.end()
            consumed.add(key)
        if consumed != set(blocks):
            raise ReleaseError("源码索引中的部分资产没有被模板引用。")
        result.write(shell[position:])
        return result.getvalue()


def wrap_optional(
    path: Path, tag: str, element_id: str, hashes: dict[str,str] | None = None,
    *, source_key: str = "", required: bool = False,
) -> bytes:
    if not path.is_file():
        if required:
            raise ReleaseError(f"缺少登记的扩展文件：{source_key}")
        return b""
    raw = path.read_bytes()
    if hashes is not None:
        hashes[source_key or "src/"+path.name] = sha256(raw)
    raw.decode("utf-8")
    if re.search(rb"</" + tag.encode() + rb"\s*>", raw, re.I):
        raise ReleaseError(f"界面资产内含提前关闭标签：{path.name}")
    return b"\n<" + tag.encode() + b' id="' + element_id.encode() + b'">\n' + raw + b"\n</" + tag.encode() + b">\n"


def compile_extensions(src: Path, hashes: dict[str,str] | None = None) -> bytes:
    registry = src / "extensions.json"
    if not registry.exists() and not registry.is_symlink():
        return b""
    raw = contained(registry, src).read_bytes()
    data = json.loads(raw)
    if not isinstance(data, dict) or data.get("schema") != EXTENSION_SCHEMA or not isinstance(data.get("modules"), list):
        raise ReleaseError("extensions.json 应使用 workbench.extensions/v1 格式，并包含 modules 路径数组。")
    if hashes is not None:
        hashes["src/extensions.json"] = sha256(raw)
    modules = []
    seen = set()
    directory = contained(src / "extensions", src)
    if directory != src / "extensions":
        raise ReleaseError("扩展目录须实际位于 src/extensions。")
    for position, entry in enumerate(data["modules"], 1):
        parts = entry.split("/") if isinstance(entry, str) else []
        if not parts or any(
            not part or part in {".",".."} or part != part.strip()
            or part.endswith(".") or WINDOWS_PATH_SPECIAL.search(part) or RESERVED.match(part)
            for part in parts
        ):
            raise ReleaseError(f"第 {position} 项扩展须使用 src/extensions 内的相对路径。")
        asset = contained(directory.joinpath(*parts), directory)
        key = asset.as_posix().casefold()
        if key in seen:
            raise ReleaseError(f"重复登记扩展：{entry}")
        seen.add(key)
        extension = Path(entry).suffix.lower()
        if extension not in {".css",".js"}:
            raise ReleaseError(f"扩展需为 CSS 或 JS 文件：{entry}")
        tag = "style" if extension == ".css" else "script"
        modules.append(wrap_optional(
            asset, tag, f"workbench-extension-{position:03d}", hashes,
            source_key="src/extensions/"+entry, required=True,
        ))
    return b"".join(modules)


def compile_source(root: Path, hashes: dict[str,str] | None = None) -> bytes:
    src = contained(root / "src", root)
    extensions = compile_extensions(src, hashes)
    source = render_legacy(contained(src / "legacy", src), hashes)
    _, head, tail = html_boundaries(source)
    style = wrap_optional(src / "platform-panel.css", "style", "workbench-platform-style", hashes)
    script = wrap_optional(src / "platform-panel.js", "script", "workbench-platform-script", hashes)
    if not style and not script and not extensions:
        return source
    return source[:head.start()] + style + source[head.start():tail.start()] + script + extensions + source[tail.start():]


def pack(root: Path, version: str, notes: str, released_at: str | None, hashes: dict[str,str] | None = None) -> tuple[bytes,dict]:
    source = compile_source(root, hashes)
    if len(notes) > 2400:
        raise ReleaseError("版本说明最多 2400 个字符。")
    metadata = {
        "schema": SCHEMA,
        "schema_version": 1,
        "version": version,
        "released_at": released_at,
        "notes": notes,
        "source_sha256": sha256(source),
    }
    encoded = json_bytes(metadata).rstrip(b"\n").replace(b"<", b"\\u003c")
    offset = CHARSET.search(source[:8192]).end()
    manifest = b'<script type="application/json" id="platform-release-manifest">\n' + encoded + b"\n</script>\n"
    return source[:offset] + manifest + source[offset:], metadata


def extract_manifest(data: bytes) -> dict:
    match = MANIFEST.search(data[:32 * 1024])
    if not match:
        raise ReleaseError("HTML 缺少平台发布清单。")
    metadata = json.loads(match.group(1))
    if not isinstance(metadata, dict) or metadata.get("schema") != SCHEMA or metadata.get("schema_version") != 1:
        raise ReleaseError("HTML 的发布清单版本不受支持。")
    prefix = memoryview(data)
    digest = hashlib.sha256()
    digest.update(prefix[:match.start()])
    digest.update(prefix[match.end():])
    if digest.hexdigest() != metadata.get("source_sha256"):
        raise ReleaseError("HTML 内容与内嵌源码指纹不一致。")
    return metadata


@contextmanager
def exclusive(root: Path):
    root.mkdir(parents=True, exist_ok=True)
    with (root / ".platform-release.lock").open("a+b") as handle:
        if os.name == "nt":
            import msvcrt
            handle.seek(0, os.SEEK_END)
            if handle.tell() == 0:
                handle.write(b"\0")
                handle.flush()
            handle.seek(0)
            try:
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            except OSError as error:
                raise ReleaseError("另一项发布或回退正在进行。") from error
            try:
                yield
            finally:
                handle.seek(0)
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            try:
                fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError as error:
                raise ReleaseError("另一项发布或回退正在进行。") from error
            try:
                yield
            finally:
                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)


def flush_file(path: Path, data: bytes) -> None:
    with path.open("xb") as handle:
        handle.write(data)
        handle.flush()
        os.fsync(handle.fileno())


def flush_directory(path: Path) -> None:
    if os.name == "nt":
        return
    descriptor = os.open(path, os.O_RDONLY)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def replace_mirror(temporary: Path, target: Path) -> None:
    if os.name != "nt":
        os.replace(temporary, target)
        return
    # ReplaceFile transfers the target's ACL, unlike MoveFileEx/os.replace.
    import ctypes
    from ctypes import wintypes
    operation = ctypes.WinDLL("kernel32", use_last_error=True).ReplaceFileW
    operation.argtypes = [wintypes.LPCWSTR] * 3 + [wintypes.DWORD, wintypes.LPVOID, wintypes.LPVOID]
    operation.restype = wintypes.BOOL
    if not operation(str(target), str(temporary), None, 0, None, None):
        raise ctypes.WinError(ctypes.get_last_error())


def retain_posix_permissions(source: Path, fd: int) -> None:
    original, staged = source.stat(), os.fstat(fd)
    if (original.st_uid, original.st_gid) != (staged.st_uid, staged.st_gid):
        os.fchown(fd, original.st_uid, original.st_gid)
    os.fchmod(fd, stat.S_IMODE(original.st_mode))
    if sys.platform.startswith("linux"):
        acl = "system.posix_acl_access"
        try:
            value = os.getxattr(source, acl)
        except OSError as error:
            if error.errno not in {errno.ENODATA, errno.ENOTSUP}:
                raise
            # A newly created file can inherit its directory's default ACL.
            if acl in os.listxattr(fd):
                os.removexattr(fd, acl)
        else:
            os.setxattr(fd, acl, value)


def atomic_write(path: Path, data: bytes, *, mode_if_absent: int | None = None, expected_sha: str | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, filename = tempfile.mkstemp(prefix=".platform-write-", dir=path.parent)
    temporary = Path(filename)
    try:
        with os.fdopen(descriptor, "wb") as handle:
            handle.write(data)
            handle.flush()
            if expected_sha is not None and os.name != "nt":
                retain_posix_permissions(path, handle.fileno())
            elif mode_if_absent is not None and os.name != "nt":
                try:
                    mode = stat.S_IMODE(path.stat().st_mode)
                except FileNotFoundError:
                    mode = mode_if_absent
                os.fchmod(handle.fileno(), mode)
            os.fsync(handle.fileno())
        for attempt in range(7):
            try:
                if expected_sha is None:
                    os.replace(temporary, path)
                else:
                    if path.is_symlink() or not path.is_file() or file_sha256(path) != expected_sha:
                        raise ReleaseError("镜像在准备替换期间发生变化；已保留现场文件。")
                    replace_mirror(temporary, path)
                break
            except PermissionError:
                if attempt == 6:
                    raise
                time.sleep(.15)
        flush_directory(path.parent)
    finally:
        temporary.unlink(missing_ok=True)


def archived(root: Path, version: str) -> tuple[bytes,dict]:
    directory = archive_path(root, version)
    metadata = json_read(directory / "manifest.json")
    if not isinstance(metadata, dict):
        raise ReleaseError(f"归档 {version} 的记录格式错误。")
    raw = (directory / "index.html").read_bytes()
    embedded = extract_manifest(raw)
    if metadata.get("artifact_sha256") != sha256(raw) or metadata.get("bytes") != len(raw):
        raise ReleaseError(f"归档 {version} 的 HTML 指纹或长度不一致。")
    if metadata.get("release") != embedded or embedded.get("version") != version:
        raise ReleaseError(f"归档 {version} 的内嵌清单和外部记录不一致。")
    return raw, metadata


def mirror_config(root: Path) -> list[tuple[Path,str]] | None:
    config = root / ".platform-local.json"
    if not config.exists() and not config.is_symlink():
        return None
    data = json_read(config)
    if not isinstance(data, dict) or data.get("schema") != "workbench.local/v1" or not isinstance(data.get("mirrors"), list):
        raise ReleaseError(".platform-local.json 须使用 workbench.local/v1 和 mirrors 数组。")
    mirrors = []
    seen = set()
    for entry in data["mirrors"]:
        if not isinstance(entry, dict) or not isinstance(entry.get("path"), str):
            raise ReleaseError("每个镜像须登记绝对 HTML 路径和初始 SHA-256。")
        path = Path(entry["path"])
        initial = entry.get("initial_sha256")
        if not path.is_absolute() or path.suffix.lower() != ".html" or not isinstance(initial, str) or not re.fullmatch("[0-9a-fA-F]{64}", initial):
            raise ReleaseError("镜像须给出绝对 .html 路径和 64 位十六进制 initial_sha256。")
        resolved = path.resolve()
        if path.is_symlink() or resolved == active_path(root) or any(resolved.is_relative_to((root / name).resolve()) for name in ("src", "releases")):
            raise ReleaseError(f"镜像不得指向符号链接、源码、归档或发布入口：{path}")
        if resolved in seen:
            raise ReleaseError(f"镜像重复登记：{path}")
        seen.add(resolved)
        mirrors.append((path, initial.lower()))
    return mirrors


def matches_archive(root: Path, digest: str) -> bool:
    # A matching sidecar alone cannot authorize overwriting an edited file.
    for folder in (root / "releases").iterdir():
        if not folder.is_dir() or not VERSION.fullmatch(folder.name):
            continue
        try:
            metadata = json_read(folder / "manifest.json")
        except (FileNotFoundError, ValueError):
            continue
        if isinstance(metadata, dict) and metadata.get("artifact_sha256") == digest:
            archived(root, folder.name)
            return True
    return False


def sync_mirrors(root: Path, raw: bytes, record: dict, *, write: bool) -> dict | None:
    try:
        settings = mirror_config(root)
    except (OSError, ValueError, ReleaseError) as error:
        return {"ok": False, "error": str(error), "targets": []}
    if settings is None:
        return None
    targets = []
    for path, initial in settings:
        target = {"path": str(path)}
        targets.append(target)
        try:
            if not path.exists():
                target["state"] = "missing"
                continue
            if not path.is_file() or path.is_symlink():
                raise ReleaseError("镜像须为已有的常规 HTML 文件。")
            existing = file_sha256(path)
            target["sha256"] = existing
            if existing == record["artifact_sha256"]:
                target["state"] = "current"
            elif existing != initial and not matches_archive(root, existing):
                target["state"] = "conflict"
            elif write:
                atomic_write(path, raw, expected_sha=existing)
                target.update(state="synced", sha256=record["artifact_sha256"])
            else:
                target["state"] = "pending"
        except (OSError, ValueError, TypeError, KeyError, ReleaseError) as error:
            target.update(state="error", error=str(error))
    return {"ok": all(t["state"] in {"current", "synced"} for t in targets), "targets": targets}


def activation_result(root: Path, raw: bytes, record: dict) -> dict:
    mirrors = sync_mirrors(root, raw, record, write=True)
    if mirrors is None:
        return record
    return {**record, "active_version": record["release"]["version"], "mirror_sync": mirrors}


def prepare_web(root, raw, embedded, *, preview=None):
    return web_build.emit(raw, embedded, active_path(root), atomic_write, file_sha256, preview=preview)


def release(root: Path, version: str, notes: str) -> dict:
    if version.lower() == "preview":
        raise ReleaseError("preview 预留给本地构建。请选择正式版本号。")
    with exclusive(root):
        directory = archive_path(root, version)
        if directory.parent.exists() and any(
            entry.name.casefold() == version.casefold() for entry in directory.parent.iterdir()
        ):
            raise ReleaseError(f"版本 {version} 已归档。可用 rollback 激活该版本，或使用新版本号。")
        source_files = {}
        raw, embedded = pack(root, version, notes, utc_now(), source_files)
        snapshot = json_bytes({"schema": SOURCE_SNAPSHOT,"paths": dict(sorted(source_files.items()))})
        record = {
            "release": embedded, "artifact_sha256": sha256(raw),
            "bytes": len(raw), "source_files_sha256": sha256(snapshot),
        }
        prepare_web(root, raw, embedded)
        releases = directory.parent
        releases.mkdir(parents=True, exist_ok=True)
        stage = Path(tempfile.mkdtemp(prefix=".platform-candidate-", dir=releases))
        try:
            flush_file(stage / "index.html", raw)
            flush_file(stage / "manifest.json", json_bytes(record))
            flush_file(stage / "source-files.json", snapshot)
            if extract_manifest(raw) != embedded or file_sha256(stage / "index.html") != record["artifact_sha256"]:
                raise ReleaseError("候选版本内嵌清单核对失败。")
            flush_directory(stage)
            os.replace(stage, directory)
            flush_directory(releases)
        finally:
            remove_stage(stage, releases, ".platform-candidate-")
        # No sidecar to switch: the active HTML already holds its complete release record.
        atomic_write(active_path(root), raw, mode_if_absent=0o644)
        return activation_result(root, raw, record)


def rollback(root: Path, version: str) -> dict:
    with exclusive(root):
        raw, record = archived(root, version)
        prepare_web(root, raw, record["release"])
        atomic_write(active_path(root), raw, mode_if_absent=0o644)
        return activation_result(root, raw, record)


def verified_active(root: Path) -> tuple[bytes,dict]:
    active = active_path(root).read_bytes()
    metadata = extract_manifest(active)
    frozen, record = archived(root, metadata["version"])
    if sha256(active) != record["artifact_sha256"] or active != frozen:
        raise ReleaseError("当前入口与归档版本不一致。")
    if "source_files_sha256" in record:
        archived_sources(root, metadata["version"])
    return active, record


def sync(root: Path) -> dict:
    with exclusive(root):
        active, record = verified_active(root)
        mirrors = sync_mirrors(root, active, record, write=True)
        return {"active_version": record["release"]["version"], "mirror_sync": mirrors or {"ok": True, "targets": []}}


def check(root: Path) -> dict:
    source = compile_source(root)
    if not active_path(root).exists():
        return {"source_ok": True, "active": None, "source_sha256": sha256(source)}
    active, record = verified_active(root)
    metadata = record["release"]
    result = {"source_ok": True, "active": metadata, "matches_current_sources": sha256(source) == metadata["source_sha256"]}
    if web_build.PROVIDER_MARK in active:
        result["web"] = web_build.verify(web_shell(active_path(root), metadata), active_path(root).parent, file_sha256, metadata)
    mirrors = sync_mirrors(root, active, record, write=False)
    if mirrors is not None:
        result["mirror_sync"] = mirrors
    return result


def archived_sources(root: Path, version: str) -> dict[str,str]:
    folder = archive_path(root, version)
    metadata_path = folder / "manifest.json"
    if not metadata_path.is_file():
        raise ReleaseError(f"本地没有版本 {version} 的归档。")
    metadata = json_read(metadata_path)
    if not isinstance(metadata, dict):
        raise ReleaseError(f"归档 {version} 的记录格式错误。")
    snapshot_path = folder / "source-files.json"
    if not snapshot_path.is_file() or "source_files_sha256" not in metadata:
        raise ReleaseError(f"版本 {version} 未记录源码文件指纹，仍可通过 rollback 恢复完整 HTML。")
    raw = snapshot_path.read_bytes()
    data = json.loads(raw)
    if sha256(raw) != metadata["source_files_sha256"] or not isinstance(data, dict) or data.get("schema") != SOURCE_SNAPSHOT or not isinstance(data.get("paths"),dict):
        raise ReleaseError(f"版本 {version} 的源码文件清单无法核对。")
    return data["paths"]


def diff(root: Path, old: str, new: str | None) -> dict:
    before = archived_sources(root, old)
    if new:
        after = archived_sources(root, new)
    else:
        after = {}
        compile_source(root, after)
    return {
        "old": old, "new": new or "working-tree",
        "added": sorted(after.keys() - before.keys()),
        "modified": sorted(path for path in before.keys() & after.keys() if before[path] != after[path]),
        "deleted": sorted(before.keys() - after.keys()),
    }


def history(root: Path) -> dict:
    path = active_path(root)
    active = extract_manifest(path.read_bytes()).get("version") if path.exists() else None
    directory = root / "releases"
    versions = []
    if directory.exists():
        for folder in directory.iterdir():
            if not folder.is_dir() or not VERSION.fullmatch(folder.name):
                continue
            records = folder / "manifest.json"
            if records.is_file():
                record = json_read(records)
                versions.append({"current": folder.name == active, **record})
    return {"active": active, "releases": sorted(versions,key=lambda item:item["release"]["released_at"] or "",reverse=True)}


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT, help="独立工作台根目录，默认使用本脚本的上两级目录")
    commands = parser.add_subparsers(dest="command", required=True)
    importer = commands.add_parser("split", help="拆分一个未发布的 HTML 快照")
    importer.add_argument("source",type=Path)
    build = commands.add_parser("build", help="生成用于本地验证的 HTML")
    build.add_argument("--output",type=Path)
    build.add_argument("--target", choices=("offline", "web"), default="offline")
    publish = commands.add_parser("release", help="归档并启用一个新版本")
    publish.add_argument("version")
    publish.add_argument("--note", default="")
    commands.add_parser("check", help="核对源码、当前入口与归档")
    commands.add_parser("sync", help="核对当前归档并重试本机固定入口同步")
    commands.add_parser("history", help="列出本地归档和当前版本")
    compare = commands.add_parser("diff", help="列出两版源码文件的新增、修改和删除")
    compare.add_argument("old")
    compare.add_argument("new", nargs="?")
    restore = commands.add_parser("rollback", help="核对并恢复指定完整版本")
    restore.add_argument("version")
    arguments = parser.parse_args()
    root = arguments.root.resolve()
    try:
        if arguments.command == "split":
            with exclusive(root):
                result = {"split_assets": split_source(root, arguments.source.resolve())}
        elif arguments.command == "build":
            folder = root / "build" / "web" if arguments.target == "web" else root / "build"
            output = (arguments.output or folder / "index.html").resolve()
            if output == active_path(root) or any(
                output.is_relative_to((root / folder).resolve()) for folder in ("src","releases")
            ):
                raise ReleaseError("构建预览需要独立输出位置。请用 release 或 rollback 更新发布入口。")
            if arguments.output and any(path.resolve() == output for path, _ in mirror_config(root) or []):
                raise ReleaseError("该位置已登记为固定发布入口。请用 sync 同步当前正式版本。")
            candidate, metadata = pack(root, "preview", "", None)
            result = {"output": str(output), "release": metadata}
            if arguments.target == "web":
                if output.is_relative_to(active_path(root).parent):
                    raise ReleaseError("站点预览不能写入正式发布目录。")
                report = prepare_web(root, candidate, metadata, preview=output)
                if not report:
                    raise ReleaseError("当前源码尚未包含按需资源适配器。")
                result["web"] = {"shell_bytes": report["shell_bytes"], "unique_assets": len(report["assets"]),
                                 "shell_gzip_bytes": report["shell_gzip_bytes"]}
            else:
                atomic_write(output, candidate)
        elif arguments.command == "release":
            result = release(root, arguments.version, arguments.note)
        elif arguments.command == "rollback":
            result = rollback(root, arguments.version)
        elif arguments.command == "check":
            result = check(root)
        elif arguments.command == "sync":
            result = sync(root)
        elif arguments.command == "diff":
            result = diff(root, arguments.old, arguments.new)
        else:
            result = history(root)
        print(json.dumps(result,ensure_ascii=False,indent=2))
        if "mirror_sync" in result and not result["mirror_sync"]["ok"]:
            print("当前平台版本已启用。固定入口未全部同步；核对各目标状态后可用 sync 重试。", file=sys.stderr)
            return 1
        return 0
    except (OSError, ValueError, TypeError, KeyError, ReleaseError) as error:
        print(f"操作失败。{error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
