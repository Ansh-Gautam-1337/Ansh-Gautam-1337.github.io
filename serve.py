#!/usr/bin/env python3
"""Local server for the portfolio.

Serves this folder with the same security headers the production config sends,
and returns 404.html for missing paths, so what you test locally is what ships.

    python serve.py                 # http://127.0.0.1:8080
    python serve.py --port 9000
    python serve.py --lan           # reachable from your phone on the same Wi-Fi
"""
import argparse
import http.server
import os
import socket
import socketserver

ROOT = os.path.dirname(os.path.abspath(__file__))

HEADERS = {
    "Content-Security-Policy": (
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
        "connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; "
        "form-action 'none'; frame-ancestors 'none'"
    ),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "X-Hello": "you read response headers for fun. so does ansh. press ` on the page.",
}

# Files this server should never hand out, even locally.
BLOCKED = {"serve.py", "README.md", "CTF-SOLUTIONS.md", "vercel.json", "_headers", ".nojekyll"}


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml",
        ".txt": "text/plain; charset=utf-8",
        ".xml": "application/xml; charset=utf-8",
        ".html": "text/html; charset=utf-8",
    }

    def end_headers(self):
        for key, value in HEADERS.items():
            self.send_header(key, value)
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_head(self):
        path = self.translate_path(self.path)
        rel = os.path.relpath(path, ROOT).replace("\\", "/")
        first = rel.split("/")[0]
        hidden = first.startswith(".") and first not in (".", ".well-known")
        if rel in BLOCKED or hidden or rel.startswith(".."):
            return self._not_found()
        if os.path.isdir(path) and not os.path.exists(os.path.join(path, "index.html")):
            return self._not_found()  # no directory listings
        elif not os.path.exists(path):
            return self._not_found()
        return super().send_head()

    def _not_found(self):
        page = os.path.join(ROOT, "404.html")
        body = open(page, "rb").read() if os.path.exists(page) else b"404"
        self.send_response(404)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)
        return None

    def log_message(self, fmt, *args):
        print("  %s  %s" % (self.address_string(), fmt % args))


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def main():
    ap = argparse.ArgumentParser(description="Serve the portfolio locally.")
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--lan", action="store_true", help="listen on all interfaces (for testing on a phone)")
    args = ap.parse_args()
    host = "0.0.0.0" if args.lan else "127.0.0.1"
    with Server((host, args.port), Handler) as httpd:
        print("\n  ansh@gautam portfolio")
        print("  local:  http://127.0.0.1:%d" % args.port)
        if args.lan:
            print("  phone:  http://%s:%d   (same Wi-Fi)" % (lan_ip(), args.port))
        print("  stop:   Ctrl+C\n")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n  stopped.")


if __name__ == "__main__":
    main()
