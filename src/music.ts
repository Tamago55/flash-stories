import { useEffect, useRef, useState } from "react";
import { asset } from "./db";
import type { Manifest, Scene } from "./schema";

let context: AudioContext | undefined;
// Resume synchronously in the gesture handler, before any fetch or IndexedDB reads.
export function enableMusic() {
  try {
    if (!context || context.state === "closed") context = new AudioContext();
    if (context.state !== "running") void context.resume().catch(() => {});
  } catch {
    /* The player exposes a retry button when audio is unavailable. */
  }
}

export function useMusic(
  d: string,
  m: Manifest,
  s: Scene,
  volume: number,
  playing: boolean,
  talking: boolean,
) {
  const [error, warn] = useState(false),
    [retry, setRetry] = useState(0);
  const gain = useRef<GainNode | null>(null);
  const level = volume * (talking ? 0.52 : 1);
  const latest = useRef(level);
  latest.current = level;
  const group = JSON.stringify([d, s.mood, s.music_id]);
  const enabled = volume > 0;
  useEffect(() => {
    warn(false);
    if (!enabled) return;
    const ctx = context;
    if (!ctx) {
      warn(true);
      return;
    }
    let dead = false,
      source: AudioBufferSourceNode | undefined;
    const node = ctx.createGain();
    node.gain.value = 0;
    node.connect(ctx.destination);
    gain.current = node;
    const tracks = m.music_tracks.filter((t) => t.mood === s.mood);
    const track =
      m.music_tracks.find((t) => t.id === s.music_id) ??
      tracks[Math.floor(Math.random() * tracks.length)];
    const index =
      s.mood === "happy" || s.mood === "triumphant" || s.mood === "adventurous"
        ? 0
        : ["calm", "reflective", "sad", "romantic"].includes(s.mood)
          ? 2
          : 1;
    async function load() {
      const bytes = track
        ? await (await asset(d, track.path)).arrayBuffer()
        : await (await fetch("./music/" + index + ".mp3")).arrayBuffer();
      if (dead) return;
      const buffer = await ctx!.decodeAudioData(bytes);
      if (dead) return;
      source = ctx!.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(node);
      source.start();
      node.gain.setTargetAtTime(latest.current, ctx!.currentTime, 0.14);
    }
    load().catch(() => {
      if (!dead) warn(true);
    });
    return () => {
      dead = true;
      gain.current = null;
      if (!source) {
        node.disconnect();
        return;
      }
      node.gain.cancelScheduledValues(ctx.currentTime);
      node.gain.setTargetAtTime(0, ctx.currentTime, 0.14);
      source.onended = () => {
        source?.disconnect();
        node.disconnect();
      };
      if (ctx.state !== "running") node.disconnect();
      source.stop(ctx.currentTime + (ctx.state === "running" ? 0.72 : 0));
    };
  }, [group, enabled, retry]);
  useEffect(() => {
    const ctx = context;
    if (!ctx || !enabled) return;
    if (playing) void ctx.resume().catch(() => warn(true));
    else void ctx.suspend().catch(() => {});
    const timer = setTimeout(() => {
      if (playing && ctx.state !== "running") warn(true);
    }, 1300);
    return () => clearTimeout(timer);
  }, [playing, enabled, retry]);
  useEffect(() => {
    if (context && gain.current)
      gain.current.gain.setTargetAtTime(level, context.currentTime, 0.09);
  }, [level]);
  return {
    musicError: error && enabled,
    retryMusic: () => {
      enableMusic();
      setRetry((x) => x + 1);
    },
  };
}
