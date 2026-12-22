# Astro Party 2: guide for AI agents

## Install and run the game

Use this when someone asks you to download, install, run or play the game. You don't need to change any code.

1. Check Node.js with `node -v`. It must be 22 or newer. If it is missing or older, ask the person before installing it.
2. Get the code and install it:

   ```sh
   git clone https://github.com/reh8n/astro-party-2.git
   cd astro-party-2
   npm install
   ```

   Without Git, download and unzip https://github.com/reh8n/astro-party-2/archive/refs/heads/main.zip.
3. Start it with `npm run party`. It builds the game, prints the addresses and **keeps running**, so start it as a background process and leave it running. No environment variables, accounts or API keys are needed.
4. Wait until `http://localhost:3000/3d` returns 200, usually under a minute.
5. Open `http://localhost:3000/3d/screen` on the host computer. This is the big screen.
6. Tell the person which `http://<their Wi-Fi address>:3000/3d` link the command printed. Friends open it on the same Wi-Fi. Classic is the same address without `/3d`.
7. Tell them how to stop it: Ctrl+C, or you stop the process you started.

Problems:

- Port 3000 in use: `PORT=3100 npm run party`, then use 3100 in every address. Don't stop someone else's process.
- Port 3001 must be free: the 3D game server uses it.
- Other devices can't connect: same Wi-Fi, and Node allowed through the firewall. Ask before changing firewall settings.
- To play only Classic, install nothing: https://reh8n.github.io/astro-party-2/

## Work on the code

`npm run dev` starts the web server and `npm run server3d` the 3D game server. Before finishing, run `npm run typecheck`, `npm test` and `npm run build`. The code map is under "Structure" in README.md.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
