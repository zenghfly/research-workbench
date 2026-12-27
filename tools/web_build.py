"""Emit the progressive HTTP shell and its byte-preserving content-addressed media."""
import base64
import binascii
import hashlib
import gzip
import json
from pathlib import Path
import re

from web_assets import ASSET_PATH, MEDIA_TYPES, web_shell

DATA_URL = re.compile(rb'data:([a-z0-9.+/-]+);base64,([A-Za-z0-9+/=]+)', re.I)
FONT_URL = re.compile(rb'data:font/woff2;base64,[A-Za-z0-9+/=]{512,}')
ATTRIBUTE = re.compile(rb'(?P<attr>\s(?:src|href)=")(?P<url>data:[a-zA-Z0-9.+/-]+;base64,[a-zA-Z0-9+/=]{512,})"')
# Archive badges have online sources alongside them. Keep machine-specific paths in the offline edition.
LOCAL_ARCHIVE_LINK = re.compile(
    rb'<a\b[^<>]*?\shref="file:[^"<>]+"[^<>]*>(?P<label>[^<>]+)</a>', re.I
)

EXTENSIONS = {mime: ext for ext, mime in MEDIA_TYPES.items()}
PROVIDER_MARK = b'workbench.http-assets/v1'
SHELL_GZIP_BUDGET = 2_621_440  # 2.5 MiB, compressed at gzip level 6


def compact(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c").encode("utf-8")


def emit(raw, release, offline_path, write, file_digest, *, preview=None):
    """Persist every referenced asset before publishing any shell that references it."""
    if PROVIDER_MARK not in raw:
        return None  # Archived releases predating the adapter remain fully self-contained.
    destination = preview or web_shell(offline_path, release)
    base = preview.parent if preview else offline_path.parent
    cas = base / "assets" / "cas"
    cas.mkdir(parents=True, exist_ok=True)
    if not cas.resolve().is_relative_to(base.resolve()):
        raise ValueError("站点资源目录超出 HTML 根目录。")
    registry = {}

    def put(mime, encoded):
        try:
            data = base64.b64decode(encoded, validate=True)
        except (ValueError, binascii.Error) as error:
            raise ValueError("内嵌资料的 Base64 编码有误；站点版尚未启用。") from error
        digest = hashlib.sha256(data).hexdigest()
        suffix = EXTENSIONS.get(mime.lower(), "bin")
        name = f"{digest}.{suffix}"
        if name not in registry:
            path = cas / name
            if path.is_symlink() or path.resolve().parent != cas.resolve():
                raise ValueError("站点资产路径不能指向其他位置。")
            if path.exists():
                if path.stat().st_size != len(data) or file_digest(path) != digest:
                    raise ValueError("已有站点资产与内容指纹冲突。" + name)
            else:
                write(path, data, mode_if_absent=0o644)
            registry[name] = len(data)
        return "/assets/cas/" + name

    def put_url(uri):
        data = DATA_URL.fullmatch(uri)
        if not data:
            raise ValueError("未识别的内嵌图版格式。")
        return put(data[1].decode("ascii"), data[2])

    chunks = []
    position = 0
    counts = {}
    # These source IDs occur in this order in the historic template. Locate separately
    # and sort to keep the generator independent of the order of later templates.
    spans = []
    for element in ("attachment-data", "review-figure-assets", "er-assets"):
        opening = f'<script type="application/json" id="{element}">'.encode()
        index = raw.find(opening)
        if index == -1:
            raise ValueError(f"无法定位站点版资源集 {element}")
        first = index + len(opening)
        end = raw.index(b"</script>", first)
        spans.append((first, end, element))
    for first, end, element in sorted(spans):
        chunks.append(raw[position:first])
        rows = json.loads(raw[first:end])
        counts[element] = len(rows)
        for name, row in rows.items():
            if element == "review-figure-assets":
                row["data"] = put_url(row["data"].encode("ascii"))
            elif element == "attachment-data":
                row["url"] = put(row["mime"], row.pop("base64"))
            elif name not in {"sample.csv", "evidence-schema.json"}:
                row["url"] = put(row["mime"], row.pop("data"))
        chunks.append(compact(rows))
        position = end
        del rows
    chunks.append(raw[position:])
    shell = ATTRIBUTE.sub(lambda m: m["attr"] + put_url(m["url"]).encode() + b'"', b"".join(chunks))
    shell = LOCAL_ARCHIVE_LINK.sub(
        lambda m: b'<span class="archive-availability">' + m["label"] + '（作者本机存档）</span>'.encode("utf-8"), shell
    )
    # Font-face rules are duplicated across the main document and srcdoc modules.
    # A srcdoc inherits the document's base URL; each font URL is shared by all frames.
    shell = FONT_URL.sub(lambda m: put_url(m[0]).encode(), shell)
    marker = b'<meta name="workbench-delivery" content="http-cas">'
    shell = shell.replace(b'<script type="application/json" id="platform-release-manifest">',
                          marker + b'<script type="application/json" id="platform-release-manifest">', 1)
    gzip_bytes = len(gzip.compress(shell, compresslevel=6, mtime=0))
    if gzip_bytes > SHELL_GZIP_BUDGET:
        raise ValueError(f"站点版首文档 gzip-6 大小 {gzip_bytes:,} 字节，超过 {SHELL_GZIP_BUDGET:,} 字节预算。")
    report = {
        "shell_gzip_bytes": gzip_bytes, "shell_gzip_budget_bytes": SHELL_GZIP_BUDGET,
        "schema": "workbench.web-assets/v1", "version": release["version"],
        "source_sha256": release["source_sha256"], "offline_bytes": len(raw),
        "shell_sha256": hashlib.sha256(shell).hexdigest(), "shell_bytes": len(shell),
        "catalog_counts": counts, "assets": registry,
    }
    write(destination.with_suffix(".assets.json"), compact(report), mode_if_absent=0o644)
    write(destination, shell, mode_if_absent=0o644)
    return report


def verify(path, base, file_digest, release):
    manifest = json.loads(path.with_suffix(".assets.json").read_bytes())
    if (manifest.get("schema") != "workbench.web-assets/v1" or
            manifest.get("version") != release["version"] or manifest.get("source_sha256") != release["source_sha256"]):
        raise ValueError("活动发布记录与站点版清单不一致。")
    if manifest["shell_sha256"] != file_digest(path) or manifest["shell_bytes"] != path.stat().st_size:
        raise ValueError("站点版 HTML 与网页资产清单不一致。")
    for name, length in manifest["assets"].items():
        match = ASSET_PATH.fullmatch("/assets/cas/" + name)
        if not match:
            raise ValueError("站点版清单出现无效资源路径。")
        item = base / "assets" / "cas" / name
        if item.is_symlink() or item.stat().st_size != length or file_digest(item) != match[1]:
            raise ValueError("按需资产读回校验失败。" + name)
    return {"shell_bytes": manifest["shell_bytes"], "shell_sha256": manifest["shell_sha256"],
            "shell_gzip_bytes": manifest["shell_gzip_bytes"], "verified_assets": len(manifest["assets"])}

