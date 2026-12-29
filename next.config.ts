import type { NextConfig } from "next";
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseOrigin = supabaseUrl ? new URL(supabaseUrl).origin : "";
const letterOrigin = process.env.NEXT_PUBLIC_WEB3FORMS_ACCESS_KEY
  ? "https://api.web3forms.com"
  : "";
const dev = process.env.NODE_ENV === "development";
// PostHog is proxied through /ingest, so the CSP below needs no third-party host.
const posthogHost = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim().replace(
  /\/+$/,
  "",
);
const posthogAssetHost = posthogHost?.replace(
  ".i.posthog.com",
  "-assets.i.posthog.com",
);
// Next inlines bootstrap scripts; nonces would force dynamic rendering and break the
// tagged published-content cache, so scripts allow 'unsafe-inline' but no third-party hosts.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabaseOrigin}`,
  "font-src 'self'",
  `connect-src 'self' ${supabaseOrigin} ${letterOrigin}`,
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  `form-action 'self' ${supabaseOrigin} https://accounts.google.com`,
  ...(process.env.VERCEL === "1" ? ["upgrade-insecure-requests"] : []),
]
  .map((directive) => directive.replace(/\s+/g, " ").trim())
  .join("; ");
const config: NextConfig = {
  images: {
    remotePatterns: supabaseUrl
      ? [
          {
            protocol: "https",
            hostname: new URL(supabaseUrl).hostname,
            pathname: "/storage/v1/object/public/portfolio-public/**",
            search: "",
          },
        ]
      : [],
    formats: ["image/webp"],
    qualities: [65],
  },
  // PostHog API paths end in a slash, so Next's own slash redirect is off and
  // redirects() restores it for every other path. Keep the parameter required (+):
  // with an optional one (*), Vercel sends /about/ to /about/ in an endless loop.
  skipTrailingSlashRedirect: true,
  async redirects() {
    return [
      {
        source: "/:path((?!ingest/)[^/]+)+/",
        destination: "/:path+",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    if (!posthogHost) return [];
    return [
      {
        source: "/ingest/static/:path*",
        destination: `${posthogAssetHost}/static/:path*`,
      },
      {
        source: "/ingest/array/:path*",
        destination: `${posthogAssetHost}/array/:path*`,
      },
      { source: "/ingest/:path*", destination: `${posthogHost}/:path*` },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          {
            key: "Permissions-Policy",
            value:
              "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
          },
        ],
      },
      ...(process.env.VERCEL_ENV === "preview"
        ? [
            {
              source: "/:path*",
              headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
            },
          ]
        : []),
    ];
  },
};
export default config;
