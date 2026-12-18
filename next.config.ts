import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The bottom-left dev badge sits on top of the feed's rides label.
  devIndicators: false,
  // Phone visual checks run over Tailscale HTTPS (secure context, so
  // geolocation works); without this, Next blocks dev assets from
  // non-localhost hostnames.
  allowedDevOrigins: ["jarvis.tail9c1562.ts.net"],
};

export default nextConfig;
