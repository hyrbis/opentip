import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The guest page reads the database on each request.
  cacheComponents: false,
  agentRules: false,
  // Dev only: lets a tunnel (phone testing) load dev chunks and HMR.
  allowedDevOrigins: ["*.trycloudflare.com", "*.ngrok-free.app"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
