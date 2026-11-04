import { WS_PORT } from "@/game3d/config";
import type { ClientMessage, ServerMessage } from "@/game3d/protocol";

// The connection from a page to the game server on the Mac. Reconnects by itself; a player keeps their seat across
// reloads with a token kept for this tab.
export type LinkState = "connecting" | "open" | "closed" | "replaced" | "removed";
const TOKEN_KEY = "astro3d-token";

export function serverUrl() {
  const params = new URLSearchParams(location.search);
  const port = params.get("ws") ?? String(WS_PORT);
  return `ws://${location.hostname || "localhost"}:${port}`;
}
const readToken = () => { try { return sessionStorage.getItem(TOKEN_KEY) ?? undefined; } catch { return undefined; } };
export const saveToken = (token: string) => { try { sessionStorage.setItem(TOKEN_KEY, token); } catch { /* Private mode. */ } };

export class Link {
  private socket: WebSocket | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  state: LinkState = "connecting";
  constructor(private role: "player" | "screen", private onMessage: (message: ServerMessage) => void, private onState: (state: LinkState) => void) {}

  connect() {
    this.stopped = false;
    this.setState("connecting");
    const socket = new WebSocket(serverUrl());
    this.socket = socket;
    socket.onopen = () => { this.setState("open"); this.send({ t: "hello", role: this.role, token: this.role === "player" ? readToken() : undefined }); };
    socket.onmessage = event => { try { this.onMessage(JSON.parse(String(event.data)) as ServerMessage); } catch { /* Ignore. */ } };
    socket.onclose = event => {
      if (this.socket !== socket) return;
      this.socket = null;
      // 4000: this seat was opened on another device or tab. 4001: the big screen removed this player.
      if (event.code === 4000) { this.setState("replaced"); return; }
      if (event.code === 4001) { try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* Ignore. */ } this.setState("removed"); return; }
      this.setState("closed");
      if (!this.stopped) this.retry = setTimeout(() => this.connect(), 1200);
    };
  }
  send(message: ClientMessage) { if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message)); }
  close() {
    this.stopped = true;
    if (this.retry) clearTimeout(this.retry);
    const socket = this.socket;
    this.socket = null;
    socket?.close();
  }
  private setState(state: LinkState) { this.state = state; this.onState(state); }
}
