"""Email regression test: runs the real worker (server/worker.mjs --once) in hosted-style
mode (HTTPS origin, RESEND_API_KEY, RELAY_FROM) with resend-preload.cjs, which sends
Resend calls to resend-recorder.py on :3199 and blocks every other external fetch, so no
real email can leave. Checks message shape, and that broken email shows up in /health
and does not stop the worker. Run through payments-qa.sh (needs the app on :3188).
"""
import json, os, subprocess, sys, time, urllib.error, urllib.request, uuid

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

# ------------------------------------------------------------------ Resend is down for hours
of = lambda tag, what: sql(f"select {what} from jobs where id like '{tag}{RUN}-%'")
soon = lambda tag: sql(f"update jobs set due=now()-interval '1 minute' where id like '{tag}{RUN}-%' and sent is null")
sql("update jobs set sent=now() where sent is null; delete from failed_hooks; delete from alert_log")
rec("/__mode", {"mode": "out", "reset": True})
queue("hours", 24)
worker()
check("while Resend is down a round tries a few and leaves the rest alone", of("hours", "sum(tries)") == "20", of("hours", "sum(tries)"))
for _ in range(9):
    soon("hours")
    sql(f"update jobs set tries=least(tries+3,5) where id like 'hours{RUN}-%'")
    worker()
check("they are never given up for that", of("hours", "count(*) filter(where sent is null and tries between 1 and 5)") == "24", of("hours", "string_agg(tries::text,',')"))
check("and the next try is never far", of("hours", "max(due)<now()+interval '16 minutes'") == "t", of("hours", "max(due)-now()"))
status, body = health()
check("a short outage raises no alarm", status == 200, (status, body))
sql(f"update jobs set created=now()-interval '40 minutes' where id like 'hours{RUN}-%'; update heartbeat set at=now()-interval '40 minutes' where id=2")
status, body = health()
check("/health says so after half an hour", status == 503 and body.get("email") == "failing", (status, body))
rec("/__mode", {"mode": "ok", "reset": True})
soon("hours")
worker()
check("and all of them leave when Resend is back", len(ours("hours")) == 24 and health()[0] == 200, (len(ours("hours")), health()))

rec("/__mode", {"mode": "out", "reset": True})
queue("old", 2)
sql(f"update jobs set created=now()-interval '8 days',tries=5,due=now()-interval '1 minute' where id like 'old{RUN}-%'")
worker()
worker()
check("after a week Relay stops trying", of("old", "count(*)") == "0", of("old", "count(*)"))

# ------------------------------------------------------------------ Whose email goes first
def store(name):
    return sql(f"insert into spaces(slug,data) values('{name}{RUN}','{{\"settings\":{{\"name\":\"{name}\"}}}}') returning id").splitlines()[0]


def letters(space, tag, kind, n, ago, more="tries", value="0"):
    sql(f"insert into jobs(id,space,recipient,subject,body,kind,state,due,{more}) select '{tag}{RUN}-'||g,'{space}','{tag}{RUN}'||g||'@example.com','{tag}','x','{kind}','queued',now()-interval '{ago} minutes'+g*interval '1 second',{value} from generate_series(1,{n}) g")


sql("update jobs set sent=now() where sent is null")
rec("/__mode", {"mode": "ok", "reset": True})
busy, quiet = store("busy"), store("quiet")
letters(busy, "remind", "back", 60, 120)
letters(busy, "sure", "reserved", 30, 60)
letters(quiet, "wait", "reserved", 2, 5)
code, out = worker()
went = [m["subject"] for m in rec("/__sent")]
check("a store's two confirmations do not wait for another's thirty", set(went[:4]) == {"sure", "wait"} and went[:4].count("wait") == 2, went[:8])
check("nor for its sixty reminders, which go last", went[:32].count("remind") == 0 and went.count("remind") == 60, went)

rec("/__mode", {"mode": "slow", "reset": True})
letters(busy, "slow", "reserved", 50, 5)
began = time.time()
code, out = worker()
check("a Resend that takes a second for each gets several at once", len(ours("slow")) == 50 and time.time() - began < 40, (len(ours("slow")), time.time() - began))

rec("/__mode", {"mode": "ok", "reset": True})
sql(f"""update spaces set data=data||jsonb_build_object('people','[{{"id":1,"name":"Dana"}}]'::jsonb,'orders',jsonb_build_array(jsonb_build_object('id',1,'c',1,'status','Reserved','lines','[]'::jsonb,'payments','[]'::jsonb,
          'paid',0,'start',(now()-interval '4 hours')::date,'end',(now()+interval '20 hours')::date))) where id='{quiet}'""")
letters(quiet, "yesterday", "tomorrow", 1, 5, "tries,created,booking", "2,now()-interval '26 hours',1")
letters(quiet, "stillgood", "reserved", 1, 5, "tries,created", "2,now()-interval '26 hours'")
sql(f"insert into jobs(id,recipient,subject,body,tries,created) values('reset{RUN}-1','reset{RUN}@example.com','Reset your password','https://relay.example/#key=x',3,now()-interval '26 hours')")
rec("/__mode", {"mode": "out"})
sql(f"update jobs set due=now()+interval '1 hour' where id='reset{RUN}-1'")
worker()
rec("/__mode", {"mode": "ok"})
soon("stillgood")
worker()
check("a reminder for a day that is over is not sent", not ours("yesterday") and of("yesterday", "state||': '||detail") == "blocked: It could not go out on its day.", of("yesterday", "state||': '||detail"))
check("a confirmation is, however late", len(ours("stillgood")) == 1, rec("/__sent"))
check("and a password link that ran out long ago is forgotten", of("reset", "count(*)") == "0", of("reset", "count(*)"))
sql(f"delete from jobs where space in ('{busy}','{quiet}'); delete from orders where space='{quiet}'; delete from customers where space='{quiet}'; delete from spaces where id in ('{busy}','{quiet}')")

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
