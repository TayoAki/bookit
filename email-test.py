"""Email regression test: runs the real worker (server/worker.mjs --once) in hosted-style
mode (HTTPS origin, RESEND_API_KEY, RELAY_FROM) with resend-preload.cjs, which sends
Resend calls to resend-recorder.py on :3199 and blocks every other external fetch, so no
real email can leave. Checks message shape, and that broken email shows up in /health
and does not stop the worker. Run through payments-qa.sh (needs the app on :3188).
"""
import json, os, subprocess, sys, urllib.error, urllib.request, uuid

exec(open("qa_helpers.py").read().split("a=new();")[0])  # sql() and friends, as safe.py does
REC, APP = "http://127.0.0.1:3199", "http://127.0.0.1:3188"
FROM = "Relay <noreply@relay.example>"
RUN = uuid.uuid4().hex[:6]  # tags this run's emails
hosted = {k: v for k, v in os.environ.items() if k not in ("RELAY_BACKUPS", "RELAY_BACKUP_BUCKET")}
hosted.update(RELAY_ORIGIN="https://relay.example", RESEND_API_KEY="re_test_123", RELAY_FROM=FROM,
              RELAY_ALERT_EMAIL="ops@example.com", NODE_OPTIONS="--require=" + os.path.abspath("resend-preload.cjs"))
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:300]))


def rec(path, body=None):
    req = urllib.request.Request(REC + path, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(req).read())


def worker():
    p = subprocess.run(["node", "server/worker.mjs", "--once"], env=hosted, capture_output=True, text=True, timeout=180)
    return p.returncode, (p.stdout + p.stderr)[-300:]


def health():
    try:
        r = urllib.request.urlopen(APP + "/health")
        return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def queue(tag, n=1):
    for i in range(n):
        sql(f"insert into jobs(id,space,recipient,subject,body) values('{tag}{RUN}-{uuid.uuid4().hex[:8]}',null,"
            f"'{tag}{RUN}{i}@example.com','{tag} {i}','Open https://relay.example/#key=abc')")


def ours(tag):
    return [m for m in rec("/__sent") if m["to"][0].startswith(tag + RUN)]


# Start from a clean queue: earlier test runs leave unsent local-mode mail behind.
sql("update jobs set sent=now() where sent is null")
sql("delete from failed_hooks; delete from alert_log; delete from heartbeat where id in (2,3)")

# ------------------------------------------------------------------ Normal delivery
rec("/__mode", {"mode": "ok", "reset": True})
queue("shape", 3)
code, out = worker()
sent = ours("shape")
check("worker cycle completes", code == 0, out)
check("queued emails sent", len(sent) == 3, sent)
check("message shape: from, one-address to list, text, idempotency key",
      all(m["from"] == FROM and isinstance(m["to"], list) and len(m["to"]) == 1 and m.get("text")
          and m["key"] for m in sent), sent)
check("sent rows marked and bodies cleared",
      sql(f"select count(*) from jobs where id like 'shape{RUN}-%' and (sent is null or body<>'')") == "0")
status, body = health()
check("/health healthy after successful sends", status == 200 and body.get("email") == "ok", (status, body))

# ------------------------------------------------------------------ Sender or key rejected
rec("/__mode", {"mode": "reject", "reset": True})
sql("insert into failed_hooks values('test-hook','Rental payments',now())")  # makes the worker send an operator alert
queue("rejected", 2)
code, out = worker()
check("failed operator alert does not stop the worker cycle", code == 0, out)
check("other emails still attempted in that cycle",
      sql(f"select count(*) from jobs where id like 'rejected{RUN}-%' and tries=1") == "2",
      sql(f"select string_agg(tries::text, ',') from jobs where id like 'rejected{RUN}-%'"))
status, body = health()
check("/health unhealthy while Resend rejects the sender", status == 503 and body.get("email") == "rejected", (status, body))
sql("delete from failed_hooks")

rec("/__mode", {"mode": "ok", "reset": True})
worker()  # sender fixed and worker restarted; the retries are not due yet, so nothing is sent
status, body = health()
check("/health recovers after the fix and a worker restart, with no new email", status == 200 and body.get("email") == "ok",
      (status, body))
sql(f"update jobs set due=now() where id like 'rejected{RUN}-%' and sent is null")
worker()
check("held-back emails delivered once due", len(ours("rejected")) == 2, rec("/__sent"))

# ------------------------------------------------------------------ Webhooks anybody can send
def alerts():
    return [m["text"] for m in rec("/__sent") if m["to"] == ["ops@example.com"]]


rec("/__mode", {"mode": "ok", "reset": True})
sql("delete from alert_log; insert into failed_hooks values('strange','Agreements, wrong signature',now())")
worker()
worker()
sql("update alert_log set id=regexp_replace(id,'T[0-9]+$','T99')")  # an hour later
worker()
told = alerts()
check("a wrong signature is one alert a day, with its own words", len(told) == 1 and "wrong signature" in told[0] and "Check webhook" not in told[0], told)
sql("insert into failed_hooks values('genuine','Agreements',now())")
worker()
told = alerts()
check("and hides no real failure", len(told) == 2 and "Check webhook or email failures" in told[1], told)
sql("delete from failed_hooks; delete from alert_log")

# ------------------------------------------------------------------ Message refused on every try (e.g. malformed RELAY_FROM)
rec("/__mode", {"mode": "invalid", "reset": True})
sql("update heartbeat set at=now()-interval '2 days' where id=2")  # nothing accepted for two days
queue("invalid", 1)
for attempt in range(6):
    worker()
    sql(f"update jobs set due=now() where id like 'invalid{RUN}-%' and sent is null and tries<6")
status, body = health()
check("/health unhealthy when emails are given up and none were accepted for a day",
      status == 503 and body.get("email") == "failing", (status, body))
rec("/__mode", {"mode": "ok", "reset": True})
queue("after", 1)
worker()
status, body = health()
check("/health recovers once an email is accepted again", status == 200 and body.get("email") == "ok", (status, body))

# ------------------------------------------------------------------ Hosted without email configured
probe = ("import('./app/health/route.js').then(m => m.GET()).then(async r => "
         "console.log(JSON.stringify({status: r.status, body: await r.json()})))")
unconfigured = {k: v for k, v in hosted.items() if k not in ("RESEND_API_KEY", "RELAY_FROM")}
out = subprocess.run(["node", "--input-type=module", "-e", probe], env=unconfigured, capture_output=True, text=True, timeout=60)
try:
    r = json.loads(out.stdout.strip().splitlines()[-1])
except (ValueError, IndexError):
    r = {"status": None, "body": out.stderr[-200:]}
check("/health unhealthy on a hosted site with email not configured",
      r["status"] == 503 and r["body"].get("email") == "not configured", r)

passed = sum(results)
print(f"\n{passed}/{len(results)} email checks passed")
sys.exit(0 if passed == len(results) else 1)
