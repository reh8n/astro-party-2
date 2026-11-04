import type { Metadata } from "next";
import PlayAtHome from "@/components/PlayAtHome";

export const metadata: Metadata = { title: "3D Astro Party — run it at home", description: "3D mode and phone controllers need the game server running on a Mac on your Wi-Fi." };
export default function Page() { return <PlayAtHome/>; }
