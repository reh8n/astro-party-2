import type { MetadataRoute } from "next";
import { BASE_PATH } from "@/site";

export const dynamic = "force-static";

// Lets "Add to Home Screen" install the game as a full-screen, landscape app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: `${BASE_PATH}/`,
    name: "Astro Party 2",
    short_name: "Astro Party",
    description: "A 2–4 player space battle, all on one screen.",
    start_url: `${BASE_PATH}/`,
    scope: `${BASE_PATH}/`,
    display: "fullscreen",
    display_override: ["fullscreen", "standalone"],
    orientation: "landscape",
    background_color: "#0b0e1d",
    theme_color: "#0b0e1d",
    categories: ["games", "entertainment"],
    icons: [
      { src: `${BASE_PATH}/icons/icon-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `${BASE_PATH}/icons/icon-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `${BASE_PATH}/icons/maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
