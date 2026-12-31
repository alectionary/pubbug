import importlib.util
import json
import os
import tarfile
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

scripts = Path(__file__).parent
spec = importlib.util.spec_from_file_location("deploy", scripts / "activate-atlas.py")
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)


class ReleaseFiles(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.project = self.root / "project"
        self.project.mkdir()
        for name in ("public", "data"):
            (self.project / name).mkdir()
            (self.project / name / "one file").write_text(name)
        self.git("init", "--quiet")
        self.git("add", "public", "data")
        self.git("-c", "user.name=Publisher", "-c", "user.email=publisher@example.invalid",
                 "commit", "-qm", "Release inputs")
        self.sha = self.git("rev-parse", "HEAD")
        self.archive = self.root / "web.tgz"
        self.output = self.root / "output"
        stub = self.root / "corepack"
        stub.write_text("#!/bin/sh\nset -eu\nmkdir -p .next/standalone .next/static\nprintf server >.next/standalone/server.js\nprintf js >.next/static/index.js\n")
        stub.chmod(0o755)
        self.env = {**os.environ, "PATH": f"{self.root}:{os.environ['PATH']}", "VMPOOL_ARTIFACT": str(self.archive)}

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.project, text=True).strip()

    def script(self, name, *args):
        return subprocess.run(["bash", (scripts / name).resolve(), *args], env=self.env, cwd=self.project,
                              capture_output=True, timeout=15, text=True)

    def build(self):
        result = self.script("build-atlas.sh", self.sha)
        self.assertEqual(result.returncode, 0, result.stderr)
        with tarfile.open(self.archive) as source:
            names = {Path(name).parts[0] for name in source.getnames() if Path(name).parts}
            self.assertTrue({"server.js", "revision", "release.sha256", ".next"} <= names)
            self.assertFalse({"public", "data"} & names)

    def test_artifact_restores_only_committed_assets(self):
        self.build()
        (self.project / "public/one file").write_text("different")
        (self.project / "data/unrelated").write_text("untracked")
        result = self.script("stage-atlas.sh", self.sha, self.archive, self.output)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.output / "public/one file").read_text(), "public")
        self.assertEqual((self.output / "data/one file").read_text(), "data")
        self.assertFalse((self.output / "data/unrelated").exists())
        self.assertEqual((self.output / ".next/static/index.js").read_text(), "js")

    def test_unmatched_manifest_fails_before_deploy(self):
        self.build()
        tree = self.root / "staging"
        tree.mkdir()
        subprocess.run(["tar", "-xzf", self.archive, "-C", tree], check=True)
        (tree / "server.js").write_text("different")
        subprocess.run(["tar", "-czf", self.archive, "-C", tree, "."], check=True)
        result = self.script("stage-atlas.sh", self.sha, self.archive, self.output)
        self.assertNotEqual(result.returncode, 0)

    def test_mismatched_release_fails_before_deploy(self):
        self.build()
        (self.project / "data/one file").write_text("changed")
        self.git("-c", "user.name=Publisher", "-c", "user.email=publisher@example.invalid",
                 "commit", "-qam", "Later release")
        result = self.script("stage-atlas.sh", self.git("rev-parse", "HEAD"), self.archive, self.output)
        self.assertNotEqual(result.returncode, 0)

    def test_changed_assets_are_rejected_at_build(self):
        (self.project / "public/one file").write_text("generated")
        result = self.script("build-atlas.sh", self.sha)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.archive.exists())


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
        self.predeploy_paths = set()
        self.bad = None
        self.transient_timeouts = 0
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
        if self.transient_timeouts > 0 and self.reloads and url.startswith("http://127.0.0.1:3278/"):
            self.transient_timeouts -= 1
            raise subprocess.CalledProcessError(28, args)
        if self.bad in ("timeout", "mixed", "unknown") and self.reloads:
            raise subprocess.CalledProcessError(28, args)
        if url.startswith("http://127.0.0.1:3278/"):
            return f"X-Pubbug-Port: {self.live}\r\n".encode()
        public = url.startswith("https://pubbug.org")
        port = self.live if public else url.split(":")[2].split("/")[0]
        self.assertIn(port, self.running)
        path = "/" + url.split("/", 3)[3]
        if port == "3279" and public and self.reloads == 0:
            self.predeploy_paths.add(path)
            if self.bad == "old-heavy" and path != "/api/version":
                raise subprocess.CalledProcessError(28, args)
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
        self.assertEqual(self.predeploy_paths, {"/api/version"})
        self.assertEqual(self.running, {"3280"})
        self.assertEqual(self.live, "3280")
        self.assertEqual((self.root / "current").resolve(), self.new)
        self.assertEqual((self.new / ".next/static/a.js").read_text(), "a")
        self.assertFalse((self.root / "active/static/a.js").exists())

    def test_predeploy_check_survives_overloaded_old_slot_heavy_endpoints(self):
        self.bad = "old-heavy"
        deploy.activate("b" * 40, self.new)
        self.assertEqual(self.predeploy_paths, {"/api/version"})
        self.assertEqual(self.live, "3280")
        self.assertEqual(self.running, {"3280"})
        self.assertEqual((self.root / "current").resolve(), self.new)

    def test_promote_retries_transient_post_reload_timeout(self):
        self.transient_timeouts = 2
        deploy.activate("b" * 40, self.new)
        self.assertEqual(self.transient_timeouts, 0)
        self.assertEqual(self.reloads, 1)
        self.assertEqual(self.live, "3280")
        self.assertEqual(self.running, {"3280"})
        self.assertEqual((self.root / "current").resolve(), self.new)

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
