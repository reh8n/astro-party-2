// Where this copy of the game is served from. Both are set only by the GitHub Pages build (see next.config.ts).
// BASE_PATH: the site lives under a subfolder (e.g. "/astro-party-2"); "" when served from the Mac.
// HOSTED: a static copy with no game server, so 3D and phone controllers point at "run it at home" instead.
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
export const HOSTED = process.env.NEXT_PUBLIC_HOSTED === "1";
export const REPO_URL = "https://github.com/reh8n/astro-party-2";
