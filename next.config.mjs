export default {
  devIndicators: false,
  agentRules: false,
  poweredByHeader: false,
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
        source: "/:area(console|recover|balance|unsubscribe)/:path*",
        headers: [{ key: "X-Frame-Options", value: "DENY" }],
      },
      {
        source: "/",
        missing: [{ type: "query", key: "store" }],
        headers: [{ key: "X-Frame-Options", value: "DENY" }],
      },
    ];
  },
};
