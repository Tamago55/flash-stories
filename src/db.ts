import Dexie from "dexie";
import { createEmptyCard, fsrs, Rating } from "ts-fsrs";
import type { Scene } from "./schema";
export const db = new Dexie("FlashStories");
const content = "[dataset_id+id],dataset_id";
db.version(1).stores({
  datasets: "id",
  characters: content,
  vocabulary: content,
  scenes: content,
  assets: content,
  progress: "scene_id",
  review_events: "++id,timestamp",
  settings: "id",
});
export const table = (s: string) => db.table(s),
  list = (s: string, d: string) => table(s).where("dataset_id").equals(d);
export const key = (d: string, s: string) => JSON.stringify([d, s]);
export const asset = async (d: string, p: string) =>
  (await table("assets").get([d, p]))?.blob as Blob;
export async function putFile(d: string, path: string, blob: Blob) {
  await table("assets").put({
    dataset_id: d,
    id: path,
    path,
    blob,
    size: blob.size,
    mime_type: blob.type,
  });
}
export async function activate(id: string) {
  await table("datasets")
    .toCollection()
    .modify((x) => {
      x.active = x.id === id;
    });
}
export async function clearData(d: string) {
  for (const t of ["characters", "vocabulary", "scenes", "assets"])
    await list(t, d).delete();
  await table("datasets").delete(d);
}
const scheduler = fsrs();
export async function record(
  scene_id: string,
  action = "View",
  playback_completion = 0,
) {
  const p = table("progress"),
    e = table("review_events");
  await db.transaction("rw", p, e, async () => {
    const now = new Date(),
      x = (await p.get(scene_id)) ?? {
        scene_id,
        exposure_count: 0,
        review_count: 0,
      };
    if (action === "View" || action === "Play") {
      x.exposure_count++;
      x.last_viewed_at = now;
    } else {
      const card = scheduler.next(
        x.fsrs_state ?? createEmptyCard(now),
        now,
        action === "Good" ? Rating.Good : Rating.Again,
      ).card;
      Object.assign(x, {
        fsrs_state: card,
        next_review_at: card.due,
        planned_delivery_at: card.due,
        last_reviewed_at: now,
        review_count: x.review_count + 1,
        weak: action === "Again",
      });
    }
    await p.put(x);
    await e.add({ scene_id, action, timestamp: now, playback_completion });
  });
}
export const day = 86400000;
export function spread(records: any[], volume: number, now: number) {
  const backlog = records
    .filter((x) => +x.planned_delivery_at < now - day)
    .sort((a, b) => a.next_review_at - b.next_review_at);
  const capacity = Math.max(
    1,
    Math.ceil(volume / 10),
    Math.ceil(backlog.length / 7),
  );
  return backlog.map((x, i) => ({
    ...x,
    planned_delivery_at: new Date(now + Math.floor(i / capacity) * day),
  }));
}
export async function plan() {
  const p = table("progress"),
    e = table("review_events"),
    now = Date.now();
  await db.transaction("rw", p, e, async () => {
    const volume = await e
      .where("timestamp")
      .above(new Date(now - day * 10))
      .filter((x) => x.action === "Good" || x.action === "Again")
      .count();
    await p.bulkPut(spread(await p.toArray(), volume, now));
  });
}
export function feed(
  scenes: Scene[],
  progress: Map<string, any>,
  recent: string[],
  turn = recent.length,
) {
  const rank = (s: Scene) => {
    const x = progress.get(s.id),
      i = recent.indexOf(s.id);
    if (i >= 0) return 20 - i;
    const due = +x?.planned_delivery_at <= Date.now();
    const group = due ? 0 : !x?.review_count ? 1 : x.weak ? 2 : 3;
    return (
      (group === 3 ? 4 : (group + 3 - (turn % 3)) % 3) +
      (x?.last_viewed_at ? +x.last_viewed_at / 1e13 : 0)
    );
  };
  return [...scenes].sort((a, b) => rank(a) - rank(b));
}
