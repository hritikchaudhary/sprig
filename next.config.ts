import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingIncludes: {
    "/*": ["node_modules/sharp/**/*"],
  },
  // Keep these out of the server bundle and require them from node_modules at
  // runtime — Next's file tracing then copies each package AND its dependency
  // closure into `.next/standalone/node_modules`. `web-push` in particular is
  // only reached via the scheduler (instrumentation) and uses dynamic requires,
  // so without this it is dropped from the standalone output and the push send
  // path throws "Cannot find module 'web-push'" at runtime.
  serverExternalPackages: ["pg", "web-push"],
  experimental: {
    // File actions include a 10 MiB photo plus multipart overhead.
    proxyClientMaxBodySize: "16mb",
    serverActions: {
      bodySizeLimit: "16mb",
    },
  },
  images: {
    formats: ["image/webp"],
    minimumCacheTTL: 60 * 60 * 24 * 365,
  },
  async headers() {
    return [
      {
        source: "/api/import",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
          },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
      {
        // Apply baseline security headers to every route.
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            // Camera is allowed (self) for plant photos; mic + geolocation off.
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(), geolocation=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
