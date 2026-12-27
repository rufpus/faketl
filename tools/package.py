"""Build or verify FakeTL from a pinned Git commit or the local worktree (no revision)."""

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
COMMON = [
    "main.js", "settings.js", "core/profile-source.js", "core/migration.js",
    "core/state.js", "core/errors.js", "platform/ui-api.js",
    "popup.html", "popup.css", "popup.js", "i18n.js",
    "icons/gb.svg", "icons/ru.svg", *ICONS.values(),
]
TARGETS = {
    "chromium": ("zip", ["LICENSE", "manifest.json", "background.js", "permit.js",
                         "platform/chromium/adapter.js", "platform/chromium/page.js",
                         "platform/chromium/network.js", "platform/chromium/records.js"]),
    # Keep the submitted Firefox 2.0.0 XPI byte-identical. Add LICENSE in 2.0.1.
    "firefox": ("xpi", ["platform/firefox/" + name for name in
                        ("manifest.json", "background.html", "background.js", "adapter.js", "network.js", "page.js")]),
}


def sources(target):
    return sorted(COMMON + TARGETS[target][1])


def git(*args):
    return subprocess.check_output(["git", "--no-replace-objects", *args], cwd=ROOT)


def git_snapshot(ref, paths):
    commit = git("rev-parse", "--verify", "--end-of-options", f"{ref}^{{commit}}").decode().strip()
    files = {}
    for entry in git("ls-tree", "-z", commit, "--", *paths).split(b"\0"):
        if not entry:
            continue
        info, path = entry.decode().split("\t", 1)
        mode, kind, oid = info.split()
        if kind != "blob" or mode not in ("100644", "100755"):
            raise ValueError(f"Not a regular file: {path}")
        files[path] = git("cat-file", "blob", oid)
    if sorted(files) != paths or not all(files.values()):
        raise ValueError(f"Missing or empty files: {[p for p in paths if not files.get(p)]}")
    return commit, files


def snapshot(ref, paths):
    if ref:
        source, files = git_snapshot(ref, paths)
    else:
        source, files = "worktree", {}
        for name in paths:
            path = ROOT / name
            if not path.is_file() or path.resolve() != path.absolute():
                raise ValueError(f"Expected regular source file: {name}")
            files[name] = path.read_bytes()
            if not files[name]:
                raise ValueError(f"Empty file: {name}")
    # Match Git's LF checkout across systems, keeping binary icons untouched.
    for name in files:
        if not name.endswith(".png"):
            files[name] = files[name].replace(b"\r\n", b"\n")
    return source, files


def contents(files, target):
    return {("manifest.json" if name == "platform/firefox/manifest.json" else name): files[name]
            for name in sources(target)}


