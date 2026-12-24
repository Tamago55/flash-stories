import { source } from "./schema";
import { Library } from "./library";
import { localDay, mastery, summary, unfinishedEpisode } from "./mastery";
import { enableMusic } from "./music";
import { activate } from "./db";
import { Progress } from "./progress";
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  ChartNoAxesColumn,
  Settings,
  Layers,
  ChevronDown,
  ChevronUp,
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Check,
  Undo2,
  Shuffle,
  Infinity as Loop,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { table, list, key, record, asset, plan, feed } from "./db";
import { seed } from "./sample";
import type { Scene, Word, Manifest } from "./schema";
import { usePlayer, modes, audioModes, defaults, type Prefs } from "./player";
import { Manager } from "./manager";
import "./style.css";
async function load() {
  await plan();
  const sets = await table("datasets").toArray(),
    set = sets.find((x) => x.active) ?? sets[0],
    d: string = set?.id ?? "";
  const scenes: Scene[] = await list("scenes", d).sortBy("sequence"),
    words: Word[] = await list("vocabulary", d).toArray(),
    characters = await list("characters", d).toArray(),
    events = await table("review_events").reverse().toArray();
  const progress = new Map<string, any>();
  for (const x of await table("progress").toArray()) {
    const [dataset, id] = JSON.parse(x.scene_id);
    if (dataset === d) progress.set(id, x);
  }
  return {
    sets,
    d,
    stories: await table("stories").toArray(),
    episodes: await list("episodes", d).sortBy("sequence"),
    m: set?.manifest as Manifest,
    scenes,
    words,
    characters,
    events,
    progress,
    prefs: ((await table("settings").get("prefs")) ?? defaults) as Prefs,
  };
}
export type Data = Awaited<ReturnType<typeof load>>;
const pages = ["", "Stories", "Progress", "Settings"];
function Picture({
  d,
  s,
  fraction = 0,
  motion = false,
}: {
  d: string;
  s: Scene;
  fraction?: number;
  motion?: boolean;
}) {
  const [src, set] = useState("");
  useEffect(() => {
    let url = "",
      dead = false;
    asset(d, s.illustration).then((b) => {
      if (!dead && b) set((url = URL.createObjectURL(b)));
    });
    return () => {
      dead = true;
      URL.revokeObjectURL(url);
    };
  }, [d, s]);
  return src ? (
    <img
      alt={s.episode_id}
      src={src}
      style={{
        animationName: motion ? s.animation : "none",
        animationDelay: -fraction + "s",
      }}
    />
  ) : null;
}
function App({ initial }: { initial: Data }) {
  const [data, change] = useState(initial),
    [page, go] = useState(initial.d ? 1 : 3),
    [p, prefs] = useState(initial.prefs),
    [mode, choose] = useState(0),
    [shuffle, setShuffle] = useState(false),
    [episode, story] = useState(""),
    [past, history] = useState<string[]>([]),
    [auto, start] = useState(false),
    [serial, bump] = useState(0);
  const { scenes, d, progress, characters, words, events } = data;
  const [today, setToday] = useState(() => localDay(new Date()));
  useEffect(() => {
    const refresh = () => setToday(localDay(new Date()));
    const timer = setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const line = scenes.filter((x) => !episode || x.episode_id === episode);
  const order =
    mode === 0
      ? feed(
          line,
          progress,
          past.slice(0, Math.min(8, line.length - 1)),
          serial,
        )
      : line;
  const bag = useRef<string[]>([]);
  function randomScene(pool: Scene[], previous?: string) {
    if (!bag.current.length) {
      const ids = pool.map((x) => x.id);
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      if (ids.length > 1 && ids[0] === previous)
        [ids[0], ids[1]] = [ids[1], ids[0]];
      bag.current = ids;
    }
    return bag.current.shift()!;
  }
  const [id, select] = useState<string | undefined>(order[0]?.id);
  const s = order.find((x) => x.id === id) ?? order[0];
  const pending = useRef(false);
  function open(n: number) {
    window.scrollTo(0, 0);
    go(n);
    start(false);
    if (n !== 0) load().then(change);
  }
  function begin(n: number, e = episode, first?: string) {
    enableMusic();
    choose(n);
    history([]);
    bag.current = [];
    if (n === 0) {
      const { scores } = mastery(data, localDay(new Date()));
      const target =
        e ||
        unfinishedEpisode(data.episodes, scenes, scores, "") ||
        scenes[0].episode_id;
      const pool = scenes.filter((x) => x.episode_id === target);
      const remaining = pool.filter((x) => scores.get(x.id) !== 100);
      story(target);
      select(
        first ?? feed(remaining.length ? remaining : pool, progress, [])[0].id,
      );
    } else {
      const scope = p.repeatAll ? "" : e;
      story(scope);
      const pool = scenes.filter((x) => !scope || x.episode_id === scope);
      const startPool = e ? pool.filter((x) => x.episode_id === e) : pool;
      select(shuffle && scope === e ? randomScene(pool) : startPool[0].id);
    }
    go(0);
    start(true);
    bump((x) => x + 1);
  }
  function edit(x: Partial<Prefs>) {
    const value = { ...p, ...x };
    prefs(value);
    table("settings").put(value);
  }
  async function reload() {
    const x = await load();
    change(x);
    prefs(x.prefs);
    choose(0);
    story("");
    history([]);
    select(x.scenes[0]?.id);
  }
  async function move(dir: number, action?: string, r = 0) {
    if (pending.current) return;
    pending.current = true;
    try {
      if (action) {
        const event = await record(key(d, s.id), action, r);
        events.unshift(event);
        progress.set(s.id, await table("progress").get(key(d, s.id)));
      }
      const prev = dir < 0 && past.length,
        stack = prev ? past.slice(1) : [s.id, ...past].slice(0, 80);
      let next: string;
      if (mode === 0 && action) {
        const { scores } = mastery(data, localDay(new Date()));
        const target = unfinishedEpisode(
          data.episodes,
          scenes,
          scores,
          s.episode_id,
        );
        if (!target) {
          open(1);
          return;
        }
        if (target !== s.episode_id) {
          story(target);
          stack.length = 0;
        }
        const remaining = scenes.filter(
          (x) => x.episode_id === target && scores.get(x.id) !== 100,
        );
        next = feed(
          remaining,
          progress,
          stack.slice(0, Math.min(8, remaining.length - 1)),
          serial + 1,
        )[0].id;
      } else if (mode === 1 && !shuffle) {
        next = order[(order.indexOf(s) + dir + order.length) % order.length].id;
      } else if (prev) {
        next = past[0];
      } else if (mode === 1) {
        next = randomScene(line, s.id);
      } else {
        next = feed(
          line,
          progress,
          stack.slice(0, Math.min(8, line.length - 1)),
          serial + 1,
        )[0].id;
      }
      history(stack);
      select(next);
      start(true);
      bump((x) => x + 1);
    } finally {
      pending.current = false;
    }
  }
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    const update = () => setVoices(window.speechSynthesis?.getVoices() ?? []);
    update();
    window.speechSynthesis?.addEventListener("voiceschanged", update);
    return () =>
      window.speechSynthesis?.removeEventListener("voiceschanged", update);
  }, []);
  return (
    <>
      <header>
        <div>
          <strong>
            <img src="./icon.svg" />
            Flash Stories
          </strong>
          <nav>
            {[BookOpen, ChartNoAxesColumn, Settings].map((Icon, index) => {
              const i = index + 1;
              return (
                <button
                  key={i}
                  className={(page || 1) === i ? "on" : ""}
                  onClick={() => open(i)}
                >
                  <Icon />
                  {pages[i]}
                </button>
              );
            })}
          </nav>
        </div>
      </header>
      <main>
        {page === 0 && s ? (
          <Reader
            serial={serial}
            repeatAll={!episode}
            setRepeatAll={(all) => {
              bag.current = [];
              history([]);
              story(all ? "" : s.episode_id);
              edit({ repeatAll: all });
            }}
            shuffle={shuffle}
            toggleShuffle={() => {
              bag.current = [];
              history([]);
              setShuffle(!shuffle);
            }}
            {...{ s, p, edit, move, data, mode, begin, auto, open }}
          />
        ) : page === 1 && s ? (
          <>
            <div className="title">
              <h1>Stories</h1>
              <small>
                {data.episodes.length} episodes · {scenes.length} sentences
              </small>
            </div>
            {
              <label>
                Story
                <select
                  value={d}
                  onChange={async (e) => {
                    await activate(e.target.value);
                    await reload();
                  }}
                >
                  {data.stories.map((set) => (
                    <option key={set.dataset_id} value={set.dataset_id}>
                      {set.title} · {set.kind}
                    </option>
                  ))}
                </select>
              </label>
            }
            <Library key={d} data={data} today={today} begin={begin} />
            <a
              className="sample"
              href="https://github.com/Tamago55/flash-stories/releases/download/sample-v1/Berlin-Diaries.zip"
            >
              Download sample ZIP
            </a>
            {
              <small>
                Music by Kevin MacLeod ·{" "}
                <a href="https://incompetech.com/">Incompetech</a> ·{" "}
                <a href="https://creativecommons.org/licenses/by/4.0/">
                  CC BY 4.0
                </a>{" "}
                · <a href="./music_attributions.json">Track credits</a>
              </small>
            }
          </>
        ) : page === 2 ? (
          <Progress data={data} />
        ) : (
          <>
            <h1>Settings</h1>
            <section className="panel">
              <h2>Playback</h2>
              <label>
                Narration
                <select
                  value={p.mode}
                  onChange={(e) => edit({ mode: +e.target.value })}
                >
                  {audioModes(data.m).map((a, i) => (
                    <option key={i} value={i}>
                      {a}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Speed
                <Speed {...{ edit, p }} />
              </label>
              <label>
                Narration volume
                <Range value={p.volume} change={(volume) => edit({ volume })} />
              </label>
              <label>
                Music volume
                <Range value={p.music} change={(music) => edit({ music })} />
              </label>
              <label>
                Animations
                <input
                  type="checkbox"
                  checked={p.motion}
                  onChange={(e) => edit({ motion: e.target.checked })}
                />
              </label>
              <details>
                <summary>Device voices</summary>
                {[{ id: "", name: "Default" }, ...characters].map((c) => (
                  <div key={c.id}>
                    <h3>{c.name}</h3>
                    {[source(data.m).locale, "en-US"].map((l) => {
                      const k = c.id ? JSON.stringify([d, c.id, l]) : l;
                      return (
                        <label key={l}>
                          {l === "en-US" ? "English" : source(data.m).name}
                          <select
                            value={p.voices[k] ?? ""}
                            onChange={(e) =>
                              edit({
                                voices: { ...p.voices, [k]: e.target.value },
                              })
                            }
                          >
                            <option value="">Automatic</option>
                            {voices
                              .filter((v) => v.lang.startsWith(l.slice(0, 2)))
                              .map((v) => (
                                <option key={v.voiceURI} value={v.name}>
                                  {v.name}
                                  {v.localService ? " · Local" : ""}
                                </option>
                              ))}
                          </select>
                        </label>
                      );
                    })}
                  </div>
                ))}
              </details>
            </section>
            <Manager {...{ data, reload }} />
          </>
        )}
      </main>
    </>
  );
}
function Range({
  value,
  change,
}: {
  value: number;
  change: (v: number) => void;
}) {
  return (
    <input
      aria-label="Volume"
      type="range"
      min="0"
      max="1"
      step=".01"
      value={value}
      onChange={(e) => change(+e.target.value)}
    />
  );
}
function Speed({ p, edit }: { p: Prefs; edit: (x: Partial<Prefs>) => void }) {
  return (
    <select
      aria-label="Speed"
      value={p.speed}
      onChange={(e) => edit({ speed: +e.target.value })}
    >
      {[0.5, 0.75, 1, 1.25, 1.5, 2].map((n) => (
        <option value={n} key={n}>
          {n}×
        </option>
      ))}
    </select>
  );
}
function Reader({
  repeatAll,
  setRepeatAll,
  shuffle,
  toggleShuffle,
  serial,
  s,
  p,
  edit,
  move,
  data,
  mode,
  begin,
  auto,
  open,
}: {
  repeatAll: boolean;
  setRepeatAll: (all: boolean) => void;
  shuffle: boolean;
  toggleShuffle: () => void;
  serial: number;
  s: Scene;
  p: Prefs;
  edit: (x: Partial<Prefs>) => void;
  move: (n: number, a?: string, r?: number) => void;
  data: Data;
  mode: number;
  begin: (n: number) => void;
  auto: boolean;
  open: (n: number) => void;
}) {
  const { d, m, characters, words, scenes } = data;
  const player = usePlayer(serial, d, s, p, m, characters, auto, () => {
    if (mode === 0) return false;
    move(1);
    return true;
  });
  const { playing, toggle, replay, fraction, english, warning } = player;
  const [word, show] = useState<Word>(),
    [menu, setMenu] = useState(false),
    [settings, setSettings] = useState(false);
  const touch = useRef([0, 0]);
  const reader = useRef<HTMLElement>(null);
  React.useLayoutEffect(() => {
    const el = reader.current!;
    const area = el.querySelector<HTMLElement>(".swipe")!;
    function update() {
      area.classList.remove("dense", "compact");
      for (const size of ["dense", "compact"]) {
        if (area.scrollHeight <= area.clientHeight + 1) break;
        area.classList.add(size);
      }
      el.classList.toggle(
        "fits",
        document.documentElement.scrollHeight <= window.innerHeight + 1,
      );
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.visualViewport?.addEventListener("resize", update);
    update();
    return () => {
      observer.disconnect();
      window.visualViewport?.removeEventListener("resize", update);
    };
  }, [serial, warning, player.musicError]);
  useEffect(() => {
    window.scrollTo(0, 0);
    show(undefined);
    setMenu(false);
    setSettings(false);
    for (const x of [1, 2].map(
      (i) => scenes[(scenes.indexOf(s) + i) % scenes.length],
    ))
      for (const path of [
        x.illustration,
        ...x.narration_segments.map((n) => n.audio_file),
      ])
        if (path) asset(d, path).then((b) => b?.slice(0, 65536).arrayBuffer());
  }, [serial]);
  const today = localDay(new Date());
  const { score, episodePercent } = React.useMemo(() => {
    const { scores } = mastery(data, today);
    const group = scenes.filter((x) => x.episode_id === s.episode_id);
    return {
      score: scores.get(s.id),
      episodePercent: summary(group, scores).percent,
    };
  }, [data, serial, today, s]);
  const rate = (good: boolean) => move(1, good ? "Good" : "Again", fraction);
  const Icon = [Layers, Loop][mode];
  const targets = words.filter((w) => s.target_vocabulary_ids.includes(w.id));
  return (
    <article ref={reader}>
      <div className="bar">
        <button
          className="mode"
          onClick={() => {
            setSettings(false);
            setMenu(!menu);
          }}
        >
          <Icon />
          {modes[mode]}
          <ChevronDown size={17} />
        </button>
        <button
          aria-label="Playback settings"
          onClick={() => {
            setMenu(false);
            setSettings(!settings);
          }}
        >
          <SlidersHorizontal />
        </button>
        {menu && (
          <section className="popup">
            {modes.map((x, i) => (
              <button key={i} onClick={() => begin(i)}>
                {x}
              </button>
            ))}
          </section>
        )}
        {settings && (
          <section className="popup right">
            {audioModes(data.m).map((x, i) => (
              <button
                className={i === p.mode ? "on" : ""}
                key={i}
                onClick={() => {
                  edit({ mode: i });
                  setSettings(false);
                }}
              >
                {x}
              </button>
            ))}
          </section>
        )}
      </div>
      <div
        className="swipe"
        onTouchStart={(e) => {
          touch.current = [e.touches[0].clientX, e.touches[0].clientY];
        }}
        onTouchEnd={(e) => {
          if (
            e.touches.length ||
            (e.target as HTMLElement).closest(
              "input,select,.controls,.definition,.arrows",
            )
          )
            return;
          const dx = e.changedTouches[0].clientX - touch.current[0],
            dy = e.changedTouches[0].clientY - touch.current[1];
          if (Math.max(Math.abs(dx), Math.abs(dy)) > 55) {
            if (Math.abs(dx) > Math.abs(dy)) {
              if (mode === 0) rate(dx > 0);
            } else if (reader.current?.classList.contains("fits"))
              move(dy < 0 ? 1 : -1);
          }
        }}
      >
        <div className="stage">
          <div className="film" onClick={toggle}>
            <Picture d={d} s={s} fraction={fraction} motion={p.motion} />
          </div>
          <div className="badge">
            <b>Sentence {score}%</b>
            <span>
              {s.episode_id} · {episodePercent}%
            </span>
          </div>
          <div className="controls">
            <div className="line">
              <div style={{ width: 100 * fraction + "%" }} />
            </div>
            <button aria-label={playing ? "Pause" : "Play"} onClick={toggle}>
              {playing ? (
                <Pause fill="currentColor" />
              ) : (
                <Play fill="currentColor" />
              )}
            </button>
            <button aria-label="Replay" onClick={replay}>
              <RotateCcw />
            </button>
            <button
              aria-label="Mute"
              onClick={() => edit({ volume: p.volume ? 0 : 0.9 })}
            >
              {p.volume ? <Volume2 /> : <VolumeX />}
            </button>
            <Range value={p.volume} change={(volume) => edit({ volume })} />
            <Speed {...{ p, edit }} />
          </div>
          <div className="arrows">
            {[ChevronUp, ChevronDown].map((A, i) => (
              <button
                aria-label={i ? "Next scene" : "Previous scene"}
                key={i}
                onClick={() => move(i ? 1 : -1)}
              >
                <A />
              </button>
            ))}
          </div>
        </div>
        <div className="captions" key={serial + "-" + player.iteration}>
          <h1 lang={source(data.m).locale}>
            {s.german_text.split(/([\p{L}’-]+)/u).map((token, i) => {
              const w = targets.find((w) =>
                [w.lemma, ...w.forms].some(
                  (f) => f.toLowerCase() === token.toLowerCase(),
                ),
              );
              return w ? (
                <button
                  key={i}
                  className="word"
                  onClick={() => show(word === w ? undefined : w)}
                >
                  {token}
                </button>
              ) : (
                token
              );
            })}
          </h1>
          <p style={{ opacity: english ? 1 : 0 }}>{s.english_text}</p>
          {warning && <small>{warning}</small>}
          {word && (
            <section className="definition panel">
              <button aria-label="Close" onClick={() => show(undefined)}>
                <X />
              </button>
              <strong>
                {word.article} {word.lemma}
              </strong>{" "}
              · {word.part_of_speech}
              <div>
                {word.english_meaning}
                {word.plural && " · Plural: " + word.plural}
              </div>
            </section>
          )}
        </div>
      </div>
      {player.musicError && (
        <button className="chip" onClick={player.retryMusic}>
          Tap to enable music
        </button>
      )}
      {mode === 1 ? (
        <div className="listening">
          <select
            aria-label="Repeat range"
            value={repeatAll ? "all" : "episode"}
            onChange={(e) => setRepeatAll(e.target.value === "all")}
          >
            <option value="episode">Repeat episode</option>
            <option value="all">Repeat all episodes</option>
          </select>
          <button
            className="shuffle"
            aria-pressed={shuffle}
            onClick={toggleShuffle}
          >
            <Shuffle /> Shuffle <span>{shuffle ? "On" : "Off"}</span>
          </button>
        </div>
      ) : (
        <div className="actions">
          <button onClick={() => rate(false)}>
            <Undo2 />I don't know
          </button>
          <button onClick={() => rate(true)}>
            <Check />
            Understood
          </button>
        </div>
      )}
    </article>
  );
}
seed()
  .then(load)
  .then((initial) =>
    createRoot(document.getElementById("root")!).render(
      <App initial={initial} />,
    ),
  )
  .catch((e) => {
    document.getElementById("root")!.textContent =
      "Local storage unavailable. " + e.message;
  });
