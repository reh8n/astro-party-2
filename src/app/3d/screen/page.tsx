import type { Metadata } from "next";
import PlayAtHome from "@/components/PlayAtHome";
import { HOSTED } from "@/site";
import BigScreen from "@/components3d/BigScreen";

export const metadata: Metadata = { title: "3D Astro Party — big screen", description: "The join link, the lobby and the whole room from outside." };
export default function Page() { return HOSTED ? <PlayAtHome/> : <BigScreen/>; }
