import { fileURLToPath } from "node:url";
import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import { parsePublicEnv } from "./src/env.ts";

const { NEXT_PUBLIC_APP_URL: publicUrl } = parsePublicEnv(process.env);

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  ...(publicUrl.startsWith("https:") ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
];

const config: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  // Code that picks its own file names makes the build collect the whole folder. These must never travel with a deployment
  outputFileTracingExcludes: { "/**": ["./.env*", "./test/**", "./e2e/**", "./test-results/**"] },
  // Read from disk while running, so the build cannot see them. Ads are drawn and films joined in background jobs, and after a text change on an ad's page
  outputFileTracingIncludes: {
    "/**": ["../../packages/renderer/src/fonts/*.ttf"],
    "/{api/inngest,campaigns,ads}{,/**}": ["../../node_modules/.pnpm/ffmpeg-static@*/node_modules/ffmpeg-static/ffmpeg*"],
  },
  turbopack: { root: fileURLToPath(new URL("../..", import.meta.url)) },
  transpilePackages: ["@marketone/core", "@marketone/integrations", "@marketone/connectors", "@marketone/renderer", "@marketone/simulator", "@marketone/ui"],
  // Each of these is also a dependency of this app, because pnpm hides the renderer's own packages from it
  serverExternalPackages: ["sharp", "@resvg/resvg-js", "ffmpeg-static", "fontkit", "satori"],
  poweredByHeader: false,
  agentRules: false,
  // It would sit on top of the account menu. Errors still show
  devIndicators: false,
  experimental: { agentUpgrade: false, serverActions: { bodySizeLimit: "2mb" } },
  // Content-Security-Policy is set in src/proxy.ts, because it carries a fresh nonce per request
  headers: async () => [
    { source: "/:path*", headers: securityHeaders },
    { source: "/api/:path*", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'" }] },
  ],
};

export default process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN ? withSentryConfig(config, { silent: true, telemetry: false, tunnelRoute: "/monitoring" }) : config;
