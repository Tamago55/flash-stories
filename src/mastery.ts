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
  // IndexedDB returns newest first. A completed day stays earned even after extra practice.
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i],
      id = ids.get(e.scene_id);
    if (!id || !["Good", "Again", "Listen"].includes(e.action)) continue;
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
