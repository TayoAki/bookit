const cardPolicy = [
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "default-src 'self'",
  "img-src 'self' data: https:",
  "script-src 'self' 'unsafe-inline' https://web.squarecdn.com https://sandbox.web.squarecdn.com",
  "style-src 'self' 'unsafe-inline' https://web.squarecdn.com https://sandbox.web.squarecdn.com",
  "frame-src https:",
  "form-action 'self' https:",
  "connect-src 'self' https://web.squarecdn.com https://sandbox.web.squarecdn.com https://pci-connect.squareup.com https://pci-connect.squareupsandbox.com https://o160250.ingest.sentry.io",
  "font-src 'self' https://cash-f.squarecdn.com https://square-fonts-production-f.squarecdn.com https://d1g145x70srn7h.cloudfront.net",
].join("; ");
export default {
  devIndicators: false,
  agentRules: false,
  poweredByHeader: false,
  // Otherwise Next writes 127.0.0.1 as localhost in what proxy.js answers, takes the store's
  // front page for one of another server and asks for it over the network.
  skipProxyUrlNormalize: true,
  // proxy.js adds one more: the staff app at "/" may not be framed either.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Content-Security-Policy",
            value: "base-uri 'self'; object-src 'none'; form-action 'self'",
          },
        ],
      },
      {
        // After the rule for every page: the last one that fits wins.
        source: "/files",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "sandbox; default-src 'none'",
          },
        ],
      },
      {
        source: "/:area(console|recover|balance|unsubscribe)/:path*",
        headers: [{ key: "X-Frame-Options", value: "DENY" }],
      },
      {
        // The page with Square's card field (app/pay/card). The bank's own question to whoever pays
        // comes in a frame from an address of that bank, which nobody can list. Both of Square's
        // sides stand here, because this is fixed when Relay is built. Without a referrer a browser
        // calls the sender of a form "null", which a bank may refuse, so this page says its origin.
        // Which payment it is stands behind the # of its address and is never sent.
        source: "/pay/card",
        headers: [
          { key: "Referrer-Policy", value: "strict-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: cardPolicy },
        ],
      },
    ];
  },
};
