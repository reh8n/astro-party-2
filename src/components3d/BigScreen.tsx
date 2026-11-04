"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { BASE_PATH } from "@/site";
import QRCode from "qrcode";
import { GameAudio } from "@/game/audio";
import { BOT_LEVEL_NAMES, BOT_LEVELS_3D, COLOR_NAMES, COLORS, TARGETS } from "@/game3d/config";
import { MAPS_3D } from "@/game3d/maps";
import type { MetaMessage, ServerMessage, SnapMessage } from "@/game3d/protocol";
import { bannerFromSnap, bannerPhaseChange, FEED_MS, noBanner, stillShown, worldBannerOn, type BannerState } from "./banners";
import { drawTags, type Blip } from "./hud";
import { Link, type LinkState } from "./net";
import { SceneView } from "./scene";
import "./three-d.css";

// The big screen on the Mac or TV: the join link and QR code, who's in, map and rules, Start, and then the whole room
// from outside with the scores while everyone flies in first person on their own device.
export default function BigScreen() {
  const canvasRef = useRef<HTMLCanvasElement>(null), tagsRef = useRef<HTMLCanvasElement>(null);
  const [linkState, setLinkState] = useState<LinkState>("connecting");
  const [meta, setMeta] = useState<MetaMessage | null>(null);
  const [qr, setQr] = useState("");
  const [banner, setBanner] = useState<BannerState>(noBanner);
  const [feed, setFeed] = useState<{ text: string; color: string; key: number; at: number }[]>([]);
  const [phaseStart, setPhaseStart] = useState(0);
  const [now, setNow] = useState(0);
  const linkRef = useRef<Link | null>(null);
  const metaRef = useRef<MetaMessage | null>(null);
  const snapRef = useRef<{ snap: SnapMessage; at: number } | null>(null);
  const audioRef = useRef<GameAudio | null>(null);
  const keyRef = useRef(1);
  const url = meta?.urls[0] ?? "";

  useEffect(() => {
    if (!url) return;
    let live = true;
    QRCode.toString(url, { type: "svg", margin: 1, color: { dark: "#0d1126", light: "#ffffff" } }).then(svg => { if (live) setQr(svg); }).catch(() => {});
    return () => { live = false; };
  }, [url]);

  useEffect(() => {
    const canvas = canvasRef.current!, scene = new SceneView(canvas, "overview"), audio = new GameAudio();
    audioRef.current = audio;
    const resize = () => scene.resize(canvas.clientWidth, canvas.clientHeight);
    resize();
    window.addEventListener("resize", resize);
    const unlock = () => audio.unlock();
    window.addEventListener("pointerdown", unlock);
    const nameOf = (id: number | undefined) => id === undefined ? "?" : metaRef.current?.seats.find(s => s.id === id)?.name ?? COLOR_NAMES[id];
    const pilots = new Map<number, boolean>();
    const link = new Link("screen", (message: ServerMessage) => {
      if (message.t === "meta") {
        if (metaRef.current?.phase !== message.phase) { setPhaseStart(performance.now()); setBanner(bannerPhaseChange); }
        metaRef.current = message; setMeta(message);
      } else if (message.t === "snap") {
        snapRef.current = { snap: message, at: performance.now() };
        setBanner(current => bannerFromSnap(current, message.banner, performance.now()));
        for (const e of message.events) {
          scene.effect(e, id => pilots.get(id) ?? false);
          if (["hit", "blast", "eject", "round", "win", "void", "crate"].includes(e.type)) audio.play({ type: e.type as "hit" }, e.type === "round" || e.type === "win" ? 1 : 0.45);
          if (e.type === "hit" && e.target !== undefined) {
            const text = e.player === e.target ? `${nameOf(e.target)} FELL INTO THE BLACK HOLE` : `${nameOf(e.player)} ✕ ${nameOf(e.target)}`;
            setFeed(list => [...list.slice(-4), { text, color: COLORS[e.player ?? e.target!], key: keyRef.current++, at: performance.now() }]);
          }
        }
        for (const s of message.ships) pilots.set(s.id, !!s.pl);
      }
    }, setLinkState);
    linkRef.current = link;
    link.connect();
    let last = performance.now(), lastClock = 0, raf = 0;
    const loop = (time: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (time - last) / 1000);
      last = time;
      const m = metaRef.current, held = snapRef.current;
      scene.setMap(m?.map ?? "hangar");
      scene.setOverview(dt);
      if (held) scene.sync(held.snap, (time - held.at) / 1000, null, dt);
      scene.frame(dt);
      scene.render();
      const blips: Blip[] = (held?.snap.ships ?? []).filter(s => s.a).flatMap(s => {
        const p = scene.shipPosition(s.id);
        return p ? [{ id: s.id, name: m?.seats.find(seat => seat.id === s.id)?.name ?? COLOR_NAMES[s.id], color: COLORS[s.id], p: p.clone(), pilot: !!s.pl }] : [];
      });
      if (tagsRef.current) drawTags(tagsRef.current, scene, blips, { tags: true, arrows: false });
      if (time - lastClock > 200) { lastClock = time; setNow(time); }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize); window.removeEventListener("pointerdown", unlock);
      link.close(); scene.dispose(); audio.close();
    };
  }, []);

  const phase = meta?.phase ?? "lobby", settings = meta?.settings, target = settings?.target ?? 5;
  const ready = meta?.seats.filter(s => s.ready && s.connected && !s.bot) ?? [];
  const cpus = meta?.seats.filter(s => s.bot).length ?? 0;
  const freeSeats = 6 - (meta?.seats.filter(s => !s.bot).length ?? 0);
  const sinceStart = (now - phaseStart) / 1000;
  const nameOf = (id: number) => meta?.seats.find(s => s.id === id)?.name ?? COLOR_NAMES[id];
  const contenders = meta?.contenders ?? [];
  // The big screen only watches; the admin's controller changes things.
  const admin = meta?.admin != null ? nameOf(meta.admin) : null;
  const adminHint = (what: string) => admin ? <>♛ {admin}: HOLD OPTIONS (XBOX: MENU) {what}</> : <>THE FIRST PLAYER TO JOIN RUNS THE PARTY</>;

  return <main className="p3d big-screen">
    <canvas ref={canvasRef} className="p3d-canvas"/>
    <canvas ref={tagsRef} className="p3d-overlay"/>

    {linkState !== "open" && <div className="p3d-sheet center"><div className="panel"><h2>{linkState === "connecting" ? "STARTING…" : "GAME SERVER NOT RUNNING"}</h2><p>Run <code>npm run party</code> on this Mac, then this page connects by itself.</p></div></div>}

    {linkState === "open" && phase === "lobby" && meta && <div className="screen-lobby">
      <section className="panel join-card">
        <h1 className="p3d-logo big"><span>3D</span> ASTRO PARTY</h1>
        <p className="join-label">GRAB A PS OR XBOX CONTROLLER AND OPEN THIS ON YOUR iPAD OR LAPTOP</p>
        <div className="join-row">
          {qr ? <div className="qr" dangerouslySetInnerHTML={{ __html: qr }}/> : <div className="qr"/>}
          <div><strong className="join-url">{url || "No Wi-Fi found"}</strong><small>Same Wi-Fi as this Mac. Safari or Chrome.</small></div>
        </div>
        <div className="seats">{Array.from({ length: 6 }, (_, id) => {
          const s = meta.seats.find(seat => seat.id === id);
          return <div key={id} className={`seat ${s ? "taken" : ""} ${s?.ready ? "ready" : ""} ${s && !s.connected ? "away" : ""} ${s?.bot ? "bot" : ""}`} style={{ "--player": COLORS[id] } as CSSProperties}>
            <span className="swatch"/>
            <b>{meta.admin === id ? "♛ " : ""}{s ? s.name : "OPEN SEAT"}</b>
            <small>{!s ? "open the link to join" : s.bot ? `COMPUTER · ${BOT_LEVEL_NAMES[meta.settings.botLevel]}` : !s.connected ? "AWAY" : s.ready ? (meta.admin === id ? "READY · ADMIN (HOLD OPTIONS / MENU)" : "READY") : s.hasPad ? "PRESS ✕ (XBOX: A) TO READY" : "CONNECT A CONTROLLER"}</small>
          </div>;
        })}</div>
      </section>
      <section className="panel rules-card">
        <h3>ARENA</h3>
        <div className="map-cards">{MAPS_3D.map(map => <div key={map.id} className={settings?.map === map.id ? "selected" : ""} style={{ "--accent": map.accent } as CSSProperties} aria-current={settings?.map === map.id}>
          <b>{map.name}</b><small>{map.description}</small>
        </div>)}</div>
        <p className="mode-note">5 OR 6 PLANES MOVE TO TOWER CITY BY THEMSELVES · THE ADMIN CAN STILL PICK ANOTHER ARENA</p>
        <h3>COMPUTER PLANES</h3>
        <div className="toggle-row" aria-label={`Computer planes: ${settings?.bots ?? 0}`}>{[0, 1, 2, 3, 4, 5].map(n => <div key={n} className={settings?.bots === n ? "selected" : ""}>{n}</div>)}</div>
        <div className="toggle-row levels">{BOT_LEVELS_3D.map(level => <div key={level} className={settings?.botLevel === level ? "selected" : ""}>{BOT_LEVEL_NAMES[level]}</div>)}</div>
        {settings && settings.bots > cpus && <p className="mode-note">ONLY {freeSeats} FREE SEAT{freeSeats === 1 ? "" : "S"}: {cpus} COMPUTER PLANE{cpus === 1 ? "" : "S"} FLYING</p>}
        <h3>FIRST TO</h3>
        <div className="toggle-row">{TARGETS.map(t => <div key={t} className={target === t ? "selected" : ""}>{t}</div>)}</div>
        <h3>POWERUPS</h3>
        <div className="toggle-row">{[true, false].map(on => <div key={String(on)} className={settings?.powerups === on ? "selected" : ""}>{on ? "ON" : "OFF"}</div>)}</div>
        <p className="mode-note">PILOT HUNTERS · a hit ejects the pilot, hit the pilot to score · last one flying ends the round · TARGET LOCK {settings?.lock ? "ON" : "OFF"}</p>
        <div className={`start-status ${meta.canStart ? "go" : ""}`}>
          <b>{meta.canStart ? `READY · ${ready.length + cpus} PLANES` : ready.length < 1 ? "NEED 1 READY PILOT" : "ADD A COMPUTER PLANE OR A 2ND PILOT"}</b>
          <small>{adminHint(meta.canStart ? "TO START OR CHANGE SETTINGS" : "TO CHANGE SETTINGS")}</small>
        </div>
        <a className="classic-link" href={`${BASE_PATH}/`}>← Classic Astro Party</a>
      </section>
    </div>}

    {linkState === "open" && phase !== "lobby" && meta && <>
      <div className="screen-scores">{contenders.map(id => <div key={id} className={`screen-score ${meta.flying.includes(id) ? "" : "benched"}`} style={{ "--player": COLORS[id] } as CSSProperties}>
        <b>{nameOf(id)}</b><i>{Array.from({ length: target }, (_, n) => <em key={n} className={n < meta.scores[id] ? "on" : ""}/>)}</i>
      </div>)}<div className="screen-round">ROUND {meta.round} · FIRST TO {target}</div></div>
      <div className="feed big">{feed.filter(f => stillShown(f.at, now, FEED_MS)).map(f => <span key={f.key} style={{ color: f.color }}>{f.text}</span>)}</div>
      <div className="banner-stack big" aria-live="polite">{banner.shown && worldBannerOn(banner, now) && <div key={banner.shown.id} className="world-banner" style={{ color: banner.shown.color }}>{banner.shown.text}</div>}</div>
      {phase === "countdown" && <div className="countdown"><strong key={Math.ceil(meta.timer - sinceStart)}>{Math.max(1, Math.ceil(meta.timer - sinceStart))}</strong><span>{meta.board?.suddenDeath ? `SUDDEN DEATH · ${meta.flying.map(nameOf).join(" vs ")}` : `ROUND ${meta.round}`}</span></div>}
      {(phase === "scoreboard" || phase === "over") && meta.board && <div className="p3d-sheet center"><div className="panel board wide">
        <h2>{phase === "over" && meta.winner !== null ? <span style={{ color: COLORS[meta.winner] }}>{nameOf(meta.winner)} WINS!</span> : meta.board.suddenDeath ? `TIE AT ${target} · SUDDEN DEATH` : meta.board.survivor !== null ? <><span style={{ color: COLORS[meta.board.survivor] }}>{nameOf(meta.board.survivor)}</span> SURVIVED ROUND {meta.board.round}</> : `ROUND ${meta.board.round}: NO SURVIVORS`}</h2>
        <ul>{[...contenders].sort((a, b) => meta.board!.after[b] - meta.board!.after[a]).map(id => <li key={id} style={{ "--player": COLORS[id] } as CSSProperties}>
          <span className="swatch"/>{nameOf(id)}
          <i>{Array.from({ length: target }, (_, n) => <em key={n} className={n < meta.board!.after[id] ? n >= meta.board!.before[id] ? "new" : "on" : ""}/>)}</i><b>{meta.board!.after[id]}</b>
        </li>)}</ul>
        {phase === "over" ? <p className="admin-hint">{adminHint("FOR A REMATCH OR THE LOBBY")}</p>
          : <p>Next round in {Math.max(1, Math.ceil(meta.timer - sinceStart))}…</p>}
      </div></div>}
      {phase !== "over" && <div className="end-match">{adminHint("TO SKIP, CHANGE MAP OR END")}</div>}
    </>}
  </main>;
}
