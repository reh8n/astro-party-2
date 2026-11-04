import type { GameEvent } from "./types";

export class GameAudio {
  private context: AudioContext | null = null;
  enabled = true;
  unlock() {
    if (!this.enabled) return;
    const WindowAudio = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!WindowAudio) return;
    this.context ??= new WindowAudio();
    void this.context.resume().catch(() => {});
  }
  // volume scales the effect (3D mode quietens far-away sounds).
  play(event: GameEvent, volume = 1) {
    const c = this.context;
    if (!this.enabled || !c || c.state !== "running") return;
    // [start Hz, end Hz, seconds, volume] for each synthesized effect.
    const sounds: Record<GameEvent["type"], number[]> = {
      fire: [490, 160, 0.065, 0.018], hit: [140, 28, 0.24, 0.05], gate: [260, 340, 0.14, 0.025], win: [440, 880, 0.5, 0.05],
      pickup: [440, 1100, 0.18, 0.035], laser: [1600, 220, 0.75, 0.03], mine: [320, 520, 0.08, 0.03],
      beep: [1250, 1200, 0.07, 0.03], blast: [95, 18, 0.5, 0.06], block: [950, 380, 0.16, 0.04], dash: [160, 720, 0.14, 0.028],
      reverse: [700, 110, 0.6, 0.04], scatter: [760, 120, 0.2, 0.04], joust: [260, 980, 0.2, 0.04],
      eject: [620, 240, 0.18, 0.04], rebuild: [300, 900, 0.3, 0.035], crate: [180, 60, 0.14, 0.04], bump: [520, 1040, 0.08, 0.03], void: [240, 30, 0.7, 0.05], round: [520, 780, 0.35, 0.04],
      warp: [300, 1400, 0.16, 0.03], armor: [700, 200, 0.14, 0.04], bounty: [880, 1320, 0.2, 0.035], meteor: [120, 25, 0.5, 0.06], swap: [1400, 300, 0.22, 0.035],
      missile: [220, 900, 0.3, 0.035], glue: [260, 120, 0.18, 0.04], splat: [140, 60, 0.22, 0.05], ink: [180, 90, 0.35, 0.05],
      goal: [523, 1047, 0.7, 0.055], kick: [300, 140, 0.07, 0.035], juggernaut: [110, 330, 0.5, 0.05],
    };
    const sound = sounds[event.type];
    if (!sound) return;
    const [start, end, duration] = sound, level = sound[3] * volume;
    const oscillator = c.createOscillator(), gain = c.createGain();
    oscillator.type = event.type === "hit" || event.type === "blast" ? "sawtooth" : "square";
    oscillator.frequency.setValueAtTime(start, c.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(end, c.currentTime + duration);
    gain.gain.setValueAtTime(Math.max(level, 0.0002), c.currentTime); gain.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + duration);
    oscillator.connect(gain); gain.connect(c.destination); oscillator.start(); oscillator.stop(c.currentTime + duration);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }
  close() { void this.context?.close().catch(() => {}); this.context = null; }
}
