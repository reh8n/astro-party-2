// Serves the production build to every device on this Wi-Fi and prints the address to open on the iPad.
// Also starts the 3D Astro Party game server (port 3001), which every player's device connects to.
// Run with `npm run party` (it builds first). Keep this Mac awake and on the same network while playing.
import { spawn } from "node:child_process";
import { networkInterfaces } from "node:os";

const PORT = process.env.PORT || "3000";
const addresses = Object.values(networkInterfaces()).flat().filter(a => a && a.family === "IPv4" && !a.internal).map(a => a.address);

const line = "─".repeat(60);
console.log(`\n${line}\n  ASTRO PARTY 2 is live on this Wi-Fi\n`);
if (addresses.length) for (const address of addresses) {
  console.log(`  Classic (one iPad):        http://${address}:${PORT}`);
  console.log(`  3D players (each device):  http://${address}:${PORT}/3d`);
}
else console.log("  No network found. Connect this Mac to Wi-Fi and run again.");
console.log(`  3D big screen (this Mac):  http://localhost:${PORT}/3d/screen`);
console.log(`\n  Same Wi-Fi as this Mac. Share → Add to Home Screen for full screen.\n  Ctrl+C stops the servers.\n${line}\n`);

const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", PORT], { stdio: "inherit" });
let stopping = false, game;
// The 3D game server comes back by itself if it ever stops (players' pages reconnect on their own).
const startGame = () => {
  game = spawn(process.execPath, ["--import", "tsx", "src/server3d/main.ts"], { stdio: "inherit", env: { ...process.env, WEB_PORT: PORT } });
  game.on("exit", code => { if (stopping) return; console.error(`3D game server stopped (${code}); restarting…`); setTimeout(startGame, 1000); });
};
startGame();
const stop = (code = 0) => { if (stopping) return; stopping = true; server.kill("SIGTERM"); game.kill("SIGTERM"); process.exit(code); };
server.on("exit", code => stop(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop(0));
