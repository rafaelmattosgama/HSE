import createNextIntlPlugin from "next-intl/plugin";
import type { NextConfig } from "next";
import { execSync } from "node:child_process";
import { resolvePublicBuildInfo } from "./lib/build-info";
import { contentSecurityPolicy, securityHeaders } from "./lib/security-headers";

const withNextIntl = createNextIntlPlugin("./lib/i18n/request.ts");

function resolveGitCommit() {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim() || undefined;
  } catch {
    return undefined;
  }
}

const publicBuildInfo = resolvePublicBuildInfo({
  appEnvironment: process.env.APP_ENV,
  deployVersion: process.env.DEPLOY_VERSION,
  gitCommit:
    process.env.NEXT_PUBLIC_BUILD_COMMIT
    ?? process.env.NEXT_PUBLIC_GIT_COMMIT
    ?? process.env.GIT_COMMIT
    ?? process.env.VERCEL_GIT_COMMIT_SHA,
  resolveGitCommit,
  warn: console.warn,
});

const sameOriginPdfHeaders = securityHeaders.map((header) => {
  if (header.key === "X-Frame-Options") {
    return { ...header, value: "SAMEORIGIN" };
  }
  if (header.key === "Content-Security-Policy") {
    return { ...header, value: contentSecurityPolicy.replace("frame-ancestors 'none'", "frame-ancestors 'self'") };
  }
  return header;
});

const nextConfig: NextConfig = {
  // npm run dev:demo builds into .next-demo so it can run next to npm run dev / dev:all.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  serverExternalPackages: ["pdfkit"],
  experimental: {
    // Requests forwarded to the demo instance: the largest upload (50 MB, SMAT and incident-knowledge
    // batches) and long calls. tests/unit/proxy-body-size.test.ts checks it against the upload limits.
    proxyClientMaxBodySize: "60mb",
    proxyTimeout: 120_000,
  },
  env: {
    NEXT_PUBLIC_LOGIN_BUILD_INFO: JSON.stringify(publicBuildInfo),
  },
  async headers() {
    return [
      {
        source: "/((?!api/plants/[^/]+/incident-knowledge/[^/]+/file).*)",
        headers: [...securityHeaders],
      },
      {
        source: "/api/plants/:plantCode/incident-knowledge/:documentId/file",
        headers: sameOriginPdfHeaders,
      },
    ];
  },
  webpack(config, { isServer }) {
    if (isServer) {
      config.externals = config.externals ?? [];
      config.externals.push({ pdfkit: "commonjs pdfkit" });
    }
    return config;
  },
};

export default withNextIntl(nextConfig);
