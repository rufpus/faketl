import io
import json
from pathlib import Path
import os
import posixpath
import re
import tempfile
import unittest
from unittest.mock import patch
from zipfile import BadZipFile, ZipFile

from tools import package


class PackageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        paths = {p for t in package.TARGETS for p in package.sources(t)}
        cls.raw = package.snapshot(None, sorted(paths))[1]

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.out = Path(temp.name)

    def test_rebuild_and_verify_both(self):
        first = package.build(None, self.out)
        self.assertEqual([r["artifact"] for r in first],
                         ["FakeTL-2.0.0-chromium.zip", "FakeTL-2.0.0-firefox.xpi"])
        self.assertEqual(first, package.build(None, self.out, True))
        for r in first:
            other, = package.build(None, self.out / "again", target=r["target"])
            self.assertEqual(r, other)
            path = self.out / r["artifact"]
            self.assertEqual(path.read_bytes(), (self.out / "again" / path.name).read_bytes())
            for suffix in (".commit", ".sha256", ""):
                target = Path(str(path) + suffix)
                original = target.read_bytes()
                target.write_bytes(b"corrupt")
                with self.assertRaises((ValueError, BadZipFile)):
                    package.build(None, self.out, True, r["target"])
                self.assertEqual(target.read_bytes(), b"corrupt")
                target.write_bytes(original)

    def test_chromium_zip_contains_root_license(self):
        package.build(None, self.out, target="chromium")
        source = Path(__file__).resolve().parents[1] / "LICENSE"
        expected = source.read_bytes().replace(b"\r\n", b"\n")
        with ZipFile(self.out / "FakeTL-2.0.0-chromium.zip") as bundle:
            self.assertEqual(bundle.namelist().count("LICENSE"), 1)
            self.assertEqual(bundle.read("LICENSE"), expected)

    def test_pinned_snapshot_reads_blobs_without_checkout(self):
        # A real Git tree suffices for the blob test. No commit or identity needed.
        repo = self.out / "repo"
        repo.mkdir()
        for name, data in self.raw.items():
            (repo / name).parent.mkdir(parents=True, exist_ok=True)
            (repo / name).write_bytes(data)
        (repo / ".env").write_bytes(b"secret")
        with patch.dict(os.environ, GIT_CONFIG_COUNT="1", GIT_CONFIG_KEY_0="safe.directory",
                        GIT_CONFIG_VALUE_0=repo.as_posix()), patch.object(package, "ROOT", repo):
            git = package.git
            git("init", "-q")
            git("config", "core.autocrlf", "false")
            git("add", "-f", ".")
            tree = git("write-tree").strip()
            (repo / "popup.js").write_bytes(b"draft")
            git("add", "popup.js")

            def resolve(op, *args):
                if op == "rev-parse":
                    self.assertEqual(args[-1], "HEAD^{commit}")
                    return tree
                return git(op, *args)

            with patch.object(package, "git", resolve):
                rows = package.build("HEAD", self.out)
        for row in rows:
            self.assertEqual(row["source"], tree.decode())
            with ZipFile(self.out / row["artifact"]) as bundle:
                self.assertNotIn(".env", bundle.namelist())
                self.assertEqual(bundle.read("popup.js"), self.raw["popup.js"])

    def test_exact_inventory_and_module_graph(self):
        for target, count in [("chromium", 25), ("firefox", 23)]:
            files = package.contents(self.raw, target)
            ff = target == "firefox"
            self.assertEqual(len(files), count)
            self.assertEqual(files["manifest.json"], self.raw[("platform/firefox/" if ff else "") + "manifest.json"])
            self.assertEqual({p for p in files if not p.endswith(".js")}, {
                "manifest.json", "popup.html", "popup.css", "icons/gb.svg", "icons/ru.svg",
                *package.ICONS.values(), "platform/firefox/background.html" if ff else "LICENSE"})
            pending = ["platform/firefox/background.js" if ff else "background.js", "popup.js"]
            visited = set()
            while pending:
                path = pending.pop()
                if path in visited:
                    continue
                visited.add(path)
                self.assertIn(path, files)
                for spec in re.findall(r"""^import\s+[^;]*?from\s+['"]([^'"]+)['"]""", files[path].decode(), re.M):
                    self.assertTrue(spec.startswith("."))
                    pending.append(posixpath.normpath(posixpath.join(posixpath.dirname(path), spec)))
            self.assertEqual(visited | ({"main.js"} if ff else {"main.js", "permit.js"}),
                             {p for p in files if p.endswith(".js")})
            self.assertFalse(any(p.startswith(("platform/chromium/" if ff else "platform/firefox/",
                                               "tests/", "dist/")) for p in files))

    def test_reject_modified_missing_injected_reordered_or_trailing_data(self):
        for target in package.TARGETS:
            files = package.contents(self.raw, target)
            data = package.archive(files)
            incomplete = dict(files)
            del incomplete["settings.js"]
            reverse = io.BytesIO()
            with ZipFile(reverse, "w") as bundle:
                for name in sorted(files, reverse=True):
                    bundle.writestr(name, files[name])
            samples = [package.archive(incomplete), reverse.getvalue(), data + b"trailing",
                       package.archive({**files, "settings.js": b"corrupt"})]
            for path in ("../.git/config", "dist/ui-screenshots/foo.png", "tests/firefox/background.js"):
                samples.append(package.archive({**files, path: b"unexpected"}))
            for sample in samples:
                with self.assertRaises(ValueError):
                    package.verify(sample, files)

    def test_manifest_validation(self):
        for target in package.TARGETS:
            files = package.contents(self.raw, target)
            manifest = json.loads(files["manifest.json"])
            bad = [{"version": "../oops"}, {"version": "65536.0"}, {"permissions": ["tabs"]},
                   {"manifest_version": 4}, {"background": {"service_worker": "other.js"}}]
            if target == "chromium":
                bad.append({"minimum_chrome_version": "144"})
            else:
                for key in ("id", "strict_min_version", "data_collection_permissions"):
                    gecko = dict(manifest["browser_specific_settings"]["gecko"])
                    del gecko[key]
                    bad.append({"browser_specific_settings": {"gecko": gecko}})
            for invalid in bad:
                with self.subTest(target=target, invalid=invalid), self.assertRaises(ValueError):
                    package.validate({**files, "manifest.json": json.dumps({**manifest, **invalid})}, target)

    def test_version_match_and_new_names(self):
        raw = {k: v.replace(b'"2.0.0"', b'"2.1.0"') if k.endswith("manifest.json") else v
               for k, v in self.raw.items()}
        with patch.object(package, "snapshot", return_value=("worktree", raw)):
            for r in package.build(None, self.out):
                self.assertIn("2.1.0-", r["artifact"])
            raw["manifest.json"] = self.raw["manifest.json"]
            with self.assertRaises(ValueError):
                package.build(None, self.out)


if __name__ == "__main__":
    unittest.main()
