import fcntl
import json
import os
from pathlib import Path
import re
import runpy
import shutil
import signal
import stat
import subprocess
import sys
import time

ROOT = Path("/opt/pubbug-web")
CONFIG = "/etc/caddy/Caddyfile"
PORTS = ("3279", "3280")


def run(*args):
    subprocess.run(args, check=True)


def link(path, target):
    temporary = path.with_name(path.name + ".next")
    temporary.unlink(missing_ok=True)
    temporary.symlink_to(target)
    temporary.replace(path)


def unit(port):
    return f"pubbug-web@{port}.service"


def fetch(base, path):
    return subprocess.check_output([
        "curl", "--noproxy", "*", "--resolve", "pubbug.org:443:127.0.0.1",
        "-fsS", "--max-time", "15", "--connect-timeout", "2",
        "--write-out", "%{response_code}", base + path,
    ])


def check(base, path):
    data = fetch(base, path)
    if not data.endswith(b"200") or len(data) == 3:
        raise ValueError(f"{path} failed with HTTP {data[-3:]!r}")
    return data[:-3]


def ready(base, sha, attempts=8):
    for attempt in range(attempts):
        try:
            if json.loads(check(base, "/api/version"))["sha"] != sha:
                raise ValueError("Unexpected PubBug revision")
            check(base, "/")
            community = json.loads(check(base, "/api/community"))
            if not all(isinstance(community[k], list) for k in ("queue", "comments", "reviews")):
                raise ValueError("Invalid community response")
            discovery = json.loads(check(base, "/api/discover?q=black+plastic"))
            if not all(isinstance(discovery[k], list) for k in ("evidence", "related", "citations")):
                raise ValueError("Invalid search response")
            return
        except (subprocess.CalledProcessError, ValueError, TypeError, KeyError):
            if attempt + 1 == attempts:
                raise
            time.sleep(1)


def routed(port, sha, attempts=4, full=True):
    for attempt in range(attempts):
        try:
            headers = subprocess.check_output([
                "curl", "--noproxy", "*", "-fsS", "--max-time", "10", "-D", "-", "-o", "/dev/null",
                "http://127.0.0.1:3278/api/version",
            ]).decode().lower().splitlines()
            if f"x-pubbug-port: {port}" in headers:
                break
            raise RuntimeError("Caddy is serving an unexpected PubBug slot")
        except (subprocess.CalledProcessError, RuntimeError):
            if attempt + 1 == attempts:
                raise
            time.sleep(1)
    if full:
        ready("https://pubbug.org", sha, 3)
        return
    for attempt in range(attempts):
        try:
            if json.loads(check("https://pubbug.org", "/api/version"))["sha"] == sha:
                return
            raise ValueError("Unexpected PubBug revision")
        except (subprocess.CalledProcessError, ValueError, TypeError, KeyError):
            if attempt + 1 == attempts:
                raise
            time.sleep(1)


def verify_rollback(port):
    servers = json.loads(subprocess.check_output([
        "curl", "--noproxy", "*", "-fsS", "--max-time", "5",
        "http://localhost:2019/config/apps/http/servers/",
    ]))
    targets = {f"127.0.0.1:{slot}" for slot in PORTS}
    serving = set()
    pending = [servers]
    while pending:
        item = pending.pop()
        if isinstance(item, dict):
            if item.get("dial") in targets:
                serving.add(item["dial"])
            pending.extend(item.values())
        elif isinstance(item, list):
            pending.extend(item)
    if serving != {f"127.0.0.1:{port}"}:
        raise RuntimeError(f"Caddy rollback uncertain, keeping both PubBug slots running: {sorted(serving)}")


def check_retention(release):
    policy = runpy.run_path("/usr/local/sbin/atlas-pubbug-retention")
    if not policy["valid"](release):
        unknown = sorted({p.name for p in release.iterdir()} - policy["allowed"])
        raise ValueError(f"Release rejected by Atlas retention. Unexpected entries {unknown}")


def check_readable(path):
    mode = path.lstat().st_mode
    if stat.S_ISLNK(mode):
        return
    directory = stat.S_ISDIR(mode)
    needed = 0o005 if directory else 0o004
    if mode & needed != needed:
        raise ValueError(f"PubBug web slot cannot read {path}")
    if directory:
        for child in path.iterdir():
            check_readable(child)


def prepare(slot, release):
    slot.mkdir(parents=True, exist_ok=True)
    (slot / "upstream.caddy").write_text(f"to 127.0.0.1:{slot.name}\n")
    static = release / ".next/static"
    snapshot = slot / "static"
    if snapshot.exists():
        shutil.rmtree(snapshot)
    shutil.copytree(static, snapshot)
    previous = ROOT / "active/static"
    if previous.exists():
        run("cp", "-an", str(previous) + "/.", static)
    link(slot / "release", release)


def activate(sha, release):
    if (release.parent != ROOT or release.is_symlink() or
            not re.fullmatch(r"[a-f0-9]{40}\.[A-Za-z0-9]{8}", release.name) or
            release.name[:40] != sha or (release / "revision").read_text().strip() != sha or
            not (release / "server.js").is_file() or release.stat().st_uid != os.geteuid() or release.stat().st_mode & 0o022):
        raise ValueError("Unexpected release directory")
    active = ROOT / "active"
    previous = active.resolve(strict=True)
    old = previous.name
    if old not in PORTS or previous != ROOT / "slots" / old or (ROOT / "current").readlink() != Path("active/release"):
        raise ValueError("Inconsistent PubBug slot layout")
    current = (previous / "release").resolve(strict=True)
    if release == current:
        raise ValueError("Cannot deploy over the serving release")
    check_readable(release)
    env = release / "release.env"
    if env.is_symlink():
        raise ValueError("Invalid release environment")
    env.write_text(f"PUBBUG_SHA={sha}\n")
    check_retention(release)
    prior = (current / "revision").read_text().strip()
    routed(old, prior, full=False)
    new = next(port for port in PORTS if port != old)
    slot = ROOT / "slots" / new
    run("systemctl", "stop", unit(new))
    prepare(slot, release)
    reload_started = False
    try:
        run("systemctl", "enable", "--now", unit(new))
        ready("http://127.0.0.1:" + new, sha, 20)
        print(f"Candidate {sha} ready on {new}", flush=True)
        link(active, slot)
        run("python3", "/usr/local/sbin/atlas-https-bind-check.py", CONFIG)
        run("caddy", "validate", "--config", CONFIG)
        reload_started = True
        run("systemctl", "reload", "caddy")
        routed(new, sha)
    except BaseException:
        if active.resolve() != previous:
            link(active, previous)
        if reload_started:
            run("systemctl", "reload", "caddy")
            verify_rollback(old)
        run("systemctl", "disable", "--now", unit(new))
        if reload_started:
            routed(old, prior, full=False)
        raise
    print(f"Caddy verified {sha} on {new}, draining {old}", flush=True)
    time.sleep(10)
    run("systemctl", "disable", "--now", unit(old))


def interrupted(signum, frame):
    raise InterruptedError(signum)


if __name__ == "__main__":
    for sig in (signal.SIGHUP, signal.SIGTERM):
        signal.signal(sig, interrupted)
    with (ROOT / ".deploy.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        activate(sys.argv[1], Path(sys.argv[2]))
