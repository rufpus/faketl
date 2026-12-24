"""Build or verify a local FakeTL candidate from Git blobs, never the checkout."""

import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
from zipfile import BadZipFile, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
ICONS = {size: f"icons/icon{size}.png" for size in ("16", "32", "48", "128")}
FILES = sorted([
    "manifest.json", "background.js", "main.js", "settings.js", "permit.js",
    "popup.html", "popup.css", "popup.js", "i18n.js",
    "icons/gb.svg", "icons/ru.svg", *ICONS.values(),
])


def git(*args):
    return subprocess.check_output(["git", "--no-replace-objects", *args], cwd=ROOT)


def snapshot(ref):
    commit = git("rev-parse", "--verify", "--end-of-options", f"{ref}^{{commit}}").decode().strip()
    files = {}
    for entry in git("ls-tree", "-z", commit, "--", *FILES).split(b"\0"):
        if not entry:
            continue
        info, path = entry.decode().split("\t", 1)
        mode, kind, oid = info.split()
        if kind != "blob" or mode not in ("100644", "100755"):
            raise ValueError(f"Not a regular file: {path}")
        files[path] = git("cat-file", "blob", oid)
    if sorted(files) != FILES or not all(files.values()):
        raise ValueError(f"Missing or empty files: {[p for p in FILES if not files.get(p)]}")
    return commit, files


def validate(files):
    manifest = json.loads(files["manifest.json"])
    version = manifest["version"]
    if (not re.fullmatch(r"(?:0|[1-9][0-9]{0,4})(?:\.(?:0|[1-9][0-9]{0,4})){0,3}", version)
            or not 0 < max(map(int, version.split("."))) <= 65535):
        raise ValueError("Invalid extension version")
    script, = manifest["content_scripts"]
    if not (
        manifest["name"] == "FakeTL" and manifest["manifest_version"] == 3
        and int(manifest["minimum_chrome_version"]) >= 145
        and manifest["background"] == {"service_worker": "background.js", "type": "module"}
        and manifest["action"]["default_popup"] == "popup.html"
        and manifest["action"]["default_icon"] == manifest["icons"] == ICONS
        and sorted(manifest["permissions"]) == ["declarativeNetRequestWithHostAccess", "scripting", "storage", "userScripts"]
        and sorted(manifest["host_permissions"]) == sorted(script["matches"]) == ["http://*/*", "https://*/*"]
        and script["js"] == ["main.js"] and script["world"] == "MAIN"
        and script["run_at"] == "document_start" and script["all_frames"] is True
        and script["match_origin_as_fallback"] is True and script["match_about_blank"] is True
        and files["main.js"].count(b"/*FAKETL_CONFIG*/ undefined") == 1
    ):
        raise ValueError("Unexpected FakeTL manifest or injection entry point")
    return version


def archive(files):
    output = io.BytesIO()
    with ZipFile(output, "w") as bundle:
        for path in FILES:
            # Stored entries avoid zlib variation. ZipInfo defaults to 1980-01-01.
            info = ZipInfo(path)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            bundle.writestr(info, files[path])
    return output.getvalue()


def verify(data, files):
    with ZipFile(io.BytesIO(data)) as bundle:
        if bundle.namelist() != FILES:
            raise ValueError("Unexpected, missing, reordered or duplicate ZIP entries")
        for path in FILES:
            if bundle.read(path) != files[path]:
                raise ValueError(f"ZIP entry differs from Git: {path}")
    if data != archive(files):
        raise ValueError("Non-reproducible ZIP metadata or trailing data")


def candidate(ref, out, check_only):
    commit, files = snapshot(ref)
    version = validate(files)
    path = out / f"FakeTL-{version}-{commit}.zip"
    if not check_only:
        out.mkdir(parents=True, exist_ok=True)
        path.write_bytes(archive(files))
    data = path.read_bytes()
    verify(data, files)
    digest = hashlib.sha256(data).hexdigest()
    for suffix, line in [(".sha256", f"{digest}  {path.name}"), (".commit", commit)]:
        sidecar = path.with_name(path.name + suffix)
        expected = (line + "\n").encode("ascii")
        if not check_only:
            sidecar.write_bytes(expected)
        if sidecar.read_bytes() != expected:
            raise ValueError(f"Metadata mismatch: {sidecar}")
    print(f"Verified {len(FILES)} files from {commit}\nSHA256 {digest}\n{path}")
    return path


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("commit", help="Full commit ID or revision such as HEAD")
    cli.add_argument("--out", type=Path, default=ROOT / "dist")
    cli.add_argument("--verify", action="store_true", help="Check existing files without writing")
    args = cli.parse_args()
    try:
        candidate(args.commit, args.out, args.verify)
    except (BadZipFile, OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError) as err:
        cli.error(str(err))
