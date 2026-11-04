"use client";

import { memo, useEffect, useRef } from "react";
import { fullMapCamera, updateCamera, type Camera } from "@/game/camera";
import { FIXED_STEP } from "@/game/config";
import { createWorld, stepWorld } from "@/game/engine";
import { renderWorld } from "@/game/render";
import type { World } from "@/game/types";

// Memoized: the HUD around it re-renders often, the canvas draws itself every frame anyway.
export const ArenaCanvas = memo(function ArenaCanvas({ world, preview = false }: { world?: React.RefObject<World | null>; preview?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    // desynchronized: draw straight to the screen where supported, a frame less latency.
    const ctx = element.getContext("2d", { alpha: false, desynchronized: true });
    if (!ctx) return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let demo = createWorld(4, 117, "switchyard", "pilot"), frame = 0, last = 0, accumulator = 0;
    let cssWidth = 0, cssHeight = 0, camera: Camera | null = null, cameraWorld: World | null = null;
    const resize = () => {
      const rect = element.getBoundingClientRect(), ratio = Math.min(window.devicePixelRatio || 1, 2);
      cssWidth = rect.width; cssHeight = rect.height;
      element.width = Math.round(rect.width * ratio); element.height = Math.round(rect.height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    const observer = new ResizeObserver(resize); observer.observe(element); resize();
    const tick = (now: number) => {
      const delta = last ? Math.min((now - last) / 1000, 0.08) : 0; last = now;
      if (preview && !media.matches && !document.hidden) {
        accumulator += delta;
        while (accumulator >= FIXED_STEP) {
          const inputs = demo.ships.map(s => {
            // The demo pilots chase whoever is nearest and still flying.
            const target = demo.ships.filter(t => t.alive && t.id !== s.id).sort((p, q) => Math.hypot(p.x - s.x, p.y - s.y) - Math.hypot(q.x - s.x, q.y - s.y))[0] ?? s;
            const phase = (demo.elapsed + s.id * 0.9) % 3;
            if (phase < 0.35) return { move: phase > 0.05 && phase < 0.1 || phase > 0.2 && phase < 0.25, shoot: true };
            const desired = Math.atan2(target.y - s.y, target.x - s.x);
            const difference = ((desired - s.angle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
            return { move: difference > 0.14 && difference < Math.PI * 2 - 0.1, shoot: difference < 0.22 || difference > Math.PI * 2 - 0.22 };
          });
          stepWorld(demo, inputs, FIXED_STEP);
          if (demo.roundOver && demo.elapsed > 0 && demo.banner === null) demo = createWorld(4, Math.floor(now), "switchyard", "pilot", demo.ships.map(s => s.score % 5), demo.round + 1);
          accumulator -= FIXED_STEP;
        }
      }
      const value = preview ? demo : world?.current;
      if (value) {
        // Matches follow the action; the title preview and reduced-motion players see the whole arena.
        let view = fullMapCamera(value, cssWidth, cssHeight);
        if (!preview && !media.matches) {
          if (!camera || cameraWorld !== value) { camera = view; cameraWorld = value; }
          else updateCamera(camera, value, cssWidth, cssHeight, delta);
          view = camera;
        }
        renderWorld(ctx, value, cssWidth, cssHeight, media.matches, view);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
  }, [preview, world]);
  return <canvas ref={canvas} className="arena-canvas" aria-label={preview ? "Animated preview of four ships battling in the Switchyard arena" : "Live space battle arena. Ships fly forward on their own; use your player controls to turn and shoot."} role="img" />;
});