def validate(files, target):
    manifest = json.loads(files["manifest.json"])
    version = manifest["version"]
    if (not re.fullmatch(r"(?:0|[1-9][0-9]{0,4})(?:\.(?:0|[1-9][0-9]{0,4})){0,3}", version)
            or not 0 < max(map(int, version.split("."))) <= 65535):
        raise ValueError("Invalid extension version")
    common = {"manifest_version", "name", "version", "description", "permissions", "icons", "background"}
    if (manifest["name"] != "FakeTL" or manifest["icons"] != ICONS
            or files["main.js"].count(b"/*FAKETL_CONFIG*/ undefined") != 1
            or files["main.js"].count(b"/*FAKETL_ACTIVATE*/ null") != 1):
        raise ValueError("Unexpected extension or injection entry point")
    if target == "firefox":
        if not (
            set(manifest) == common | {"browser_specific_settings", "browser_action"}
            and manifest["manifest_version"] == 2
            and manifest["browser_specific_settings"] == {"gecko": {
                "id": "faketl@rufpus.github.io", "strict_min_version": "153.0",
                "data_collection_permissions": {"required": ["none"]}}}
            and manifest["background"] == {"persistent": True, "page": "platform/firefox/background.html"}
            and manifest["browser_action"]["default_popup"] == "popup.html"
            and sorted(manifest["permissions"]) ==
            ["http://*/*", "https://*/*", "storage", "webRequest", "webRequestBlocking"]
            and b'<script type="module" src="background.js"></script>' in files["platform/firefox/background.html"]
        ):
            raise ValueError("Unexpected Firefox manifest or background page")
        return version
    script, = manifest["content_scripts"]
    if not (
        set(manifest) == common | {"minimum_chrome_version", "host_permissions", "action", "content_scripts"}
        and manifest["manifest_version"] == 3
        and int(manifest["minimum_chrome_version"]) >= 145
        and manifest["background"] == {"service_worker": "background.js", "type": "module"}
        and manifest["action"]["default_popup"] == "popup.html"
        and manifest["action"]["default_icon"] == manifest["icons"] == ICONS
        and sorted(manifest["permissions"]) == ["declarativeNetRequestWithHostAccess", "scripting", "storage", "userScripts"]
        and sorted(manifest["host_permissions"]) == sorted(script["matches"]) == ["http://*/*", "https://*/*"]
        and script["js"] == ["main.js"] and script["world"] == "MAIN"
        and script["run_at"] == "document_start" and script["all_frames"] is True
        and script["match_origin_as_fallback"] is True and script["match_about_blank"] is True
    ):
        raise ValueError("Unexpected FakeTL manifest or injection entry point")
    return version


def archive(files):
    output = io.BytesIO()
    with ZipFile(output, "w") as bundle:
        for path in sorted(files):
            # Stored entries avoid zlib variation. ZipInfo defaults to 1980-01-01.
            info = ZipInfo(path)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            bundle.writestr(info, files[path])
    return output.getvalue()


def verify(data, files):
    with ZipFile(io.BytesIO(data)) as bundle:
        if bundle.namelist() != sorted(files):
            raise ValueError("Unexpected, missing, reordered or duplicate ZIP entries")
        for path in sorted(files):
            if bundle.read(path) != files[path]:
                raise ValueError(f"ZIP entry differs from source: {path}")
    if data != archive(files):
        raise ValueError("Non-reproducible ZIP metadata or trailing data")


def candidate(source, files, target, out, check_only):
    version = validate(files, target)
    path = out / f"FakeTL-{version}-{target}.{TARGETS[target][0]}"
    if not check_only:
        out.mkdir(parents=True, exist_ok=True)
        path.write_bytes(archive(files))
    data = path.read_bytes()
    verify(data, files)
    digest = hashlib.sha256(data).hexdigest()
    for suffix, line in [(".sha256", f"{digest}  {path.name}"), (".commit", source)]:
        sidecar = path.with_name(path.name + suffix)
        expected = (line + "\n").encode("ascii")
        if not check_only:
            sidecar.write_bytes(expected)
        if sidecar.read_bytes() != expected:
            raise ValueError(f"Metadata mismatch: {sidecar}")
    print(f"Verified {len(files)} files from {source}\nSHA256 {digest}\n{path}")
    return {"target": target, "version": version, "artifact": path.name, "sha256": digest,
            "source": source, "files": sorted(files)}


def build(ref, out, check_only=False, target="all"):
    targets = list(TARGETS) if target == "all" else [target]
    source, raw = snapshot(ref, sorted({name for t in targets for name in sources(t)}))
    packages = {t: contents(raw, t) for t in targets}
    if len({validate(files, t) for t, files in packages.items()}) != 1:
        raise ValueError("Target versions must match")
    return [candidate(source, files, t, out, check_only) for t, files in packages.items()]


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--target", choices=[*TARGETS, "all"], default="chromium")
    cli.add_argument("commit", nargs="?", help="Full commit ID or revision such as HEAD")
    cli.add_argument("--out", type=Path, default=ROOT / "dist")
    cli.add_argument("--verify", action="store_true", help="Check existing files without writing")
    args = cli.parse_args()
    try:
        build(args.commit, args.out, args.verify, args.target)
    except (BadZipFile, OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError) as err:
        cli.error(str(err))
