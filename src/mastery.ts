import { fsrs } from "ts-fsrs";
import type { Data } from "./main";
const model = fsrs().model;
export const localDay = (t: Date) =>
  Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / 86400000;
export function mastery(
  {
    scenes,
    d,
    events,
    progress,
  }: Pick<Data, "scenes" | "d" | "events" | "progress">,
  today: number,
) {
  const ids = new Map(scenes.map((s) => [JSON.stringify([d, s.id]), s.id]));
  const last = new Map<string, number>(),
    fullDays = new Set<number>(),
    done = new Set<string>();
  let day = -1;
  // A backup may group events by sentence. Break timestamp ties by insertion order.
  const ordered = events
    .filter((e) => ids.has(e.scene_id) && ["Good", "Again"].includes(e.action))
    .reverse()
    .sort((a, b) => +a.timestamp - +b.timestamp || a.id - b.id);
  for (const e of ordered) {
    const id = ids.get(e.scene_id);
    if (!id) continue;
    const date = localDay(e.timestamp);
    if (date > today) continue;
    if (date !== day) {
      done.clear();
      day = date;
    }
    if (e.action === "Again") {
      done.delete(id);
      last.delete(id);
    } else {
      done.add(id);
      last.set(id, date);
    }
    if (done.size === ids.size) fullDays.add(day);
  }
  let run = 0,
    best = 0,
    previous = -2;
  for (const date of [...fullDays].sort((a, b) => a - b)) {
    run = date === previous + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    previous = date;
  }
  const scores = new Map<string, number>();
  for (const { id } of scenes) {
    const date = last.get(id),
      card = progress.get(id)?.fsrs_state;
    const memory = card?.stability ? card : { stability: 1, difficulty: 5 };
    scores.set(
      id,
      date === undefined
        ? 0
        : date === today
          ? 100
          : Math.min(
              99,
              Math.round(100 * model.forgettingCurve(memory, today - date)),
            ),
    );
  }
  return {
    scores,
    streak: previous >= today - 1 ? run : 0,
    hall: best >= 5,
    earned: fullDays.has(today),
  };
}
export function summary(items: { id: string }[], scores: Map<string, number>) {
  const values = items.map((x) => scores.get(x.id) ?? 0);
  const count = values.filter((x) => x === 100).length;
  return {
    count,
    percent: Math.floor(
      values.reduce((a, b) => a + b, 0) / Math.max(1, items.length),
    ),
  };
}

// Search once around the story, starting with the requested episode.
export function unfinishedEpisode(
  episodes: { id: string }[],
  scenes: { id: string; episode_id: string }[],
  scores: Map<string, number>,
  start: string,
) {
  const remaining = new Set(
    scenes.filter((s) => scores.get(s.id) !== 100).map((s) => s.episode_id),
  );
  const index = Math.max(
    0,
    episodes.findIndex((e) => e.id === start),
  );
  for (let i = 0; i < episodes.length; i++) {
    const id = episodes[(index + i) % episodes.length].id;
    if (remaining.has(id)) return id;
  }
}
