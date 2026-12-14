import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";

// Photos and avatars load from the bucket when a public bucket URL is set.
// The browser must be told that this host is allowed to show images.
const mediaHost = (() => {
  const url = (process.env.R2_PUBLIC_URL || "").trim();
  if (!url) return "";
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
})();

// Development needs unsafe-eval; production does not.
const scriptSrc = isProduction
  ? "script-src 'self' 'unsafe-inline'"
  : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pg"],
  experimental: {
    serverActions: { bodySizeLimit: "8mb" },
  },
  poweredByHeader: false,
  async headers() {
    const headers = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      {
        key: "Content-Security-Policy",
        value: `default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; img-src 'self' data: blob:${mediaHost ? ` ${mediaHost}` : ""}; style-src 'self' 'unsafe-inline'; ${scriptSrc}; font-src 'self' data:`,
      },
    ];
    // HSTS tells browsers to use HTTPS only. Production only, so local
    // HTTP development is not affected.
    if (isProduction) {
      headers.push({
        key: "Strict-Transport-Security",
        value: "max-age=31536000; includeSubDomains",
      });
    }
    return [{ source: "/(.*)", headers }];
  },
};

export default nextConfig;
