"""Set up a fresh local SignuDoc install for Relay's agreement tests, through SignuDoc's
own endpoints: first-run setup (organization and administrator), a write API key, the
Relay storefront as an allowed embedded-signing site, and a webhook to Relay.

Prints one JSON line: {"apiKey", "webhookSecret", "webhookId"}. Test use only; the
administrator is platform@relay.example with the password below.
usage: python3 -I signudoc-setup.py SIGNUDOC_URL RELAY_ORIGIN
"""
import json, sys

import requests

base, relay = sys.argv[1].rstrip("/"), sys.argv[2].rstrip("/")
s = requests.Session()
s.headers.update({"Origin": base, "Content-Type": "application/json"})


def post(path, body, ok=(200, 201)):
    r = s.post(base + path, data=json.dumps(body))
    if r.status_code not in ok:
        sys.exit(f"{path}: {r.status_code} {r.text[:300]}")
    return r.json() if r.text else {}


post("/api/setup", {
    "organizationName": "Relay",
    "supportAddress": "support@relay.example",
    "fullName": "Relay Platform",
    "email": "platform@relay.example",
    "password": "relay test platform password 42",
})
key = post("/api/admin/api-keys", {"name": "Relay", "scope": "write", "expiresInDays": None})
post("/api/admin/embed-origins", {"origin": relay})
hook = post("/api/admin/webhooks", {
    "url": relay + "/sign-hook",
    "description": "Relay rental agreements",
    "events": ["signer.viewed", "signer.signed", "envelope.completed", "envelope.declined",
               "envelope.voided", "envelope.expired"],
})
print(json.dumps({"apiKey": key["key"], "webhookSecret": hook["secret"], "webhookId": hook["endpoint"]["id"]}))
