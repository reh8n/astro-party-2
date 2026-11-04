import type { Metadata } from "next";
import PlayAtHome from "@/components/PlayAtHome";
import { HOSTED } from "@/site";
import Cockpit from "@/components3d/Cockpit";

export const metadata: Metadata = { title: "3D Astro Party — cockpit", description: "Your own first-person cockpit. Fly with a PS controller." };
export default function Page() { return HOSTED ? <PlayAtHome/> : <Cockpit/>; }
