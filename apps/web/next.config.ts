import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The guest page reads the database on each request.
  cacheComponents: false,
  agentRules: false,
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
