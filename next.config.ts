import type { NextConfig } from "next";

function buildAllowedDevOrigins(): string[] {
  const origins = new Set<string>([
    "**.run.app",
    "*.run.app",
    "aistudio.google.com",
    "**.aistudio.google.com",
    "**.googleusercontent.com",
    "*.googleusercontent.com",
    "localhost",
    "127.0.0.1",
  ]);

  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      if (parsed.host) origins.add(parsed.host);
      if (parsed.hostname) origins.add(parsed.hostname);
    } catch {
      // Ignora APP_URL malformado
    }
  }

  return Array.from(origins);
}

const nextConfig: NextConfig = {
  allowedDevOrigins: buildAllowedDevOrigins(),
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
