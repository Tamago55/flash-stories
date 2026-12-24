import { source } from "./schema";
import { enableMusic, useMusic } from "./music";
import { useEffect, useRef, useState } from "react";
import { asset, key, record } from "./db";
import type { Manifest, Scene } from "./schema";
export const modes = ["Smart Feed", "Continuous Viewing"];
export const audioModes = (m?: Manifest) => [
  source(m).name + " → English",
  source(m).name + " → English → " + source(m).name,
  source(m).name + " only",
  "Audio off",
];
export const defaults = {
  id: "prefs",
  mode: 0,
  volume: 0.9,
  music: 0.24,
  speed: 1,
  motion: true,
  repeatAll: false,
  voices: {} as Record<string, string>,
};
export type Prefs = typeof defaults;
export function segments(s: Scene, mode: number, m?: Manifest) {
  const lang = source(m).locale;
  return (
    mode === 1 ? [lang, "en-US", lang] : mode === 2 ? [lang] : [lang, "en-US"]
  ).flatMap((language) => {
    const parts = s.narration_segments.filter((x) => x.language === language);
    return parts.length
      ? parts
      : [
          {
            language,
            text: language === lang ? s.german_text : s.english_text,
            audio_file: null,
            speaker_id: s.character_ids[0],
          } as Scene["narration_segments"][number],
        ];
  });
}
export function usePlayer(
  serial: number,
  d: string,
  s: Scene,
  p: Prefs,
  m: Manifest,
  characters: any[],
  auto: boolean,
  next: () => boolean,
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
  const music = useMusic(d, m, s, p.mode === 3 ? 0 : p.music, playing, talking);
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
    const parts = segments(s, p.mode, m),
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
        if (!callback.current()) play(false);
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
    enableMusic();
    started.current = true;
    play(true);
    set((i) => i + 1);
  }
  return {
    ...music,
    iteration,
    playing,
    replay,
    toggle: () => {
      if (!playing) enableMusic();
      return !started.current || (!playing && fraction === 1)
        ? replay()
        : play(!playing);
    },
    fraction,
    english,
    warning,
  };
}
