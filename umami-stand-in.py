# A small Umami for tests: the calls that Relay makes, answered the way Umami 3.5.1 does. A
# visitor is an address and a browser, bots do not count, and an unknown website is an error
# inside a good answer. POST /__set changes how it behaves:
#   mode: ok, down (500), hang (never answers), drop (does the work, then hangs up),
#         page (a proxy's web page instead of an answer)
#   anew: true forgets every website and visit, as a new Umami would
# GET /__calls says what was asked, GET /__visits what was recorded.
#   python3 umami-stand-in.py 3252
import json, re, sys, threading, time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit
from zoneinfo import ZoneInfo

KEY = 'umami_test_key'
lock = threading.Lock()
state = {'mode': 'ok'}
sites, visits, calls = {}, [], []
BOT = re.compile(r'bot|crawl|spider|curl|python', re.I)


def device(agent):
    return 'tablet' if 'iPad' in agent else 'mobile' if re.search('iPhone|Android', agent) else 'desktop'


def record(payload):
    if payload.get('website') not in sites: return {'message': 'Website not found.'}
    if BOT.search(payload.get('userAgent', '')): return None
    link = urlsplit(payload['url'])
    source = parse_qs(link.query).get('utm_source', [''])[0]
    came = urlsplit(payload.get('referrer') or '').hostname or ''
    visits.append({'site': payload['website'], 'who': payload.get('ip', '') + ' ' + payload.get('userAgent', ''),
                   'at': float(payload.get('timestamp') or time.time()), 'path': link.path, 'event': payload.get('name'),
                   'from': re.sub(r'^www\.', '', came), 'source': source,
                   'device': device(payload.get('userAgent', '')), 'payload': payload})


def people(rows, key=None):
    if not key: return len({v['who'] for v in rows})
    names = {}
    for v in rows:
        if v[key]: names.setdefault(v[key], set()).add(v['who'])
    return [{'x': k, 'y': len(who)} for k, who in sorted(names.items(), key=lambda v: (-len(v[1]), v[0]))]


class Umami(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def say(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def handle_any(self):
        link = urlsplit(self.path)
        body = self.rfile.read(int(self.headers.get('Content-Length') or 0))
        if link.path == '/__set':
            with lock:
                change = json.loads(body)
                state.update({k: v for k, v in change.items() if k == 'mode'})
                if change.get('anew'): sites.clear(), visits.clear()
                if change.get('clear'): calls.clear()
            return self.say(200, state)
        if link.path == '/__calls': return self.say(200, calls)
        if link.path == '/__visits': return self.say(200, {'sites': sites, 'visits': visits})
        with lock:
            mode = state['mode']
            calls.append({'method': self.command, 'path': link.path, 'at': time.time(),
                          'body': json.loads(body) if body else None})
        if mode == 'down': return self.say(500, {'error': {'message': 'Internal error'}})
        if mode == 'page':
            self.send_response(200); self.send_header('Content-Length', '4'); self.end_headers()
            return self.wfile.write(b'<p/>')
        if mode == 'hang': time.sleep(30); return
        with lock: code, answer = self.answer(link, body)
        if mode == 'drop': return self.connection.close()
        self.say(code, answer)

    do_GET = do_POST = do_DELETE = handle_any

    def answer(self, link, body):
        if link.path == '/api/batch':
            errors = [{'index': i, 'response': bad} for i, v in enumerate(json.loads(body)) if (bad := record(v['payload']))]
            return 200, {'size': len(json.loads(body)), 'errors': len(errors), 'details': errors}
        if self.headers.get('Authorization') != 'Bearer ' + KEY: return 401, {'error': {'message': 'Unauthorized'}}
        if link.path == '/api/websites' and self.command == 'POST':
            v = json.loads(body)
            if v['id'] in sites: return 400, {'error': {'message': 'ID already in use.'}}
            sites[v['id']] = v
            return 200, v
        id, _, what = link.path.removeprefix('/api/websites/').partition('/')
        # As the real one does for its admin: 500 for deleting what is not there, null for
        # asking about it, and nobody in its numbers.
        if self.command == 'DELETE':
            if id not in sites: return 500, {'error': {'message': 'Internal error'}}
            sites.pop(id)
            visits[:] = [v for v in visits if v['site'] != id]
            return 200, {'ok': True}
        if not what: return 200, sites.get(id)
        q = {k: v[0] for k, v in parse_qs(link.query).items()}
        mine = [v for v in visits if v['site'] == id]
        if what == 'active': return 200, {'visitors': people([v for v in mine if v['at'] > time.time() - 300])}
        a, b = int(q['startAt']) / 1000, int(q['endAt']) / 1000
        now = [v for v in mine if a <= v['at'] <= b]
        seen = [v for v in now if not v['event']]
        if what == 'stats':
            length, past = b - a, min(b, time.time()) - a
            before = [v for v in mine if a - length <= v['at'] <= a - length + past]
            return 200, {'pageviews': len(seen), 'visitors': people(now), 'visits': people(now),
                         'comparison': {'visitors': people(before)}}
        if what == 'events/stats':
            rows = [v for v in now if v['event'] == q.get('event')]
            return 200, {'data': {'events': len(rows), 'visitors': people(rows)}}
        if what == 'metrics':
            key = {'path': 'path', 'referrer': 'from', 'utmSource': 'source', 'device': 'device'}[q['type']]
            return 200, people(seen, key)[:int(q['limit'])]
        if what == 'pageviews':
            zone, days = ZoneInfo(q['timezone']), {}
            for v in seen: days.setdefault(datetime.fromtimestamp(v['at'], timezone.utc).astimezone(zone).date().isoformat(), set()).add(v['who'])
            rows = [{'x': k + 'T00:00:00Z', 'y': len(who)} for k, who in sorted(days.items())]
            return 200, {'pageviews': rows, 'sessions': rows}
        return 404, {'error': {'message': 'Not found'}}


# Relay asks a dozen things at once.
ThreadingHTTPServer.request_queue_size = 200
ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1])), Umami).serve_forever()
