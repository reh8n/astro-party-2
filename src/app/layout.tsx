import type { Metadata, Viewport } from "next";
import "@fontsource/barlow-condensed/800.css";
import "@fontsource/barlow-condensed/900.css";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import "@fontsource/manrope/400.css";
import "@fontsource/manrope/600.css";
import "@fontsource/manrope/700.css";
import "@fontsource/manrope/800.css";
import { startupImages } from "./ipad-screens";
import "./globals.css";

export const metadata: Metadata = {
  title: "Astro Party 2 — A little space. A lot of friendly fire.",
  description: "Grab your crew. A 2–4 player space battle, all on one screen. Play on iPad or with a keyboard.",
  applicationName: "Astro Party 2",
  // Home-screen web app: no Safari chrome, the status bar floats over the game, and a launch screen per iPad.
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Astro Party", startupImage: startupImages },
  formatDetection: { telephone: false, email: false, address: false, date: false },
};
// No pinch or double-tap zoom: every touch belongs to the game.
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false, viewportFit: "cover", themeColor: "#0b0e1d", colorScheme: "dark" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
