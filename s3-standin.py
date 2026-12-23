"""Local stand-in for S3, for tests only: it keeps objects in memory.

PUT, GET and DELETE on /<bucket>/<key> as Amazon S3 describes them: 200 with an ETag,
200 with the bytes or 404 NoSuchKey, and 204 also for what is not there. An unsigned
request gets 403. Uploads in parts work as well: the parts must come with their ETags and
checksums, in order.
Modes (POST /__mode {"mode": ...}):
  ok       - every request works
  down     - 503 SlowDown to every request
  cut      - the connection ends without an answer
  nosmall  - 503 only when the small copy ("-s") of a picture is sent
  missing  - 404 to every DELETE, what some other S3 services answer
  nopart   - 503 to every part of an upload after the first
"hold": true makes every PUT wait until "hold" is false again.
GET /__keys returns {key: [bytes, content type]}, GET /__log every request so far, and
GET /__open the uploads in parts that were neither finished nor given up.
usage: python3 -I s3-standin.py PORT
"""
import base64, hashlib, json, re, sys, threading, uuid, zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote

state = {"mode": "ok"}
kept, log, parted = {}, [], {}
free = threading.Event()
free.set()


def plain(body):
    """The bytes of an upload sent in signed chunks (aws-chunked)."""
    out = b""
    while body:
        size, _, body = body.partition(b"\r\n")
        size = int(size.split(b";")[0], 16)
        if not size:
            break
        out, body = out + body[:size], body[size + 2:]
    return out


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def answer(self, code, body=b"", kind="application/xml", **head):
        self.send_response(code)
        for k, v in {"Content-Type": kind, "Content-Length": str(len(body)), **head}.items():
            self.send_header(k, v)
        try:
            self.end_headers()
            self.wfile.write(body)
        except OSError:  # whoever asked is gone
            self.close_connection = True

    def fault(self, code, name):
        self.answer(code, f"<Error><Code>{name}</Code><Message>{name}</Message></Error>".encode())

    def serve(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if self.path.startswith("/__"):
            if self.path == "/__mode":
                state.update(json.loads(body))
                (free.clear if state.pop("hold", not free.is_set()) else free.set)()
            what = {k: [len(v), t] for k, (v, t) in kept.items()} if self.path == "/__keys" else log
            if self.path == "/__open":
                what = list(parted)
            return self.answer(200, json.dumps(what).encode(), "application/json")
        key, mode = unquote(self.path.split("?")[0]).removeprefix("/"), state["mode"]
        ask = {k: v[0] for k, v in parse_qs(self.path.partition("?")[2], keep_blank_values=True).items()}
        log.append([self.command, key])
        if self.command == "PUT":
            free.wait(120)
        if mode == "cut":
            self.close_connection = True
            return
        if mode == "down" or mode == "nosmall" and self.command == "PUT" and key.endswith("-s") or mode == "nopart" and int(ask.get("partNumber", 1)) > 1:
            return self.fault(503, "SlowDown")
        if not self.headers.get("Authorization", "").startswith("AWS4-HMAC-SHA256 "):
            return self.fault(403, "AccessDenied")
        data = plain(body) if "aws-chunked" in self.headers.get("Content-Encoding", "") else body
        if "uploads" in ask:
            id = uuid.uuid4().hex
            parted[id] = {}
            return self.answer(200, f"<InitiateMultipartUploadResult><Bucket>b</Bucket><Key>{key}</Key><UploadId>{id}</UploadId></InitiateMultipartUploadResult>".encode())
        if "uploadId" in ask:
            parts = parted.get(ask["uploadId"])
            if parts is None:
                return self.fault(404, "NoSuchUpload")
            if self.command == "DELETE":
                del parted[ask["uploadId"]]
                return self.answer(204)
            if self.command == "PUT":
                tag, crc = '"' + hashlib.md5(data).hexdigest() + '"', base64.b64encode(zlib.crc32(data).to_bytes(4, "big")).decode()
                parts[int(ask["partNumber"])] = data, tag, crc
                return self.answer(200, ETag=tag, **{"x-amz-checksum-crc32": crc})
            said = [(int(re.search(r"<PartNumber>(\d+)", v)[1]), re.search(r"<ETag>(.*?)</ETag>", v)[1].replace("&quot;", '"'), re.search(r"<ChecksumCRC32>(.*?)</ChecksumCRC32>", v)[1])
                    for v in re.findall(r"<Part>.*?</Part>", data.decode(), re.S)]
            if said != [(n, *parts[n][1:]) for n in sorted(parts)] or not said:
                return self.fault(400, "InvalidPart")
            kept[key] = b"".join(parts[n][0] for n in sorted(parts)), "binary/octet-stream"
            del parted[ask["uploadId"]]
            return self.answer(200, f"<CompleteMultipartUploadResult><Key>{key}</Key><ETag>x</ETag></CompleteMultipartUploadResult>".encode())
        if self.command == "PUT":
            kept[key] = data, self.headers.get("Content-Type", "")
            return self.answer(200, ETag='"' + hashlib.md5(data).hexdigest() + '"')
        if self.command == "DELETE" and mode != "missing":
            kept.pop(key, None)
            return self.answer(204)
        if self.command == "GET" and key in kept:
            return self.answer(200, *kept[key])
        self.fault(404, "NoSuchKey")

    do_GET = do_PUT = do_DELETE = do_POST = serve

    def log_message(self, *args):
        pass


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Handler).serve_forever()
