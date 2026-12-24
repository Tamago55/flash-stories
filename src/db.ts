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
// Keep Blob/File objects out of IndexedDB writes on mobile browsers.
// Older databases can still contain native Blobs.
export async function asset(d: string, p: string): Promise<Blob> {
  const row = await table("assets").get([d, p]);
  if (!row) throw Error("Missing media: " + p);
  if (row.bundled && d === "berlin" && /^illustrations\/[012]\.jpg$/.test(p)) {
    const response = await fetch("./" + p.split("/")[1]);
    if (!response.ok) throw Error("Sample image unavailable");
    return response.blob();
  }
  return row.blob ?? new Blob([row.bytes], { type: row.mime_type });
}
// Finish asynchronous file reads before opening a write transaction.
export async function encodeFile(blob: Blob) {
  return {
    bytes: await blob.arrayBuffer(),
    mime_type: blob.type,
    size: blob.size,
  };
}
export async function putFile(
  d: string,
  path: string,
  file: Awaited<ReturnType<typeof encodeFile>>,
) {
  await table("assets").put({ dataset_id: d, id: path, path, ...file });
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
  await table("stories").delete(d);
  await list("episodes", d).delete();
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
  return db.transaction("rw", p, e, async () => {
    const now = new Date(),
      x = (await p.get(scene_id)) ?? {
        scene_id,
        exposure_count: 0,
        review_count: 0,
      };
    if (action === "View" || action === "Play") {
      x.exposure_count++;
      x.last_viewed_at = now;
    } else if (action !== "Listen") {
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
    const event = { scene_id, action, timestamp: now, playback_completion };
    const id = await e.add(event);
    return { ...event, id };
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
    const due = +x?.planned_delivery_at <= Date.now();
    // In short stories a due review can re-enter after one other sentence.
    if (i === 0 || (i > 0 && !due)) return 20 - i;
    const group = due ? 0 : !x?.review_count ? 1 : x.weak ? 2 : 3;
    return (
      (group === 3 ? 4 : (group + 3 - (turn % 3)) % 3) +
      (x?.last_viewed_at ? +x.last_viewed_at / 1e13 : 0)
    );
  };
  return [...scenes].sort((a, b) => rank(a) - rank(b));
}

// A portable dataset owns one story. Episodes are local to that story.
export async function indexStory(datasetId: string) {
  const dataset = await table("datasets").get(datasetId);
  const info = dataset.manifest.story ?? {
    id: datasetId,
    title: dataset.name,
    kind: "listening",
  };
  const scenes: Scene[] = await list("scenes", datasetId).sortBy("sequence");
  const episodes = new Map<
    string,
    { dataset_id: string; id: string; sequence: number; count: number }
  >();
  for (const scene of scenes) {
    const record = episodes.get(scene.episode_id) ?? {
      dataset_id: datasetId,
      id: scene.episode_id,
      sequence: scene.sequence,
      count: 0,
    };
    record.count++;
    episodes.set(record.id, record);
  }
  await list("episodes", datasetId).delete();
  await table("episodes").bulkPut([...episodes.values()]);
  await table("stories").put({
    ...info,
    dataset_id: datasetId,
    episode_count: episodes.size,
  });
  await table("datasets").update(datasetId, { "manifest.story": info });
}
db.version(2)
  .stores({
    stories: "dataset_id,kind,id",
    episodes: content,
    scenes: content + ",[dataset_id+episode_id]",
  })
  .upgrade(async (tx) => {
    for (const id of await tx.table("datasets").toCollection().primaryKeys())
      await indexStory(String(id));
  });
