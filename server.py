"""EPR-Forensics web app server (standard library only).

Serves the frontend in web/ and a small JSON API built on the forensic logic in checks.py and meter.py.
The live dataset and rescoring live in hub.py; hackathon features add their endpoints from features/*.py.

    python server.py            # http://127.0.0.1:8600
    python server.py --port 9000
    python server.py --host 0.0.0.0   # reachable from a phone on the same Wi-Fi
"""
import argparse
import importlib
import json
import mimetypes
import os
import pkgutil
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse

import features
import hub
from checks import audit_notice
from meter import sign_reading, verify_reading

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(ROOT, "web")
mimetypes.add_type("font/otf", ".otf")
mimetypes.add_type("text/javascript", ".js")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def send(self, code, body, ctype, extra=None):
        data = body if isinstance(body, bytes) else body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def json(self, obj, code=200):
        self.send(code, json.dumps(obj), "application/json")

    def feature_route(self, method, u):
        fn = hub.ROUTES.get((method, u.path))
        if fn is None:
            return False
        try:
            n = int(self.headers.get("Content-Length", 0) or 0)
            raw = self.rfile.read(n) if n else b""
            body = json.loads(raw) if raw and "json" in (self.headers.get("Content-Type") or "json") else None
            req = SimpleNamespace(method=method, path=u.path, query={k: v[0] for k, v in parse_qs(u.query).items()},
                                  body=body, raw=raw, headers=self.headers, client=self.client_address[0])
            out = fn(req)
        except json.JSONDecodeError:
            out = (400, {"error": "The request body isn't valid JSON."})
        except KeyError as e:
            out = (400, {"error": f"Missing field {e}."})
        except (ValueError, TypeError) as e:
            out = (400, {"error": str(e)})
        except Exception as e:
            traceback.print_exc()
            out = (500, {"error": f"{type(e).__name__}: {e}"})
        if isinstance(out, tuple) and len(out) == 3:
            self.send(out[0], out[1], out[2])
        elif isinstance(out, tuple):
            self.json(out[1], out[0])
        else:
            self.json(out)
        return True

    def do_GET(self):
        u = urlparse(self.path)
        if self.feature_route("GET", u):
            return
        if u.path == "/api/data":
            return self.json(hub.STATE["bundle"])
        if u.path == "/api/audit":
            rid = parse_qs(u.query).get("r", [""])[0]
            with hub.LOCK:
                d, ranking = hub.STATE["d"], hub.STATE["ranking"]
            if rid not in set(ranking.recycler_id):
                return self.json({"error": f"unknown recycler {rid!r}"}, 404)
            return self.send(200, audit_notice(rid, d, ranking), "text/markdown; charset=utf-8")
        if u.path.startswith("/api/"):
            return self.json({"error": "not found"}, 404)
        path = os.path.normpath(os.path.join(WEB, u.path.lstrip("/") or "index.html"))
        if not path.startswith(WEB + os.sep) or not os.path.isfile(path):
            path = os.path.join(WEB, "index.html")
        ctype = mimetypes.guess_type(path)[0] or "application/octet-stream"
        with open(path, "rb") as f:
            self.send(200, f.read(), ctype)

    def do_DELETE(self):
        if not self.feature_route("DELETE", urlparse(self.path)):
            self.json({"error": "not found"}, 404)

    def do_POST(self):
        u = urlparse(self.path)
        if self.feature_route("POST", u):
            return
        if u.path == "/api/reset":
            hub.reset()
            return self.json({"ok": True})
        if u.path != "/api/meter/verify":
            return self.json({"error": "not found"}, 404)
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            results = []
            for r in body.get("readings", []):
                ok = verify_reading(r["recycler_id"], r["date"], r["kwh"], r["signature"])
                results.append({"id": r.get("id"), "valid": ok,
                                "expected": sign_reading(r["recycler_id"], r["date"], r["kwh"])})
            return self.json({"results": results})
        except (ValueError, KeyError, TypeError) as e:
            return self.json({"error": str(e)}, 400)


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        import sys
        if isinstance(sys.exc_info()[1], ConnectionError):
            return              # the browser closed the tab or moved on mid-reply: harmless, don't print a traceback
        super().handle_error(request, client_address)


def load_env(path=None):
    """Read KEY=VALUE lines from .env next to this file into os.environ (git-ignored; holds alert settings and tokens).
    A variable already set in the terminal wins. Returns the names loaded (never print the values)."""
    path = path or os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
    names = []
    try:
        with open(path, encoding="utf-8-sig") as f:
            lines = f.read().splitlines()
    except FileNotFoundError:
        return names
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, val = line.removeprefix("export ").partition("=")
        key, val = key.strip(), val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in "\"'":
            val = val[1:-1]
        elif " #" in val:
            val = val.split(" #", 1)[0].rstrip()          # inline comment
        if key and key not in os.environ:
            os.environ[key] = val
            names.append(key)
    return names


def load_features():
    """Import every module in features/ so its @route and @on registrations run."""
    names = []
    for m in sorted(pkgutil.iter_modules(features.__path__), key=lambda m: m.name):
        if not m.name.startswith("_"):
            importlib.import_module(f"features.{m.name}")
            names.append(m.name)
    return names


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8600)
    ap.add_argument("--host", default="127.0.0.1")
    a = ap.parse_args()
    env = load_env()
    if env:
        print(f".env: {', '.join(env)}")
    feats = load_features()
    hub.start()
    srv = Server((a.host, a.port), Handler)
    print(f"EPR-Forensics running at http://{a.host}:{a.port}  (Ctrl+C to stop)")
    print(f"features: {', '.join(feats) or 'none'}; routes: {', '.join(f'{m} {p}' for m, p in sorted(hub.ROUTES)) or 'none'}")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
