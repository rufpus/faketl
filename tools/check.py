"""Run mandatory checks from the repository root. No release uploads."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import unittest
import traceback
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from tools import package, firefox_ci
DIST = ROOT / "dist"
DIAG = DIST / "diagnostics"
BUILDS = {
    "win145": ("win64", "145.0.7632.117", "8a5dbab0f694f89285a48f8d93baa6445d11681b8d41aaa4cac1b6d7743198a0"),
    "win159": ("win64", "159.0.8154.112", "15213afbf51b58d415731ad42d53fac7e2151b534c4325c2b14c5899e9ca9f31"),
    "linux159": ("linux64", "159.0.8154.112", "6b10f4a9d82f26bff4c2ad4884f3ff955245de7cd8c9ec0745eee485fdd2f4eb"),
}


def chrome(build):
    platform, version, expected = BUILDS[build]
    if (platform == "win64") != (sys.platform == "win32"):
        raise RuntimeError("Wrong OS for " + build)
    folder = DIST / build
    folder.mkdir(exist_ok=True)
    archive = folder / "chrome.zip"
    url = f"https://storage.googleapis.com/chrome-for-testing-public/{version}/{platform}/chrome-{platform}.zip"
    if not archive.exists():
        subprocess.run(["curl.exe" if os.name == "nt" else "curl", "-fsSL", "--retry", "3",
                        "--max-time", "300", "-o", str(archive), url], check=True)
    with archive.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    print("Browser archive", build, digest, flush=True)
    if digest != expected:
        raise ValueError("Chrome archive SHA-256 mismatch")
    if os.name == "nt":
        with ZipFile(archive) as bundle:
            bundle.extractall(folder)
        return folder / "chrome-win64" / "chrome.exe"
    subprocess.run(["unzip", "-qo", str(archive), "-d", str(folder)], check=True)
    return folder / "chrome-linux64" / "chrome"


def logged(name, command):
    with (DIAG / name).open("w", encoding="utf8") as log:
        result = subprocess.run(command, stdout=log, stderr=subprocess.STDOUT, timeout=600)
    output = (DIAG / name).read_text(encoding="utf8", errors="replace")
    print(output, flush=True)
    result.check_returncode()
    return output


def unit():
    files = sorted(Path("tests").glob("*.test.mjs"))
    for suite in ("date", "background", "ui", "sites", "intl", "platform-contract", "firefox-adapter", "migration"):
        if Path(f"tests/{suite}.test.mjs") not in files:
            raise RuntimeError("Missing suite: " + suite)
    tap = logged("node.tap", ["node", "--test", "--test-reporter=tap", *map(str, files)])
    counts = dict(re.findall(r"^# (tests|pass|skipped|todo|cancelled) (\d+)", tap, re.M))
    if (int(counts["tests"]) < 68 or counts["pass"] != counts["tests"] or
            any(int(counts[k]) for k in ("skipped","todo","cancelled"))):
        raise RuntimeError(f"Incomplete Node suite: {counts}")
    suite = unittest.defaultTestLoader.discover("tests", pattern="test_*.py")
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    if not result.wasSuccessful() or result.testsRun < 6 or result.skipped or result.expectedFailures:
        raise RuntimeError("Incomplete packaging suite")
    return {"node": counts, "python": result.testsRun}


def lint(xpi):
    tool = Path("node_modules/web-ext")
    version = json.loads((tool / "package.json").read_bytes())["version"]
    if version != "10.10.0":
        raise ValueError("Unexpected web-ext version")
    command = ["node", str(tool / "bin/web-ext.js"), "lint", "-s", str(xpi),
               "--output", "json", "--warnings-as-errors"]
    with (DIAG / "web-ext.log").open("wb") as log:
        result = subprocess.run(command, stdout=subprocess.PIPE, stderr=log)
    (DIAG / "web-ext.json").write_bytes(result.stdout)
    result.check_returncode()
    report = json.loads(result.stdout)
    if report["summary"]["warnings"] or report["summary"]["errors"] or report["metadata"]["manifestVersion"] != 2:
        raise RuntimeError("Firefox lint failed")
    return {"version": version, **report["summary"]}


def browser(build, installed, archive, sha):
    version = BUILDS[build][1]
    os.environ["EXPECT_CHROME"] = version
    os.environ["CHROME_PATH"] = str(Path(installed).resolve() if installed else chrome(build))
    folder = DIST / "unpacked" / sha / build
    with ZipFile(archive) as bundle:
        folder.mkdir(parents=True, exist_ok=True)
        if {p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file()} - set(bundle.namelist()):
            raise ValueError("Unexpected existing files in extraction directory")
        bundle.extractall(folder)
    if build in ("win145", "win159"):
        logged("popup-action.log", ["node", "tests/popup-action.mjs", str(folder)])
    output = logged("chrome.log", ["node", "tests/chrome.mjs", str(folder)])
    for marker, minimum in [("PASS frames ",4), ("PASS native Intl differential",2),
                            ("PASS stale profile restart and idempotent migration enabled=false",1),
                            ("PASS stale profile restart and idempotent migration enabled=true",1),
                            ("PASS deferred edit",1), ("PASS restored permission",1),
                            ("PASS worker target stopped",2), ("PASS Date coercion",1),
                            ("PASS unsaved draft",1), ("PASS persistent profile",1),
                            ("PASS revoked",1), ("Chrome " + version,1)]:
        if output.count(marker) < minimum:
            raise RuntimeError("Missing evidence: " + marker)
    if build == "win145":
        for old in ("1.3.1", "1.3.0"):
            previous = DIST / old / f"FakeTL-{old}.zip"
            previous.parent.mkdir(exist_ok=True)
            if not previous.exists():
                subprocess.run(["curl.exe", "-fsSL", "--retry", "3", "--max-time", "90",
                                "-o", str(previous), "https://github.com/rufpus/faketl/releases/"
                                f"download/v{old}/FakeTL-{old}.zip"], check=True)
            # upgrade.mjs checks the pinned digest before extracting either ZIP.
            logged(f"upgrade-{old}.log", ["node", "tests/upgrade.mjs", str(previous),
                                         str(archive)])
            report = json.loads((DIST / "upgrade" / f"{sha}-{old}-{version}-headless.json").read_bytes())
            if (not report.get("passed") or report["sha"] != sha or report["from"] != old or
                    len(report["cases"]) != 4 or
                    {(row["enabled"], row["revoked"]) for row in report["cases"]} !=
                    {(a, b) for a in (True, False) for b in (True, False)}):
                raise RuntimeError("Incomplete upgrade checks for " + old)

    return {"version": version, "markers": [line[:120] for line in output.splitlines() if line.startswith("PASS ")]}


def run(args, report):
    if args.suite == "unit":
        report.update(unit())
        return
    target = "all" if args.suite == "packages" else "firefox" if args.suite in firefox_ci.BUILDS else "chromium"
    ref = None if args.worktree else "HEAD"
    artifacts = package.build(ref, DIST, target=target)
    if package.build(ref, DIST, True, target) != artifacts:
        raise ValueError("Inconsistent package verification")
    report["artifacts"] = artifacts
    if args.suite == "packages":
        for artifact in artifacts:
            rebuilt, = package.build(ref, DIST / "rebuild", target=artifact["target"])
            if rebuilt != artifact:
                raise ValueError("Second build differs")
        report["lint"] = lint(DIST / next(a["artifact"] for a in artifacts if a["target"] == "firefox"))
    else:
        artifact, = artifacts
        archive = DIST / artifact["artifact"]
        if target == "firefox":
            report["browser"] = firefox_ci.check(args.suite, archive, DIAG, logged)
        else:
            report["browser"] = browser(args.suite, args.installed, archive, artifact["source"])


if __name__ == "__main__":
    os.chdir(ROOT)
    sys.stdout.reconfigure(encoding="utf8")
    DIAG.mkdir(exist_ok=True, parents=True)
    parser = argparse.ArgumentParser()
    parser.add_argument("suite", choices=["unit", "packages", *BUILDS, *firefox_ci.BUILDS])
    parser.add_argument("--installed", help="Use a local executable of the same pinned version")
    parser.add_argument("--worktree", action="store_true", help="Local uncommitted sources, never in CI")
    args = parser.parse_args()
    if args.worktree and (os.getenv("GITHUB_ACTIONS") or args.suite == "win145"):
        parser.error("CI and upgrade checks require a pinned revision")
    report = {"suite": args.suite, "passed": False}
    try:
        run(args, report)
        report["passed"] = True
    except Exception:
        report["failure"] = traceback.format_exc()
        raise
    finally:
        (DIAG / "result.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    if os.getenv("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf8") as out:
            print("completed=" + args.suite, file=out)
