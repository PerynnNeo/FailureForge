"""Routing boundaries for the public recording and private workbench deployments."""

import importlib.util
from pathlib import Path
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "deploy" / "build_vercel.py"
spec = importlib.util.spec_from_file_location("build_vercel", SCRIPT)
build_vercel = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build_vercel)


class VercelBuildTests(unittest.TestCase):
    def test_query_specific_route_precedes_default_and_guards_unrecorded_values(self):
        with tempfile.TemporaryDirectory() as directory:
            static = Path(directory)
            (static / "_demo").mkdir()
            for name in ("list.json", "batch.json"):
                (static / "_demo" / name).write_text("{}", encoding="utf-8")
            routes = build_vercel.public_routes({
                "/api/scenarios": "/_demo/list.json",
                "/api/scenarios?generation=first": "/_demo/batch.json",
            }, static)
            specific, default, missing, read_only = routes[:4]
            self.assertEqual(specific["has"], [{"type": "query", "key": "generation", "value": "first"}])
            self.assertEqual(default["missing"], [{"type": "query", "key": "generation"}])
            self.assertEqual(missing["status"], 404)
            self.assertEqual([rule["methods"] for rule in (specific, default, missing)], [["GET", "HEAD"]] * 3)
            self.assertEqual(read_only["status"], 405)
            self.assertEqual(read_only["headers"]["Allow"], "GET, HEAD")

    def test_missing_media_stops_a_public_build(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaisesRegex(ValueError, "Missing public response"):
                build_vercel.public_routes({"/api/recording": "/_demo/missing.mp4"}, Path(directory))

    def test_private_deployment_requires_a_distinct_https_origin(self):
        env = {"VERCEL_URL": "failureforge.vercel.app"}
        for value in ("", "http://example.com", "https://user:password@example.com", "https://example.com/api", "https://failureforge.vercel.app"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                build_vercel.private_routes({**env, "FAILUREFORGE_BACKEND_ORIGIN": value})
        rules = build_vercel.private_routes({**env, "FAILUREFORGE_BACKEND_ORIGIN": "https://workbench.example.com/"})
        self.assertEqual(len(rules), 1)
        self.assertEqual(rules[0]["dest"], "https://workbench.example.com/$1")
        self.assertEqual(rules[0]["headers"]["Vercel-CDN-Cache-Control"], "no-store")
