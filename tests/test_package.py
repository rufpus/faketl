import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from zipfile import BadZipFile, ZipFile

from tools import package


class PackageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.files = {path: (package.ROOT / path).read_bytes() for path in package.FILES}

    def test_rebuild_pinned_commit_ignores_checkout_and_checks_sidecars(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(package, "ROOT", Path(directory)):
            root = package.ROOT
            out = root / "build"
            # The Windows sandbox can assign its own owner to a fresh temp dir.
            env = patch.dict(os.environ, GIT_CONFIG_COUNT="1", GIT_CONFIG_KEY_0="safe.directory",
                             GIT_CONFIG_VALUE_0=root.resolve().as_posix())
            env.start()
            self.addCleanup(env.stop)

            def git(*args):
                subprocess.run(["git", *args], cwd=root, check=True)

            git("init", "-q")
            git("config", "core.autocrlf", "false")
            for name, content in self.files.items():
                (root / name).parent.mkdir(exist_ok=True)
                (root / name).write_bytes(content)
            (root / ".env").write_bytes(b"secret")
            git("add", "-f", ".")
            git("-c", "user.email=test@example.org", "-c", "user.name=Test",
                "commit", "--no-gpg-sign", "-qm", "fixture")
            first = package.candidate("HEAD", out, False)
            commit = Path(str(first) + ".commit").read_text().strip()
            (root / "popup.js").write_bytes(b"draft")
            git("add", "popup.js")
            second = package.candidate(commit, root / "other", False)
            self.assertEqual(first.read_bytes(), second.read_bytes())
            with ZipFile(first) as bundle:
                self.assertNotIn(".env", bundle.namelist())
                self.assertEqual(bundle.read("popup.js"), self.files["popup.js"])
            package.candidate(commit, out, True)
            for suffix in (".commit", ".sha256", ""):
                target = Path(str(first) + suffix)
                original = target.read_bytes()
                target.write_bytes(b"corrupt")
                with self.assertRaises((ValueError, BadZipFile)):
                    package.candidate(commit, out, True)
                target.write_bytes(original)

    def test_extra_missing_modified_and_appended_data(self):
        data = package.archive(self.files)
        extra = io.BytesIO(data)
        with ZipFile(extra, "a") as bundle:
            bundle.writestr("../.git/config", "unexpected")
        missing = io.BytesIO()
        with ZipFile(missing, "w") as bundle:
            bundle.writestr("manifest.json", self.files["manifest.json"])
        modified = package.archive({**self.files, "settings.js": b"corrupt"})
        for sample in (extra.getvalue(), missing.getvalue(),
                       modified, data + b"trailing"):
            with self.assertRaises(ValueError):
                package.verify(sample, self.files)

    def test_manifest_validation(self):
        manifest = json.loads(self.files["manifest.json"])
        for invalid in [{"version": "../oops"}, {"version": "65536.0"},
                        {"minimum_chrome_version": "144"}, {"manifest_version": 2},
                        {"background": {"service_worker": "other.js"}}]:
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                package.validate({**self.files, "manifest.json": json.dumps({**manifest, **invalid})})


if __name__ == "__main__":
    unittest.main()
