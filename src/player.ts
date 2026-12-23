import { useEffect, useRef, useState } from "react";
import { asset, key, record } from "./db";
import type { Manifest, Scene } from "./schema";
export const modes = ["Smart Feed", "Continuous Viewing", "Shuffle"];
export const audioModes = [
  "German → English",
  "German → English → German",
  "German only",
  "Audio off",
];
export const defaults = {
  id: "prefs",
  mode: 0,
  volume: 0.9,
  music: 0.24,
  speed: 1,
  motion: true,
  voices: {} as Record<string, string>,
};
export type Prefs = typeof defaults;
export function segments(s: Scene, mode: number) {
  return (
    mode === 1
      ? ["de-DE", "en-US", "de-DE"]
      : mode === 2
        ? ["de-DE"]
        : ["de-DE", "en-US"]
  ).flatMap((language) => {
    const parts = s.narration_segments.filter((x) => x.language === language);
    return parts.length
      ? parts
      : [
          {
            language,
            text: language === "de-DE" ? s.german_text : s.english_text,
            audio_file: null,
            speaker_id: s.character_ids[0],
          } as Scene["narration_segments"][number],
        ];
  });
}
export function useMusic(
  d: string,
  m: Manifest,
  s: Scene,
  p: Prefs,
  playing: boolean,
  talking: boolean,
) {
  const tracks = m.music_tracks.filter((t) => t.mood === s.mood);
  const group = JSON.stringify([s.mood, s.music_id]);
  const current = useRef<HTMLAudioElement | null>(null),
    level = useRef(0),
    running = useRef(playing);
  running.current = playing;
  level.current = p.music * (talking ? 0.27 : 1);
  const path =
    m.music_tracks.find((t) => t.id === s.music_id)?.path ??
    tracks[Math.floor(Math.random() * tracks.length)]?.path;
  useEffect(() => {
    let dead = false,
      a: HTMLAudioElement | undefined,
      timer: number;
    if (path && p.mode !== 3)
      asset(d, path).then((b) => {
        if (dead || !b) return;
        a = new Audio(URL.createObjectURL(b));
        current.current = a;
        a.loop = true;
        a.volume = 0;
        let fade = 0;
        timer = window.setInterval(() => {
          fade = Math.min(1, fade + 0.05);
          a!.volume = level.current * fade;
        }, 40);
        if (running.current) a.play().catch(() => {});
      });
    return () => {
      dead = true;
      clearInterval(timer);
      current.current = null;
      if (a) {
        const step = a.volume / 20;
        const out = setInterval(() => {
          if (a!.volume <= step + 0.001) {
            clearInterval(out);
            a!.pause();
            URL.revokeObjectURL(a!.src);
          } else a!.volume -= step;
        }, 40);
      }
    };
  }, [d, group, p.mode === 3]);
  useEffect(() => {
    const a = current.current;
    if (playing) a?.play().catch(() => {});
    else a?.pause();
  }, [playing, group]);
}
export function usePlayer(
  serial: number,
  d: string,
  s: Scene,
  p: Prefs,
  m: Manifest,
  characters: any[],
  auto: boolean,
  next: () => void,
) {
  const [playing, play] = useState(auto),
    [iteration, set] = useState(0),
    [fraction, update] = useState(0),
    [english, show] = useState(!auto),
    [warning, warn] = useState(""),
    [talking, talk] = useState(false);
  const counted = useRef("");
  const active = useRef(playing),
    started = useRef(auto),
    callback = useRef(next),
    audio = useRef<HTMLAudioElement | null>(null),
    volume = useRef(p.volume);
  callback.current = next;
  volume.current = p.volume;
  useMusic(d, m, s, p, playing, talking);
  useEffect(() => {
    started.current = auto;
    play(auto);
    active.current = auto;
  }, [serial]);
  useEffect(() => {
    if (audio.current) audio.current.volume = p.volume;
  }, [p.volume]);
  useEffect(() => {
    active.current = playing;
    if (playing) {
      if (audio.current) audio.current.play().catch(() => {});
      else window.speechSynthesis?.resume();
    } else {
      audio.current?.pause();
      if (window.speechSynthesis?.speaking) speechSynthesis.pause();
    }
  }, [playing]);
  useEffect(() => {
    let dead = false,
      url = "",
      timer = 0;
    const synth = window.speechSynthesis;
    const parts = segments(s, p.mode),
      lengths = parts.map((x) => Math.max(1.7, x.text.length / 13) / p.speed);

    const report = (n: number, r: number) => update((n + r) / parts.length);
    async function wait(ms: number, step?: (r: number) => void) {
      return new Promise<void>((resolve) => {
        let elapsed = 0,
          prev = performance.now();
        function tick(now: number) {
          if (dead) return;
          if (active.current) elapsed += now - prev;
          prev = now;
          step?.(Math.min(1, elapsed / ms));
          if (elapsed >= ms) resolve();
          else timer = requestAnimationFrame(tick);
        }
        timer = requestAnimationFrame(tick);
      });
    }
    async function run() {
      update(0);
      warn("");
      show(!started.current);
      talk(false);
      if (!started.current) return;
      await wait(100);
      if (dead) return;
      const playId = serial + "/" + iteration;
      if (counted.current !== playId) {
        counted.current = playId;
        await record(key(d, s.id), "Play");
        if (dead) return;
      }
      show(false);
      for (const [i, n] of parts.entries()) {
        if (dead) return;
        if (n.language === "en-US") show(true);
        let ok = false;
        if (p.mode !== 3 && n.audio_file) {
          const b = await asset(d, n.audio_file);
          if (dead) return;
          if (!active.current) await wait(1);
          if (dead) return;
          if (b) {
            url = URL.createObjectURL(b);
            const a = (audio.current = new Audio(url));
            a.volume = volume.current;
            a.playbackRate = p.speed;
            talk(true);
            ok = await new Promise<boolean>((resolve) => {
              a.onended = () => resolve(true);
              a.onerror = () => resolve(false);
              a.ontimeupdate = () => {
                if (!dead && a.duration) report(i, a.currentTime / a.duration);
              };
              a.play().catch(() => resolve(false));
            });
            if (dead) return;
            a.pause();
            audio.current = null;
            URL.revokeObjectURL(url);
            url = "";
          }
        }
        if (!ok && synth && p.mode !== 3 && !dead) {
          const u = new SpeechSynthesisUtterance(n.text);
          u.lang = n.language;
          u.volume = volume.current;
          u.rate = p.speed;
          const profile =
            n.voice_profile ??
            characters.find((c) => c.id === n.speaker_id)?.voice_profile;
          const spec =
            typeof profile === "string" ? m.voice_profiles[profile] : profile;
          const name =
            p.voices[JSON.stringify([d, n.speaker_id, n.language])] ||
            p.voices[n.language] ||
            (typeof spec === "string" ? spec : spec?.[n.language]);
          const voices = synth
            .getVoices()
            .filter((v) => v.lang.startsWith(n.language.slice(0, 2)));
          u.voice =
            voices.find((v) => v.name === name) ??
            voices.find((v) => v.localService) ??
            voices[0] ??
            null;
          if (!navigator.onLine && u.voice && !u.voice.localService)
            warn("Voice unavailable offline. Choose a local voice.");
          else {
            talk(true);
            ok = await new Promise<boolean>((resolve) => {
              let elapsed = 0,
                last = performance.now();
              function tick(now: number) {
                if (dead) return;
                if (active.current) elapsed += now - last;
                last = now;
                report(i, Math.min(0.96, elapsed / 1000 / lengths[i]));
                if (elapsed > Math.max(6000, lengths[i] * 3000)) {
                  resolve(false);
                  synth.cancel();
                } else timer = requestAnimationFrame(tick);
              }
              u.onend = () => resolve(true);
              u.onerror = () => resolve(false);
              timer = requestAnimationFrame(tick);
              synth.speak(u);
            });
            cancelAnimationFrame(timer);
          }
        }
        if (dead) return;
        talk(false);
        if (!ok) {
          if (p.mode !== 3)
            warn(
              navigator.onLine
                ? "Voice unavailable. Showing captions."
                : "Voice unavailable offline. Choose a local voice.",
            );
          await wait(lengths[i] * 1000, (r) => report(i, r));
        }
        if (dead) return;
        report(i, 1);
        if (i < parts.length - 1) await wait(460);
      }
      show(true);
      await wait(850);
      if (!dead) {
        play(false);
        callback.current();
      }
    }
    run();
    return () => {
      dead = true;
      cancelAnimationFrame(timer);
      audio.current?.pause();
      audio.current = null;
      if (url) URL.revokeObjectURL(url);
      synth?.cancel();
    };
  }, [serial, iteration, p.speed, p.mode]);
  function replay() {
    started.current = true;
    play(true);
    set((i) => i + 1);
  }
  return {
    iteration,
    playing,
    replay,
    toggle: () =>
      !started.current || (!playing && fraction === 1)
        ? replay()
        : play(!playing),
    fraction,
    english,
    warning,
  };
}
