// Test-only Node preload: DNS questions about stores' domains go to dns-stand-in.py, at the
// address in DNS_STAND_IN.
const dns = require("node:dns/promises"),
  { Resolver } = dns;
dns.Resolver = class extends Resolver {
  constructor(options) {
    super(options);
    this.setServers([process.env.DNS_STAND_IN]);
  }
};
require("node:module").syncBuiltinESMExports();
