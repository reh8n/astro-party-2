import { BASE_PATH, REPO_URL } from "@/site";
import "./play-at-home.css";

// Shown by the GitHub Pages copy in place of 3D and the phone controller: both need the game server, which only runs on a computer at home.
export default function PlayAtHome() {
  return <main className="home-run">
    <div className="home-run-card">
      <span className="home-run-eyebrow">3D ASTRO PARTY · PHONE CONTROLLERS</span>
      <h1>Run it at home.</h1>
      <p className="home-run-lead">Classic Astro Party plays right here in the browser. 3D mode and phone controllers put every player on their own device, all talking to a small game server on a Mac on your Wi‑Fi. A website can’t run that server, so start it on your Mac in a few steps.</p>
      <ol className="home-run-steps">
        <li><b>Install Node.js</b> (version 22 or newer) from <a href="https://nodejs.org/" target="_blank" rel="noreferrer">nodejs.org</a>. You only do this once.</li>
        <li><b>Download the game</b> and unzip it: <a href={`${REPO_URL}/archive/refs/heads/main.zip`}>astro-party-2-main.zip</a>.</li>
        <li><b>Double-click “Start Astro Party.command”</b> in the folder. If macOS blocks it the first time, go to <b>System Settings → Privacy &amp; Security</b> and click <b>Open Anyway</b>. The first start installs the game (a minute or two); after that it opens quickly.<br/><span className="home-run-alt">Or in Terminal, inside the folder: <code>npm install</code> then <code>npm run party</code> (works on Linux too).</span></li>
        <li><b>Open the addresses it prints.</b> The big screen opens <code>localhost:3000/3d/screen</code> on the Mac; every player opens the <code>/3d</code> address on their own phone, tablet or laptop on the same Wi‑Fi. Keep the window open while you play.</li>
      </ol>
      <div className="home-run-actions">
        <a className="home-run-primary" href={`${REPO_URL}/archive/refs/heads/main.zip`}>DOWNLOAD THE GAME</a>
        <a className="home-run-secondary" href={REPO_URL} target="_blank" rel="noreferrer">VIEW ON GITHUB</a>
        <a className="home-run-secondary" href={`${BASE_PATH}/`}>← PLAY CLASSIC HERE</a>
      </div>
    </div>
  </main>;
}
