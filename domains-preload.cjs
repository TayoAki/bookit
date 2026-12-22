// Test-only Node preload for domains-qa.sh. DNS questions about stores' addresses go to
// dns-stand-in.py, and a visit to one of those addresses to the Caddy of this test. The
// addresses are ones that nobody has. DOMAIN_VISITS lists where Relay went.
const fs = require("node:fs"),
  dns = require("node:dns/promises"),
  https = require("node:https"),
  { isIP } = require("node:net");
const caddy = { "203.0.113.10": 3256, "2001:db8:1::10": 3256 },
  { Resolver } = dns,
  { get } = https;
dns.Resolver = class extends Resolver {
  constructor(options) {
    super(options);
    this.setServers(["127.0.0.1:3253"]);
  }
};
https.get = (options, ...more) => {
  if (!isIP(options.host)) return get(options, ...more);
  fs.appendFileSync(
    process.env.DOMAIN_VISITS,
    options.host + " " + options.servername + "\n",
  );
  // Port 1 is closed: any other address has no answer.
  return get(
    { ...options, host: "127.0.0.1", port: caddy[options.host] || 1 },
    ...more,
  );
};
require("node:module").syncBuiltinESMExports();
