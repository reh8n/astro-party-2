import type { NextConfig } from "next";
import { networkInterfaces } from "node:os";

// GitHub Pages build: `PAGES_BASE_PATH=/astro-party-2 next build` writes a static site to out/ (classic game only;
// 3D and phone controllers need the Mac's game server, so the hosted copy explains how to run it at home).
const pagesBase = process.env.PAGES_BASE_PATH;
const localAddresses = Object.values(networkInterfaces()).flat().filter(address => address?.family === "IPv4").map(address => address!.address);
const config: NextConfig = {
  devIndicators: false,
  ...(pagesBase !== undefined && {
    output: "export",
    basePath: pagesBase,
    images: { unoptimized: true },
    env: { NEXT_PUBLIC_BASE_PATH: pagesBase, NEXT_PUBLIC_HOSTED: "1" },
  }),
  turbopack: { root: process.cwd() },
  allowedDevOrigins: ["localhost", ...localAddresses],
  // The service worker must never be cached, so a new build reaches installed home-screen apps.
  // (Static hosts can't send headers; GitHub Pages caches lightly, so updates still arrive.)
  ...(pagesBase === undefined && { async headers() {
    return [{
      source: "/sw.js",
      headers: [
        { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
      ],
    }];
  } }),
};
export default config;
