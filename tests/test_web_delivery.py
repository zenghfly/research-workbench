"""Check browser delivery parity, version switching, integrity and server access rules."""
from base64 import b64encode
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import platform_release as release
from server_app import Config, WorkbenchApp
from web_assets import web_shell

PDF = b"%PDF-1.4\nfixture\n"
PNG = b"\x89PNG\r\n\x1a\n" + b"a" * 430


def block(identifier, records):
    return f'<script type="application/json" id="{identifier}">'.encode() + json.dumps(records).encode() + b'</script>'


def fixture(include_assets):
    body = b'old edition'
    if include_assets:
        pdf, png = b64encode(PDF).decode(), b64encode(PNG).decode()
        body = b'<!-- workbench.http-assets/v1 -->' + b"".join([
            block("attachment-data", {"pdf": {"mime": "application/pdf", "base64": pdf}}),
            block("review-figure-assets", {"panel": {"data": "data:image/png;base64," + png, "source": "paper"}}),
            block("er-assets", {"second.pdf": {"mime": "application/pdf", "data": pdf}}),
            f'<img src="data:image/png;base64,{png}">'.encode(),
        ])
    return b'<!doctype html><html><head><meta charset="utf-8"><title>Research</title></head><body>' + body + b'</body></html>'


class WebDeliveryTests(unittest.TestCase):
    def setUp(self):
        self.dir = TemporaryDirectory(prefix="workbench-web-test-", dir=Path.cwd())
        self.addCleanup(self.dir.cleanup)
        self.root = Path(self.dir.name).resolve()
        self.active = release.active_path(self.root)
        self.active.parent.mkdir()
        self.config = Config(frozenset({"wb.test"}), "a" * 64, self.active, self.root, "localhost", 8080)
        self.app = WorkbenchApp(self.config, None)
        source = self.root / "fixture.html"
        source.write_bytes(fixture(True))
        release.split_source(self.root, source)
        self.version = release.release(self.root, "v2", "test")["release"]
        self.shell = web_shell(self.active, self.version)
        self.png = "/assets/cas/" + sha256(PNG).hexdigest() + ".png"

    def call(self, path, *, token=True, method="GET", **request_headers):
        data = {}
        env = {"REQUEST_METHOD": method, "PATH_INFO": path, "HTTP_HOST": "wb.test",
               "HTTP_X_FORWARDED_PROTO": "https", "HTTP_X_WORKBENCH_ACTOR": "reader"}
        env.update(request_headers)
        if token:
            env["HTTP_X_WORKBENCH_GATEWAY_TOKEN"] = self.config.token
        def start(status, headers):
            self.assertEqual(len(headers), len(dict(headers)))
            data.update(status=int(status.split()[0]), headers=dict(headers))
        it = self.app(env, start)
        try:
            data["body"] = b"".join(it)
        finally:
            if hasattr(it, "close"):
                it.close()
        return data

    def test_default_http_shell_and_lazy_resource_bytes(self):
        self.assertTrue(b64encode(PDF) in self.active.read_bytes())
        page = self.call("/")
        self.assertEqual(page["status"], 200)
        self.assertEqual(page["body"], self.shell.read_bytes())
        self.assertNotIn(b64encode(PDF), page["body"])
        self.assertNotIn(b64encode(PNG), page["body"])
        self.assertEqual(page["body"].count(self.png.encode()), 2)
        self.assertEqual(self.call(self.png)["body"], PNG)
        self.assertEqual(self.call(self.png, method="HEAD")["body"], b"")
        self.assertIn("immutable", self.call(self.png)["headers"]["Cache-Control"])
        self.assertEqual(self.call(self.png, token=False)["status"], 403)
        self.assertEqual(self.call("/assets/cas/missing.png")["status"], 404)
        self.assertEqual(self.call(self.png, method="POST")["status"], 405)
        pdf = "/assets/cas/" + sha256(PDF).hexdigest() + ".pdf"
        self.assertEqual(self.call(pdf)["body"], PDF)
        self.assertEqual(self.call(pdf)["headers"]["Content-Type"], "application/pdf")
        self.assertEqual(release.check(self.root)["web"]["verified_assets"], 2)

    def test_portable_workbook_and_local_archive_label(self):
        # The download must preserve the original file and its name on both delivery paths.
        workbook = b"PK" + bytes(range(256)) * 2
        mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        page_links = (
            b'<a href="https://example.org/paper">Paper</a>'
            b'<a data-de-pdf href="file:///E:/archive/local.pdf">Archived PDF</a>'
            + f'<a download="report.xlsx" href="data:{mime};base64,'.encode()
            + b64encode(workbook) + b'">Report</a>'
        )
        template = self.root / "src/legacy/index.template.html"
        template.write_bytes(template.read_bytes().replace(b"</body>", page_links + b"</body>"))
        release.release(self.root, "archive-fix", "fixture")
        shell = self.call("/")["body"]
        self.assertNotIn(b'href="file:', shell)
        self.assertIn(b'href="file:///E:/archive/local.pdf"', self.active.read_bytes())
        self.assertIn(b'href="https://example.org/paper"', shell)
        self.assertIn(b'Archived PDF', shell)
        asset = "/assets/cas/" + sha256(workbook).hexdigest() + ".xlsx"
        self.assertIn(f'download="report.xlsx" href="{asset}"'.encode(), shell)
        reply = self.call(asset)
        self.assertEqual(reply["body"], workbook)
        self.assertEqual(reply["headers"]["Content-Type"], mime)

    def test_media_revalidation_after_authentication(self):
        tag = self.call(self.png)["headers"]["ETag"]
        self.assertEqual(tag, '"' + sha256(PNG).hexdigest() + '"')
        for validator in [tag, "*", '"other", W/' + tag]:
            hit = self.call(self.png, HTTP_IF_NONE_MATCH=validator, HTTP_RANGE="bytes=1-2")
            self.assertEqual((hit["status"], hit["body"]), (304, b""))
            self.assertEqual(hit["headers"]["ETag"], tag)
            self.assertNotIn("Content-Length", hit["headers"])
        self.assertEqual(self.call(self.png, token=False, HTTP_IF_NONE_MATCH=tag)["status"], 403)
        self.assertEqual(self.call(self.png, HTTP_IF_NONE_MATCH='"unknown"')["body"], PNG)
        self.assertEqual(self.call(self.png, HTTP_IF_RANGE='W/' + tag, HTTP_RANGE="bytes=1-2")["body"], PNG)

    def test_single_ranges_for_lazy_media(self):
        tag = self.call(self.png)["headers"]["ETag"]
        size = len(PNG)
        for value, begin, end in [("0-6", 0, 7), ("-4", size-4, size), ("10-", 10, size), ("2-9999", 2, size)]:
            part = self.call(self.png, HTTP_RANGE="bytes=" + value, HTTP_IF_RANGE=tag)
            self.assertEqual(part["status"], 206)
            self.assertEqual(part["headers"]["Content-Length"], str(end-begin))
            self.assertEqual(part["headers"]["Content-Range"], f"bytes {begin}-{end-1}/{size}")
            self.assertEqual(part["body"], PNG[begin:end])
        metadata = self.call(self.png, method="HEAD", HTTP_RANGE="bytes=2-4")
        self.assertEqual(metadata["status"], 200)
        self.assertEqual(metadata["headers"]["Accept-Ranges"], "bytes")
        self.assertEqual(metadata["headers"]["Content-Length"], str(size))
        for value in [str(size) + "-", "-0"]:
            reply = self.call(self.png, HTTP_RANGE="bytes=" + value)
            self.assertEqual(reply["status"], 416)
            self.assertEqual(reply["headers"]["Content-Range"], f"bytes */{size}")
        for malformed in ["bytes=3-2", "bytes=-", "bytes=1-2,4-5", "other=1-3"]:
            self.assertEqual(self.call(self.png, HTTP_RANGE=malformed)["body"], PNG)

    def test_rollback_selects_matching_shell_and_detects_corruption(self):
        module = self.root / "src/platform-panel.js"
        module.write_text("window.nextEdition=true;", encoding="utf-8")
        second = release.release(self.root, "next", "second")["release"]
        self.assertEqual(self.call("/")["body"], web_shell(self.active, second).read_bytes())
        release.rollback(self.root, "v2")
        self.assertEqual(self.call("/")["body"], self.shell.read_bytes())
        (self.active.parent / self.png[1:]).write_bytes(b"invalid")
        with self.assertRaises((OSError, ValueError)):
            release.check(self.root)

    def test_oversize_web_shell_does_not_activate(self):
        original = self.call("/")["body"]
        with patch.object(release.web_build, "SHELL_GZIP_BUDGET", 1):
            with self.assertRaisesRegex(ValueError, "gzip-6"):
                release.release(self.root, "over-budget", "")
        self.assertEqual(self.call("/")["body"], original)
        self.assertEqual(release.history(self.root)["active"], "v2")

    def test_earlier_standalone_html_has_safe_fallback(self):
        self.active.write_bytes(fixture(False))
        self.assertEqual(self.call("/")["body"], fixture(False))


if __name__ == "__main__":
    unittest.main()

