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
    ];
  },
};
