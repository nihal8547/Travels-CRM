import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Small self-contained server build, used by the Docker image.
  output: "standalone",
  // Keep these as real packages (not bundled) so the scripts/ in the Docker image can use them too.
  serverExternalPackages: ["pg", "bcryptjs"],
  // Fonts for PDFs (Latin and Arabic) are read from disk at run time.
  outputFileTracingIncludes: { "/files/**": ["./assets/fonts/**"], "/api/**": ["./assets/fonts/**"] },
  experimental: {
    // Document uploads are limited to 8 MB in the app; this leaves room for the form fields.
    serverActions: { bodySizeLimit: "9mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
