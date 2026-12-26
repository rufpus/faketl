"""Linux Firefox smoke test via geckodriver and extension tests via Marionette."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tarfile
import time
from urllib.request import Request, urlopen

BUILDS = {
    "esr": ("153.0esr", "fcf81e870519dbbb9cec522a2e9397abe84bd7da0dfa68c82c72022b81579c71"),
    "stable": ("162.0.2", "3d49013a713e8b3d17782bfc691fc1990f8a29b95c6548b6916b9c7a15106a31"),
}
DRIVER = "0.37.0"
DRIVER_HASH = "90d4e33bd9816684400c160d1309aaffec23a3f65103511d5a62d8501062e548"


def extract(url, expected, folder):
    archive = folder / url.split("/")[-1]
    if not archive.exists():
        subprocess.run(["curl", "-fsSL", "--retry", "3", "--max-time", "300",
                        "-o", str(archive), url], check=True)
    with archive.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
            raise ValueError(f"SHA-256 mismatch: {archive}")
    with tarfile.open(archive) as tar:
        tar.extractall(folder, filter="data")


def webdriver_smoke(driver, binary, version, diag):
    def request(path, body=None, method=None):
        data = json.dumps(body).encode() if body else None
        req = Request("http://127.0.0.1:4444/" + path, data, {"Content-Type": "application/json"}, method=method)
        with urlopen(req, timeout=45) as response:
            return json.load(response)["value"]

    with (diag / "geckodriver.log").open("w") as log:
        proc = subprocess.Popen([driver, "--host", "127.0.0.1", "--port", "4444"],
                                stdout=log, stderr=subprocess.STDOUT)
        try:
            for _ in range(100):
                if proc.poll() is not None:
                    raise RuntimeError("geckodriver exited before startup")
                try:
                    if request("status")["ready"]:
                        break
                except OSError:
                    time.sleep(.1)
            else:
                raise TimeoutError("geckodriver startup")
            options = {"binary": str(binary), "args": ["-headless"]}
            session = request("session", {"capabilities": {"alwaysMatch": {"moz:firefoxOptions": options}}})
            try:
                caps = session["capabilities"]
                if caps["browserVersion"] != version or caps["moz:geckodriverVersion"] != DRIVER:
                    raise ValueError("Unexpected Firefox or geckodriver version")
            finally:
                request("session/" + session["sessionId"], method="DELETE")
        finally:
            proc.terminate()
            proc.wait(timeout=10)


def check(channel, xpi, diag, logged):
    release, digest = BUILDS[channel]
    version = release.removesuffix("esr")
    folder = Path("dist", channel + "-linux").resolve()
    folder.mkdir(exist_ok=True)
    extract(f"https://archive.mozilla.org/pub/firefox/releases/{release}/linux-x86_64/en-US/"
            f"firefox-{release}.tar.xz", digest, folder)
    extract(f"https://github.com/mozilla/geckodriver/releases/download/v{DRIVER}/"
            f"geckodriver-v{DRIVER}-linux64.tar.gz", DRIVER_HASH, folder)
    binary = folder / "firefox/firefox"
    webdriver_smoke(folder / "geckodriver", binary, version, diag)
    os.environ["FAKETL_XPI"] = str(xpi.resolve())
    for mode in ("adapter", "diff"):
        path = Path("dist", f"{mode}-{version}.json")
        path.unlink(missing_ok=True)
        logged(mode + ".log", ["node", "tests/firefox.mjs", channel, "--" + mode, str(binary)])
        result = json.loads(path.read_bytes())
        if result["version"] != version:
            raise ValueError("Unexpected Firefox version")
        if mode == "adapter":
            required = {"startup, popup, storage", "100 first inline, HTTPS, strict CSP, related documents",
                        "include/exclude nested and resources", "restart true", "restart false",
                        "re-enable, storage keys and values"}
            if not required.issubset(x for x in result["checks"] if isinstance(x, str)):
                raise ValueError("Incomplete Firefox integration")
        elif result["differences"] or len(result["rows"]["off"]["intl"]) < 52:
            raise ValueError("Incomplete Firefox differential")
    return {"version": version, "geckodriver": DRIVER, "browser_sha256": digest}
