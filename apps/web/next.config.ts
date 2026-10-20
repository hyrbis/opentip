import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The guest page reads the database on each request.
  cacheComponents: false,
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
