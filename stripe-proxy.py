"""Test-only pass-through to Stripe's stripe-mock.

The app routes to a local Stripe only when its key is the fixture string
(sk_test_relay_fixture / sk_test_billing_fixture), which stripe-mock refuses as not
looking like a real key. This proxy swaps in a valid-looking test key and forwards the
request unchanged, so stripe-mock still validates every request against Stripe's
OpenAPI spec.

stripe-mock is stateless, so it cannot return a Checkout Session that has completed or
a PaymentIntent that has been captured. Tests describe those documented states with
overlay rules: POST /__overlay {"rules": [{"method": "GET", "path": "<regex>",
"fields": {...}}]} patches those top-level fields into matching 200 responses, and a
rule with "error": {...} answers 400 with Stripe's error shape instead of forwarding
(for requests Stripe refuses, such as canceling a hold that already lapsed).
Default rules: a hold being looked up is "requires_capture" (authorized, not captured)
and a capture returns "succeeded", Stripe's documented states.
GET /__seen lists the latest requests, each as [method, path, body].

usage: python3 -I stripe-proxy.py LISTEN_PORT STRIPE_MOCK_PORT
"""
import http.client, json, re, sys, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

listen, upstream = int(sys.argv[1]), int(sys.argv[2])
HOP = {"connection", "keep-alive", "transfer-encoding", "content-length", "host", "authorization"}
DEFAULT = [{"method": "GET", "path": r"^/v1/payment_intents/[^/]+$", "fields": {"status": "requires_capture"}},
           {"method": "POST", "path": r"^/v1/payment_intents/[^/]+/capture$", "fields": {"status": "succeeded"}}]
rules, seen, lock = list(DEFAULT), [], threading.Lock()


class Proxy(BaseHTTPRequestHandler):
    def _reply(self, status, headers, data):
        self.send_response(status)
        for k, v in headers:
            if k.lower() not in HOP:
                self.send_header(k, v)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _forward(self):
        body = self.rfile.read(int(self.headers.get("content-length") or 0))
        if self.path == "/__overlay":
            with lock:
                rules[:] = DEFAULT + json.loads(body).get("rules", [])
            return self._reply(200, [("Content-Type", "application/json")], b"{}")
        if self.path == "/__seen":
            with lock:
                return self._reply(200, [("Content-Type", "application/json")], json.dumps(seen[-50:]).encode())
        path = self.path.split("?")[0]
        with lock:
            seen.append([self.command, self.path, body.decode()])
            matching = [x for x in rules if x["method"] == self.command and re.search(x["path"], path)]
        refusal = next((x["error"] for x in matching if "error" in x), None)
        if refusal:
            return self._reply(400, [("Content-Type", "application/json")], json.dumps({"error": refusal}).encode())
        headers = {k: v for k, v in self.headers.items() if k.lower() not in HOP}
        headers["Authorization"] = "Bearer sk_test_123"
        conn = http.client.HTTPConnection("127.0.0.1", upstream, timeout=10)
        conn.request(self.command, self.path, body=body, headers=headers)
        r = conn.getresponse()
        data = r.read()
        if r.status == 200 and matching:
            obj = json.loads(data)
            for x in matching:
                obj.update(x["fields"])
            data = json.dumps(obj).encode()
        self._reply(r.status, r.getheaders(), data)

    do_GET = do_POST = do_DELETE = _forward

    def log_message(self, *a):
        pass


ThreadingHTTPServer(("127.0.0.1", listen), Proxy).serve_forever()
