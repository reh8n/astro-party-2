"use client";

import { useEffect, useRef, useState } from "react";
import { BASE_PATH, HOSTED } from "@/site";
import QRCode from "qrcode";
import { MAX_PHONES, type PadMode } from "@/game3d/padLink";
import { hadPhones, noPhones, RemotePads, type PhoneHost } from "./remotePads";
import "./phone-panel.css";

// Phone-as-controller on a host page (the 3D cockpit, the classic game): usePhones() owns the room and the virtual gamepads,
// PhonePanel shows the QR code to scan.
// The room opens when the panel is first asked for (and by itself after a reload that had phones), so offline play never touches the network.
export function usePhones(mode: PadMode, onPair?: () => void) {
  const [phones, setPhones] = useState<PhoneHost>(noPhones);
  const remote = useRef<RemotePads | null>(null), pair = useRef(onPair);
  useEffect(() => { pair.current = onPair; });
  useEffect(() => {
    const host = new RemotePads(mode, setPhones, () => pair.current?.());
    remote.current = host;
    if (hadPhones(mode)) host.start();
    return () => { host.stop(); remote.current = null; };
  }, [mode]);
  return { phones, start: () => remote.current?.start(), kick: (pad?: number) => remote.current?.kick(pad) };
}

export function PhonePanel({ mode, phones, onClose, onRetry, onKick }: { mode: PadMode; phones: PhoneHost; onClose: () => void; onRetry: () => void; onKick: () => void }) {
  const [qr, setQr] = useState(""), [which, setWhich] = useState(0);
  const close = useRef<HTMLButtonElement>(null);
  const url = phones.urls[which % Math.max(1, phones.urls.length)] ?? "";
  useEffect(() => {
    if (!url) return;
    let live = true;
    QRCode.toString(url, { type: "svg", margin: 1, color: { dark: "#0d1126", light: "#ffffff" } }).then(svg => { if (live) setQr(svg); }).catch(() => {});
    return () => { live = false; };
  }, [url]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); previous?.focus?.(); };
  }, [onClose]);

  const count = phones.phones.length, max = MAX_PHONES[mode];
  const unavailable = phones.status === "unavailable", ready = phones.status === "ready";
  // 3D has a single seat, so once its phone is paired the QR is done; the classic game keeps it up for more phones.
  const showQr = ready && qr && (mode === "classic" ? count < max : count === 0);
  return <div className="phone-overlay" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="phone-card" role="dialog" aria-modal="true" aria-labelledby="phone-title">
      <button ref={close} className="phone-close" aria-label="Close phone controller panel" onClick={onClose}>✕</button>
      <span className="phone-eyebrow">📱 PHONE CONTROLLER</span>
      {unavailable && <div className="phone-body">
        <h2 id="phone-title">NO GAME SERVER</h2>
        {HOSTED ? <p className="phone-note">Phone controllers need the game server, which runs on a Mac at home. <a href={`${BASE_PATH}/play-at-home`} style={{ color: "var(--lime)" }}>How to run it</a></p> : <p className="phone-note">Phone controllers need <code>npm run party</code> running on the Mac, on the same Wi-Fi.</p>}
        <button className="phone-button" onClick={onRetry}>TRY AGAIN</button>
      </div>}
      {!unavailable && !ready && <div className="phone-body"><h2 id="phone-title">CONNECTING…</h2><p className="phone-note">Opening a room on the Mac.</p></div>}
      {ready && <div className={`phone-body ${showQr ? "with-qr" : ""}`}>
        {showQr && <div className="phone-qr" aria-label="QR code for the phone controller" dangerouslySetInnerHTML={{ __html: qr }}/>}
        <div className="phone-info">
          <h2 id="phone-title">{count ? (mode === "classic" ? `${count} PHONE${count > 1 ? "S" : ""} CONNECTED` : "PHONE CONNECTED") : "SCAN WITH YOUR PHONE"}</h2>
          {count > 0 && mode === "3d" && <p className="phone-note">Your phone is now your controller. Fly with the left stick; R2 / L2 change speed.</p>}
          {count > 0 && mode === "classic" && <p className="phone-note">On the phone, press ✕ to take a seat (○ to leave). {count < max ? "More phones can scan the same code." : "That's every phone this game takes."}</p>}
          {count === 0 && <p className="phone-note">Point the phone&apos;s camera at the code (same Wi-Fi as the Mac). {mode === "classic" ? "Then press ✕ on the phone to join a seat." : "This closes by itself when it connects."}</p>}
          {showQr && <>
            <div className="phone-code" aria-label={`Room code ${phones.code.split("").join(" ")}`}>{phones.code}</div>
            <div className="phone-url">{url}</div>
            {phones.urls.length > 1 && <button className="phone-link" onClick={() => setWhich(index => index + 1)}>WON&apos;T OPEN? TRY ANOTHER ADDRESS ({(which % phones.urls.length) + 1}/{phones.urls.length})</button>}
          </>}
          <div className="phone-actions">
            {count > 0 && <button className="phone-button ghost" onClick={onKick}>{mode === "classic" && count > 1 ? "DISCONNECT ALL" : "DISCONNECT PHONE"}</button>}
            <button className="phone-button" onClick={onClose}>{count ? "DONE" : "CLOSE"}</button>
          </div>
        </div>
      </div>}
    </div>
  </div>;
}
