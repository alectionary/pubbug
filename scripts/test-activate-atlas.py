import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

scripts = Path(__file__).parent
spec = importlib.util.spec_from_file_location("deploy", scripts / "activate-atlas.py")
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)


class Cutover(unittest.TestCase):
    def release(self, digit):
        sha = digit * 40
        path = self.root / (sha + ".abcdefgh")
        static = path / ".next/static"
        static.mkdir(parents=True)
        (static / (digit + ".js")).write_text(digit)
        (path / "revision").write_text(sha)
        (path / "server.js").touch()
        return path

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.old = self.release("a")
        self.new = self.release("b")
        self.slot = self.root / "slots/3279"
        self.live = "3279"
        self.running = {"3279"}
        self.warm = set()
        self.checked = set()
        self.bad = None
        self.reloads = 0
        allowed = {".next", "revision", "server.js", "release.env"}
        policy = {"allowed": allowed, "valid": lambda d: {p.name for p in d.iterdir()} <= allowed}
        self.enterContext(patch.object(deploy.runpy, "run_path", return_value=policy))
        self.enterContext(patch.object(deploy, "ROOT", self.root))
        self.enterContext(patch.object(deploy.time, "sleep"))
        self.enterContext(patch.object(deploy.subprocess, "check_output", self.request))
        self.enterContext(patch.object(deploy, "run", self.command))
        deploy.prepare(self.slot, self.old)
        deploy.link(self.root / "active", self.slot)
        deploy.link(self.root / "current", "active/release")

    def command(self, *args):
        if args[0] == "cp":
            subprocess.run(args, check=True)
        elif args[0] == "systemctl":
            action = args[1]
            if action == "reload":
                self.reloads += 1
                port = (self.root / "active").resolve().name
                self.assertIn(port, self.running)
                if port == "3280":
                    self.assertEqual(self.warm, {"/api/version", "/", "/api/community", "/api/discover?q=black+plastic"})
                self.live = port
                if self.bad == "reload" and port == "3280":
                    raise RuntimeError("reload")
            else:
                port = args[-1].split("@")[1].split(".")[0]
                if action == "enable":
                    self.running.add(port)
                else:
                    self.assertIn(action, ("stop", "disable"))
                    self.assertNotEqual(self.live, port, "stopped the serving release")
                    if port == "3279":
                        self.assertEqual(self.checked, {"/api/version", "/", "/api/community", "/api/discover?q=black+plastic"})
                    self.running.discard(port)
        elif args[0] == "caddy" and self.bad == "config":
            raise RuntimeError("config")

    def request(self, args):
        url = args[-1]
        if url == "http://localhost:2019/config/apps/http/servers/":
            ports = [self.live, "3281"]
            if self.bad == "mixed":
                ports.append("3280")
            if self.bad == "unknown":
                return b"{}"
            routes = [{"dial": f"127.0.0.1:{port}"} for port in ports]
            return json.dumps({"server": {"routes": [{"upstreams": routes}]}}).encode()
        if self.bad in ("timeout", "mixed", "unknown") and self.reloads:
            raise subprocess.CalledProcessError(28, args)
        if url.startswith("http://127.0.0.1:3278/"):
            return f"X-Pubbug-Port: {self.live}\r\n".encode()
        public = url.startswith("https://pubbug.org")
        port = self.live if public else url.split(":")[2].split("/")[0]
        self.assertIn(port, self.running)
        path = "/" + url.split("/", 3)[3]
        if port == "3280":
            (self.checked if public else self.warm).add(path)
            if self.bad == "public" and public:
                return b"unavailable503"
            if self.bad == "discovery" and path.startswith("/api/discover?"):
                return b"{}200"
            if self.bad == "community" and path == "/api/community":
                return b"{}200"
            if self.bad == "version" and path == "/api/version":
                return b'{"sha":"stale"}200'
        sha = (self.root / "slots" / port / "release/revision").read_text()
        body = {"/api/version": {"sha": sha}, "/api/community": {"queue": [], "comments": [], "reviews": []}}
        body["/api/discover?q=black+plastic"] = {"evidence": [], "related": [], "citations": []}
        return json.dumps(body.get(path, "home")).encode() + b"200"

    def test_unknown_standalone_file_rejected_before_switch(self):
        (self.new / "new-manifest.json").touch()
        with self.assertRaisesRegex(ValueError, "new-manifest.json"):
            deploy.activate("b" * 40, self.new)
        self.assertEqual(self.running, {"3279"})
        self.assertFalse((self.root / "slots/3280/release").exists())
        self.assertEqual((self.root / "current").resolve(), self.old)

    def reject_unreadable(self, name, mode):
        (self.new / name).chmod(mode)
        with self.assertRaisesRegex(ValueError, name):
            deploy.activate("b" * 40, self.new)
        self.assertEqual(self.running, {"3279"})
        self.assertFalse((self.root / "slots/3280/release").exists())
        self.assertEqual((self.root / "current").resolve(), self.old)
        self.assertEqual(self.reloads, 0)

    def test_private_entry_point(self):
        self.reject_unreadable("server.js", 0o600)

    def test_unsearchable_parent(self):
        self.reject_unreadable(".next", 0o744)

    def test_private_chunk(self):
        self.reject_unreadable(".next/static/b.js", 0o640)

    def test_promote_after_health_checks_and_keep_old_chunks(self):
        deploy.activate("b" * 40, self.new)
        self.assertEqual(self.running, {"3280"})
        self.assertEqual(self.live, "3280")
        self.assertEqual((self.root / "current").resolve(), self.new)
        self.assertEqual((self.new / ".next/static/a.js").read_text(), "a")
        self.assertFalse((self.root / "active/static/a.js").exists())

    def test_rollback_cleans_up_before_second_timeout(self):
        self.bad = "timeout"
        with self.assertRaises(subprocess.CalledProcessError) as error:
            deploy.activate("b" * 40, self.new)
        self.assertEqual(error.exception.returncode, 28)
        self.assertEqual(self.reloads, 2)
        self.assertEqual(self.live, "3279")
        self.assertEqual(self.running, {"3279"})
        self.assertEqual((self.root / "current").resolve(), self.old)

    def test_rollback_keeps_candidate_when_caddy_route_is_uncertain(self):
        for failure in ("mixed", "unknown"):
            with self.subTest(failure=failure):
                self.bad = failure
                self.reloads = 0
                self.warm.clear()
                with self.assertRaisesRegex(RuntimeError, "Caddy"):
                    deploy.activate("b" * 40, self.new)
                self.assertEqual(self.reloads, 2)
                self.assertEqual(self.running, {"3279", "3280"})
                self.running.remove("3280")

    def test_failures_restore_both_routes(self):
        for failure in ("version", "community", "discovery", "config", "reload", "public"):
            with self.subTest(failure=failure):
                self.bad = failure
                self.reloads = 0
                self.warm.clear()
                with self.assertRaises((ValueError, KeyError, RuntimeError)):
                    deploy.activate("b" * 40, self.new)
                self.assertEqual(self.reloads, 2 if failure in ("reload", "public") else 0)
                self.assertEqual(self.live, "3279")
                self.assertEqual(self.running, {"3279"})
                self.assertEqual((self.root / "current").resolve(), self.old)


if __name__ == "__main__":
    unittest.main()
