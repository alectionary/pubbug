import json
import pathlib
import sqlite3
import subprocess
import sys
import threading
import time

ledger = pathlib.Path("/var/lib/pubbug-budget/usage.sqlite")
day = 86400
limits = {"all": (12, 120), "editorial": (4, 40), "moderation": (6, 60)}
cost = {"preprint": 2, "moderation": 3, "editorial": 2}
pause_at = 75
environment = {"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": "/home/codex", "LANG": "C.UTF-8"}


def included(result, now):
    rate = result["rateLimits"]
    if result.get("ordinaryUsageAllowed") is not True or rate.get("limitId") != "codex":
        return False
    if rate.get("spendControlReached") is not False or rate.get("rateLimitReachedType") is not None:
        return False
    windows = [rate["primary"]]
    if rate.get("secondary") is not None:
        windows.append(rate["secondary"])
    return all(isinstance(w, dict) and type(w.get("usedPercent")) in (int, float)
               and 0 <= w["usedPercent"] < pause_at and w.get("resetsAt", 0) > now for w in windows)


def allowance():
    login = subprocess.run(["codex", "login", "status"], env=environment, capture_output=True, text=True, timeout=5, check=True)
    if (login.stdout + login.stderr).strip() != "Logged in using ChatGPT":
        return False
    args = ["codex", "app-server", "--stdio", "-c", "mcp_servers={}", "--disable", "plugins"]
    with subprocess.Popen(args, env=environment, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, text=True) as proc:
        timer = threading.Timer(10, proc.kill)
        timer.start()
        try:
            for msg in ({"method": "initialize", "id": 1, "params": {"clientInfo": {"name": "pubbug", "version": "1"}}},
                        {"method": "initialized"}, {"method": "account/rateLimits/read", "id": 2}):
                print(json.dumps(msg), file=proc.stdin, flush=True)
            for line in proc.stdout:
                msg = json.loads(line)
                if msg.get("id") == 2:
                    return included(msg["result"], time.time())
            return False
        finally:
            proc.kill()
            timer.cancel()


def usage(db, now):
    rows = db.execute("SELECT kind, stamp, calls FROM reservations WHERE stamp > ?", (now - 30 * day,)).fetchall()
    return {name: [sum(n for kind, stamp, n in rows if (name == "all" or kind == name) and stamp > now - seconds)
                   for seconds in (day, 30 * day)] for name in limits}


def reserve(kind, path=ledger, check=allowance, clock=time.time):
    db = sqlite3.connect(path, timeout=18)
    try:
        db.execute("BEGIN IMMEDIATE")
        db.execute("CREATE TABLE IF NOT EXISTS reservations(stamp INTEGER NOT NULL, kind TEXT NOT NULL, calls INTEGER NOT NULL)")
        now = int(clock())
        counts = usage(db, now)
        if kind == "status":
            return {"used": counts, "limits": limits, "included": check(), "pauseAt": pause_at}
        calls = cost[kind]
        for name in ("all", kind):
            if name in limits and any(used + calls > cap for used, cap in zip(counts[name], limits[name])):
                return {"allowed": False, "reason": name + " limit"}
        db.execute("CREATE TABLE IF NOT EXISTS cooldown(until_time INTEGER NOT NULL)")
        if db.execute("SELECT 1 FROM cooldown WHERE until_time > ?", (now,)).fetchone():
            return {"allowed": False, "reason": "subscription cooldown"}
        try:
            available = check()
        except Exception:
            available = False
        if available is not True:
            db.execute("DELETE FROM cooldown")
            db.execute("INSERT INTO cooldown VALUES(?)", (now + 600,))
            db.commit()
            return {"allowed": False, "reason": "subscription reserve or unavailable"}
        stamp = int(clock())
        db.execute("DELETE FROM reservations WHERE stamp <= ?", (now - 30 * day,))
        db.execute("INSERT INTO reservations VALUES(?,?,?)", (stamp, kind, calls))
        db.commit()
        return {"allowed": True, "calls": calls, "used": [n + calls for n in counts["all"]]}
    finally:
        db.close()


if __name__ == "__main__":
    try:
        print(json.dumps(reserve(sys.argv[1])))
    except Exception:
        print(json.dumps({"allowed": False, "reason": "budget check unavailable"}))
        sys.exit(1)
