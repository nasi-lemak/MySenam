import type { NextConfig } from "next";
import { PRIVATE_PAGE_SOURCE, privatePageHeaders, securityHeaders, STAFF_CAMERA_SOURCE, staffCameraHeaders } from "./src/lib/security-headers";
import { DEFERRED_DICTIONARY, deferDictionaries } from "./src/lib/dictionary-split";

const nextConfig: NextConfig = {
  // Loaded from node_modules at run time rather than bundled: PGlite finds its
  // WebAssembly and data files beside its own module, and pg has optional
  // native parts a bundler would try, and fail, to resolve.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // Content security policy, framing, HSTS and the rest (lib/security-headers.ts).
  async headers() {
    // The staff dashboard alone may use the camera, to scan a customer's QR code; My Booking is never cached and sends
    // no referrer (the later entry wins for its header).
    return [
      { source: "/:path*", headers: securityHeaders() },
      { source: STAFF_CAMERA_SOURCE, headers: staffCameraHeaders() },
      { source: PRIVATE_PAGE_SOURCE, headers: privatePageHeaders() },
      { source: "/plan/:id", headers: privatePageHeaders() },
      { source: "/my-plans", headers: privatePageHeaders() },
      { source: "/make-it-happen", headers: privatePageHeaders() },
    ];
  },
  // Every dictionary but English leaves the browser's shared bundle, fetched by the page that needs one (lib/dictionary-split.ts).
  webpack(config, { isServer, webpack }) {
    if (!isServer) config.plugins.push(new webpack.NormalModuleReplacementPlugin(DEFERRED_DICTIONARY, deferDictionaries));
    return config;
  },
};

export default nextConfig;
