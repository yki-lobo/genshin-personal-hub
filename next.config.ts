import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["genshin-db", "firebase-admin"],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "gi.yatta.moe",
        pathname: "/assets/UI/**",
      },
      {
        protocol: "https",
        hostname: "enka.network",
        pathname: "/ui/**",
      },
    ],
  },
};

export default nextConfig;
