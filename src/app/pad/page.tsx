import type { Metadata } from "next";
import PlayAtHome from "@/components/PlayAtHome";
import { HOSTED } from "@/site";
import PhonePad from "@/components/PhonePad";

export const metadata: Metadata = { title: "Astro Party — phone controller", description: "Use this phone as a gamepad for an Astro Party iPad or laptop." };
export default function Page() { return HOSTED ? <PlayAtHome/> : <PhonePad/>; }
