#!/bin/bash
# Double-click to play Astro Party 2 at home: classic, 3D (everyone on their own device) and phone controllers.
# The first time, macOS may block it: right-click this file, choose Open, then Open again.
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  for dir in /opt/homebrew/bin /usr/local/bin "$HOME/.volta/bin"; do [ -x "$dir/node" ] && export PATH="$dir:$PATH"; done
  [ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh"
fi
if ! command -v node >/dev/null 2>&1; then
  echo "Astro Party needs Node.js (version 22 or newer). Opening nodejs.org — install it, then double-click this file again."
  open "https://nodejs.org/"
  read -r -p "Press Return to close."
  exit 1
fi

if [ ! -d node_modules ] || [ package.json -nt node_modules ]; then
  echo "Installing the game (first time only, a minute or two)…"
  npm install --no-audit --no-fund || { read -r -p "Install failed. Press Return to close."; exit 1; }
  touch node_modules
fi

# Opens the big screen once the server is up; the addresses for the other devices are printed below.
( for _ in $(seq 1 120); do sleep 1; curl -s -o /dev/null http://localhost:3000 && { open "http://localhost:3000/3d/screen"; break; }; done ) &
npm run party
