"""Offline release and registered extension regression tests."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import json
import os
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

TOOL = Path(__file__).resolve().parents[1] / "tools" / "platform_release.py"
SPEC = spec_from_file_location("platform_release", TOOL)
release_tool = module_from_spec(SPEC)
SPEC.loader.exec_module(release_tool)

LEGACY = (
    b'<!doctype html>\r\n<html lang="zh-CN"><head><meta charset="utf-8">'
    b'<style id="legacy-style">main{color:#333}</style>'
    b'<script id="startup">const example="</head>";</script></head>'
    b'<body><main>WorkBench</main>'
    b'<script type="application/json" id="legacy-data">{"score":2}</script>'
    b'<script id="legacy-last">window.oldLoaded=true;</script></body></html>\r\n'
)


class PlatformReleaseTests(unittest.TestCase):
    def setUp(self):
        parent = Path(os.environ.get("WORKBENCH_TEST_TEMP", Path.cwd())).resolve()
        scratch = tempfile.TemporaryDirectory(prefix="workbench-release-tests-", dir=parent)
        self.root = Path(scratch.name).resolve()
        self.assertEqual(self.root.parent, parent)
        self.addCleanup(scratch.cleanup)
        base = self.root / "legacy.html"
        base.write_bytes(LEGACY)
        self.assertEqual(release_tool.split_source(self.root, base), 4)
        self.src = self.root / "src"
        self.extensions = self.src / "extensions"
        self.extensions.mkdir()

    def registry(self, *entries):
        self.registry_path = self.src / "extensions.json"
        self.registry_path.write_text(json.dumps({
            "schema": "workbench.extensions/v1",
            "modules": list(entries),
        }), encoding="utf-8")

    def test_split_and_no_registry_are_byte_compatible(self):
        self.assertEqual(release_tool.compile_source(self.root), LEGACY)
        self.registry()
        hashes = {}
        self.assertEqual(release_tool.compile_source(self.root, hashes), LEGACY)
        self.assertEqual(hashes["src/extensions.json"],release_tool.sha256(self.registry_path.read_bytes()))

    def test_modules_compile_in_mixed_registry_order(self):
        (self.extensions/"layout.css").write_text(".sample{color:#333}", encoding="utf-8")
        (self.extensions/"first.js").write_text("window.firstModule=1;", encoding="utf-8")
        folder = self.extensions/"features"
        folder.mkdir()
        (folder/"last.js").write_text("window.lastModule=window.firstModule+1;", encoding="utf-8")
        self.registry("first.js","layout.css","features/last.js")
        hashes = {}
        result = release_tool.compile_source(self.root, hashes)
        parts = [b'window.oldLoaded', b'window.firstModule=1', b'.sample{color', b'window.lastModule']
        offsets = [result.index(part) for part in parts]
        self.assertEqual(offsets, sorted(offsets))
        self.assertIn(b'<style id="workbench-extension-002">', result)
        self.assertEqual(set(key for key in hashes if key.startswith("src/extensions/")),{
            "src/extensions/first.js","src/extensions/layout.css","src/extensions/features/last.js",
        })

    def test_invalid_registry_is_rejected(self):
        (self.extensions/"present.js").write_text("window.present=true;", encoding="utf-8")
        (self.extensions/"disallowed.txt").write_text("test", encoding="utf-8")
        for entries in (
            ("https://example.invalid/remote.js",),
            ("/absolute.js",),
            ("C:/Windows.js",),
            ("../platform-panel.js",),
            ("folder\\present.js",),
            ("missing.js",),
            ("present.js","present.js"),
            ("present.js","PRESENT.JS"),
            ("disallowed.txt",),
            (4,),
        ):
            with self.subTest(entries=entries):
                self.registry(*entries)
                with self.assertRaises(release_tool.ReleaseError):
                    release_tool.compile_source(self.root)

    def test_real_release_check_diff_and_rollback(self):
        first = release_tool.release(self.root, "1.0.0", "初版")
        path = release_tool.active_path(self.root)
        old = path.read_bytes()
        self.assertEqual(release_tool.check(self.root)["active"]["version"], "1.0.0")
        self.assertEqual(release_tool.sha256(old), first["artifact_sha256"])

        module = self.extensions / "next.js"
        module.write_text("window.nextFeature=true;", encoding="utf-8")
        self.registry("next.js")
        self.assertEqual(release_tool.diff(self.root, "1.0.0", None)["added"],
                         ["src/extensions.json","src/extensions/next.js"])
        second = release_tool.release(self.root, "1.1.0", "扩展")
        self.assertNotEqual(first["artifact_sha256"], second["artifact_sha256"])
        self.assertTrue(release_tool.check(self.root)["matches_current_sources"])

        module.write_text("window.nextFeature=false;", encoding="utf-8")
        self.assertEqual(release_tool.diff(self.root, "1.1.0", None)["modified"], ["src/extensions/next.js"])
        current = path.read_bytes()
        with patch.object(release_tool, "atomic_write", side_effect=OSError("activation failure")):
            with self.assertRaisesRegex(OSError, "activation failure"):
                release_tool.release(self.root, "1.2.0", "待启用")
        self.assertEqual(path.read_bytes(), current)
        self.assertEqual(release_tool.history(self.root)["active"], "1.1.0")

        release_tool.rollback(self.root, "1.0.0")
        self.assertEqual(path.read_bytes(), old)
        self.assertEqual(release_tool.check(self.root)["active"]["version"], "1.0.0")
        self.assertEqual(release_tool.diff(self.root, "1.0.0", "1.1.0")["added"],
                         ["src/extensions.json","src/extensions/next.js"])

    def test_release_lock_excludes_other_writers(self):
        with release_tool.exclusive(self.root):
            result = subprocess.run(
                [sys.executable, "-B", str(TOOL), "--root", str(self.root), "release", "locked"],
                capture_output=True, check=False,
            )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("另一项发布".encode(), result.stderr)
        self.assertFalse((self.root/"releases"/"locked").exists())

    def configure_mirror(self, path, initial=LEGACY):
        (self.root / ".platform-local.json").write_text(json.dumps({
            "schema": "workbench.local/v1",
            "mirrors": [{"path": str(path), "initial_sha256": release_tool.sha256(initial)}],
        }), encoding="utf-8")

    def test_mirror_initial_sync_rollback_and_idempotence(self):
        mirror = self.root / "fixed.html"
        mirror.write_bytes(LEGACY)
        mirror.chmod(0o640)
        self.configure_mirror(mirror)
        one = release_tool.release(self.root, "one", "")
        original = mirror.read_bytes()
        self.assertEqual(one["mirror_sync"]["targets"][0]["state"], "synced")
        self.assertEqual(original, release_tool.active_path(self.root).read_bytes())
        prev_stat = mirror.stat()
        with patch.object(release_tool, "atomic_write", side_effect=AssertionError("unexpected write")):
            self.assertEqual(release_tool.sync(self.root)["mirror_sync"]["targets"][0]["state"], "current")
        self.assertEqual(mirror.stat().st_mtime_ns, prev_stat.st_mtime_ns)
        if os.name != "nt":
            self.assertEqual(stat.S_IMODE(prev_stat.st_mode), 0o640)
        release_tool.release(self.root, "two", "")
        self.assertNotEqual(mirror.read_bytes(), original)
        self.assertTrue(release_tool.rollback(self.root, "one")["mirror_sync"]["ok"])
        self.assertEqual(mirror.read_bytes(), original)
        self.assertEqual(release_tool.check(self.root)["mirror_sync"]["targets"][0]["state"], "current")

    def test_conflict_does_not_undo_activation_and_sync_can_retry(self):
        mirror = self.root / "fixed.html"
        mirror.write_bytes(b"hand edited")
        self.configure_mirror(mirror)
        run = subprocess.run([sys.executable, "-B", str(TOOL), "--root", str(self.root), "release", "one"],
                             capture_output=True, check=False)
        self.assertEqual(run.returncode, 1)
        report = json.loads(run.stdout)
        self.assertEqual(report["active_version"], "one")
        self.assertEqual(report["mirror_sync"]["targets"][0]["state"], "conflict")
        self.assertEqual(mirror.read_bytes(), b"hand edited")
        mirror.write_bytes(LEGACY)
        self.assertEqual(release_tool.check(self.root)["mirror_sync"]["targets"][0]["state"], "pending")
        self.assertTrue(release_tool.sync(self.root)["mirror_sync"]["ok"])
        self.assertEqual(mirror.read_bytes(), release_tool.active_path(self.root).read_bytes())

    def test_missing_unconfigured_and_invalid_mirrors(self):
        self.assertNotIn("mirror_sync", release_tool.release(self.root, "one", ""))
        self.assertNotIn("mirror_sync", release_tool.check(self.root))
        self.assertEqual(release_tool.sync(self.root)["mirror_sync"]["targets"], [])
        missing = self.root / "absent.html"
        self.configure_mirror(missing)
        self.assertEqual(release_tool.sync(self.root)["mirror_sync"]["targets"][0]["state"], "missing")
        self.assertFalse(missing.exists())
        for value in ("relative.html", self.root / "notes.txt", self.root / "releases" / "one" / "index.html", release_tool.active_path(self.root)):
            with self.subTest(value=value):
                self.configure_mirror(value)
                self.assertFalse(release_tool.sync(self.root)["mirror_sync"]["ok"])

    def test_corrupt_archive_cannot_authorize_mirror_replacement(self):
        one = release_tool.release(self.root, "one", "")
        mirror = self.root / "fixed.html"
        mirror.write_bytes(release_tool.active_path(self.root).read_bytes())
        release_tool.release(self.root, "two", "")
        self.configure_mirror(mirror)
        old_archive = self.root / "releases" / "one" / "index.html"
        old_archive.write_bytes(b"damaged")
        self.assertEqual(release_tool.sync(self.root)["mirror_sync"]["targets"][0]["state"], "error")
        self.assertEqual(release_tool.file_sha256(mirror), one["artifact_sha256"])
        (self.root / "releases" / "two" / "index.html").write_bytes(b"damaged active archive")
        with self.assertRaises(release_tool.ReleaseError):
            release_tool.sync(self.root)
        self.assertEqual(release_tool.file_sha256(mirror), one["artifact_sha256"])

    def test_change_during_staging_is_not_overwritten(self):
        mirror = self.root / "fixed.html"
        mirror.write_bytes(LEGACY)
        self.configure_mirror(mirror)
        release_tool.release(self.root, "one", "")
        mirror.write_bytes(LEGACY)
        before = release_tool.atomic_write
        def externally_edited(path, raw, **kwargs):
            path.write_bytes(b"new changes")
            return before(path, raw, **kwargs)
        with patch.object(release_tool, "atomic_write", side_effect=externally_edited):
            self.assertFalse(release_tool.sync(self.root)["mirror_sync"]["ok"])
        self.assertEqual(mirror.read_bytes(), b"new changes")

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux mode bits")
    def test_linux_active_mode_defaults_and_survives_release_and_rollback(self):
        mode_of = lambda path: stat.S_IMODE(path.stat().st_mode)
        previous_umask = os.umask(0o077)
        try:
            release_tool.release(self.root, "mode-1", "initial")
            active = release_tool.active_path(self.root)
            archive = self.root / "releases" / "mode-1"
            self.assertEqual(mode_of(active), 0o644)
            for asset in ("index.html", "manifest.json", "source-files.json"):
                self.assertEqual(mode_of(archive / asset), 0o600)
            private = self.root / "private" / "fixture.txt"
            release_tool.atomic_write(private, b"local archive")
            self.assertEqual(mode_of(private), 0o600)

            active.chmod(0o640)
            release_tool.release(self.root, "mode-2", "uses existing mode")
            self.assertEqual(mode_of(active), 0o640)

            active.chmod(0o660)
            release_tool.rollback(self.root, "mode-1")
            self.assertEqual(mode_of(active), 0o660)
            self.assertEqual(release_tool.check(self.root)["active"]["version"], "mode-1")
        finally:
            os.umask(previous_umask)


if __name__ == "__main__":
    unittest.main()
