# A small DNS server for tests: answers from a JSON file, read again for every question.
# usage: dns-stand-in.py <port> <file>
# {"example.com": {"SOA": ["ns.example.com"], "NS": ["ns.example.com"], "A": ["203.0.113.9"]},
#  "rent.example.com": {"CNAME": ["stores.relay.example"]}, "down.example.com": "fail"}
# A name that is not there gets NXDOMAIN, a type that is not there an empty answer, "fail" SERVFAIL.
import ipaddress, json, socket, struct, sys

types = {"A": 1, "NS": 2, "CNAME": 5, "SOA": 6, "TXT": 16, "AAAA": 28, "CAA": 257}


def name(v):
    return b"".join(bytes([len(p)]) + p.encode() for p in v.split(".") if p) + b"\0"


def data(kind, v):
    if kind in ("A", "AAAA"):
        return ipaddress.ip_address(v).packed
    if kind in ("NS", "CNAME"):
        return name(v)
    if kind == "SOA":
        return name(v) + name("hostmaster." + v) + struct.pack(">5I", 1, 3600, 600, 86400, 60)
    if kind == "TXT":  # Long values come in pieces of 255.
        raw = v.encode()
        return b"".join(bytes([len(p)]) + p for p in (raw[i : i + 255] for i in range(0, max(1, len(raw)), 255)))
    tag, value = v.split(" ", 1)
    return bytes([0, len(tag)]) + tag.encode() + value.encode()


def answer(query, zones):
    at, labels = 12, []
    while query[at]:
        labels.append(query[at + 1 : at + 1 + query[at]].decode().lower())
        at += query[at] + 1
    asked, kind = ".".join(labels), struct.unpack(">H", query[at + 1 : at + 3])[0]
    records, code, here = [], 0, asked
    for _ in range(9):
        known = zones.get(here)
        if known == "fail":
            code, records = 2, []
        elif known is None:
            code = 0 if any(z.endswith("." + here) for z in zones) else 3
        elif kind != types["CNAME"] and "CNAME" in known:
            records.append((here, "CNAME", known["CNAME"][0]))
            here = known["CNAME"][0]
            continue
        else:
            records += [(here, k, v) for k, n in types.items() if n == kind for v in known.get(k, [])]
        break
    body = b"".join(name(n) + struct.pack(">HHI", types[k], 1, 60) + struct.pack(">H", len(d)) + d for n, k, v in records for d in [data(k, v)])
    return query[:2] + struct.pack(">HHHHH", 0x8180 | code, 1, len(records), 0, 0) + query[12 : at + 5] + body


if __name__ == "__main__":
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.bind(("127.0.0.1", int(sys.argv[1])))
    while True:
        query, who = s.recvfrom(2000)
        try:
            with open(sys.argv[2]) as f:
                s.sendto(answer(query, json.load(f)), who)
        except Exception as e:
            print("dns-stand-in", type(e).__name__, e, file=sys.stderr)
