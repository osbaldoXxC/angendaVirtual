"""Disposable loopback-only fixture for i02-loopback.js, not the product API."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class FixtureServer(ThreadingHTTPServer):
    # The client opens up to ten concurrent loopback connections.
    request_queue_size = 32


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        routes = {
            "/__i02_fixture__/identity": (
                b"agenda-i02-synthetic-v1", "text/plain"
            ),
            "/__i02_fixture__/agenda": (
                b'{"items":[],"synthetic":true}', "application/json"
            ),
        }
        if self.path not in routes:
            self.send_error(404)
            return
        body, content_type = routes[self.path]
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        pass


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, required=True)
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("port must be between 1 and 65535")
    with FixtureServer(("127.0.0.1", args.port), Handler) as server:
        server.serve_forever()


if __name__ == "__main__":
    main()
