import type { PowerupKind } from "./types";

// Shaded 12×12 pixel art for every powerup, used on the arena pickups, the control buttons and the help screen.
// Each letter is a palette color; "." is transparent and "k" is the dark outline.
export const ART_COLORS: Record<string, string> = {
  k: "#070a14", w: "#ffffff", g: "#c8d0e6", G: "#8b93b8", d: "#3a3f66",
  c: "#84efff", C: "#3fb8d6", b: "#6fb6ff", B: "#3d7fd6", r: "#ff5f6d", R: "#b8323f",
  o: "#ffb36b", O: "#d9822b", y: "#ffe080", Y: "#d9a93a", n: "#5a6ad0", N: "#3a4596",
  p: "#ff9cce", l: "#7dff9a", L: "#2fbf5a", v: "#d68cff", V: "#9a4fd0", t: "#4de8c2", T: "#1f9e80",
  i: "#8c7dff", I: "#4b3fb0", e: "#e8c27a", E: "#a88440", f: "#f1ede2",
};

export const POWERUP_ART: Record<PowerupKind, string[]> = {
  laser: [
    "............", "..kkkkkk....", ".knnnnnnk...", ".knccnnnkkkk", "knnccnnncccc", "knnnnnnnCCCC",
    ".knnnnnnkkkk", ".kkknnkk....", "...knnk.....", "...kNNk.....", "...kkkk.....", "............",
  ],
  mine: [
    ".....kk.....", "..p..kk..p..", "...kkddkk...", "..kddddddk..", "..kdgddddk..", "kkdddrrdddkk",
    "kkdddrrdddkk", "..kddddddk..", "..kddddddk..", "...kkddkk...", "..p..kk..p..", ".....kk.....",
  ],
  scatter: [
    "oo...oo...oo", "OO...OO...OO", "............", "....kkkk....", "...kowwok...", "oo.kooook.oo",
    "OO.kOooOk.OO", "...kOOOOk...", "....kkkk....", "............", "oo...oo...oo", "OO...OO...OO",
  ],
  turret: [
    "....kkkk....", "....kffk....", "....kfGk....", "....kfGk....", "...kkfGkk...", "..kffffffk..",
    ".kffwwffGGk.", ".kffwffffGk.", ".kfffffffGk.", "kGGGGGGGGGGk", "kddddddddddk", "kkkkkkkkkkkk",
  ],
  jouster: [
    ".k........k.", "klk......klk", "klk......klk", "klk..kk..klk", "klk.kwwk.klk", "klk.kllk.klk",
    "klkkllLLkklk", "klkkllLLkklk", "klk.kkkk.klk", "kLk......kLk", "kLk......kLk", "kkk......kkk",
  ],
  cannons: [
    "....kkkk....", "....keEk....", "kkkkkeEkkkkk", "keEkkeEkkeEk", "keEkkeEkkeEk", "keEkkeEkkeEk",
    "keEkkeEkkeEk", "kkkkkkkkkkkk", "kewweeeeeeek", "keeeeeeeeeEk", "kEEEEEEEEEEk", "kkkkkkkkkkkk",
  ],
  reverse: [
    "kkkkkkkkk...", "kvvvvvvvvk..", "kvVVVVVVvvk.", "kkkkkkkkkvvk", "........kvvk", "...k....kvvk",
    "..kvk...kvvk", ".kvvkkkkkvvk", "kvvvvvvvvvVk", ".kvVVVVVVVk.", "..kVkkkkkk..", "...k........",
  ],
  shield: [
    ".kkkkkkkkkk.", "kbbbbbBBBBBk", "kbwbbbBBBBBk", "kbwbbbBBBBBk", "kbbbbbBBBBBk", "kbbbbbBBBBBk",
    ".kbbbbBBBBk.", ".kbbbbBBBBk.", "..kbbbBBBk..", "...kbbBBk...", "....kbBk....", ".....kk.....",
  ],
  speed: [
    "......kkkk..", ".....kyyyk..", "....kyyyk...", "...kyyyk....", "..kyyyykkkk.", ".kyyyyyyyyk.",
    ".kkkkYYYYk..", "....kYYYk...", "...kYYYk....", "...kYYk.....", "..kYk.......", "..kk........",
  ],
  teleport: [
    "......kk....", "kkkkkkktkk..", "kttttttttTk.", "kkkkkkkTkk..", "......kk....", "............",
    "....kk......", "..kkTkkkkkkk", ".kTttttttttk", "..kkTkkkkkkk", "....kk......", "............",
  ],
  missile: [
    "........kkkk", "......kkrrrk", ".....kwwwrrk", "....kwwcwwk.", "...kwwccwk..", "..kwwwwwk...",
    ".kRkwwwk....", "kRRkwwk.....", ".kkkwk......", "..kok.......", ".kyk........", ".kk.........",
  ],
  glue: [
    "...kkkkkk...", "..kwwwwwwk..", ".kwwwwwwwwk.", "kwwggwwwwwwk", "kwwgwwwwwwwk", "kwwwwwwwwgwk",
    "kwwwwwwwwgwk", ".kwwkwwwwwk.", "..kwkkwwkwk.", "..kwk.kwkwk.", "...k..kwk.k.", ".......k....",
  ],
  ink: [
    "....kk......", "...kiik..kk.", ".kkiiiikkiik", "kiiiwiiiiik.", "kiiwwiiiiik.", ".kiiiiiiiiik",
    "kiiiiiiiIIk.", "kiiiiiiIIk..", ".kkiiiIIk...", "kik.kIIk.kk.", ".k...kk.kik.", "............",
  ],
};
