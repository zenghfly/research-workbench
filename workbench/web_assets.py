"""Read-only, same-origin asset paths shared by build and HTTP delivery."""
from hashlib import sha256
from pathlib import Path
import re

MEDIA_TYPES = {
    "png": "image/png", "jpeg": "image/jpeg", "webp": "image/webp",
    "gif": "image/gif", "bmp": "image/bmp", "mp4": "video/mp4",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "woff2": "font/woff2", "pdf": "application/pdf", "bin": "application/octet-stream",
}
ASSET_PATH = re.compile(r"/assets/cas/([a-f0-9]{64})\.(" + "|".join(MEDIA_TYPES) + r")\Z")


def web_key(release):
    return sha256((release["version"] + ":" + release["source_sha256"]).encode("utf-8")).hexdigest()


def web_shell(html: Path, release):
    return html.parent / "web" / (web_key(release) + ".html")

