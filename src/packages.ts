import {
  ZipReader,
  ZipWriter,
  BlobReader,
  BlobWriter,
  configure,
  type FileEntry,
} from "@zip.js/zip.js";
import { z } from "zod";
import * as schema from "./schema";
import {
  db,
  table,
  list,
  asset,
  encodeFile,
  putFile,
  activate,
  clearData,
  indexStory,
} from "./db";
configure({ useWebWorkers: false });
export const types: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  json: "application/json",
};
const mime = (p: string) => types[p.split(".").pop()!.toLowerCase()];
function check(ok: unknown, p: string) {
  if (!ok) throw Error("Invalid or missing: " + p);
}
function unique(xs: { id: string }[]) {
  const set = new Set(xs.map((x) => x.id));
  check(set.size === xs.length, "duplicate ID");
  return set;
}
export async function media(blob: Blob) {
  const url = URL.createObjectURL(blob);
  try {
    if (blob.type.startsWith("image/")) {
      const img = new Image();
      img.src = url;
      await img.decode();
    } else
      await new Promise<void>((resolve, reject) => {
        const a = new Audio();
        a.preload = "metadata";
        a.onloadedmetadata = () => resolve();
        a.onerror = () => reject(Error("Unsupported audio"));
        a.src = url;
      });
  } finally {
    URL.revokeObjectURL(url);
  }
}
const json = (x: unknown) =>
  new Blob([JSON.stringify(x)], { type: "application/json" });
async function history() {
  return {
    progress: await table("progress").toArray(),
    events: await table("review_events").toArray(),
  };
}
export function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export async function pack(id?: string) {
  if (id === "") return save(json(await history()), "history.json");
  const zip = new ZipWriter(new BlobWriter("application/zip"));
  const sets = id
    ? [await table("datasets").get(id)]
    : await table("datasets").toArray();
  const add = (p: string, b: Blob) =>
    zip.add(p, new BlobReader(b), { level: 0 });
  if (!id)
    await add(
      "backup.json",
      json({
        ...(await history()),
        count: sets.length,
        active: sets.find((x: any) => x.active)?.id,
        settings: await table("settings").get("prefs"),
      }),
    );
  for (const [i, d] of sets.entries()) {
    const pre = id ? "" : i + "/",
      m = d.manifest;
    await add(pre + "manifest.json", json(m));
    for (const [t, file] of [
      ["characters", m.character_file],
      ["vocabulary", m.vocabulary_file],
      ["scenes", m.scenes_file],
    ])
      await add(pre + file, json(await list(t, d.id).toArray()));
    for (const [, p] of (await list(
      "assets",
      d.id,
    ).primaryKeys()) as string[][])
      await add(pre + p, await asset(d.id, p));
  }
  save(await zip.close(), id ? "dataset.zip" : "flash-backup.zip");
}
const date = z.coerce.date();
const backup = z.object({
  count: z.number().int().min(0).max(500),
  active: z.string().optional(),
  settings: z
    .object({
      id: z.literal("prefs"),
      mode: z.number().int().min(0).max(3),
      volume: z.number().min(0).max(1),
      music: z.number().min(0).max(1),
      speed: z.number().min(0.5).max(2),
      motion: z.boolean(),
      repeatAll: z.boolean().default(false),
      voices: z.record(z.string(), z.string()),
    })
    .optional(),
  progress: z.array(
    z
      .object({
        scene_id: z.string(),
        review_count: z.number(),
        exposure_count: z.number(),
        last_viewed_at: date.optional(),
        last_reviewed_at: date.optional(),
        next_review_at: date.optional(),
        planned_delivery_at: date.optional(),
        fsrs_state: z
          .object({
            due: date,
            last_review: date.optional(),
            difficulty: z.number(),
            stability: z.number(),
            state: z.number(),
          })
          .passthrough()
          .optional(),
      })
      .passthrough(),
  ),
  events: z.array(
    z.object({
      id: z.number(),
      scene_id: z.string(),
      action: z.enum(["View", "Play", "Listen", "Good", "Again"]),
      timestamp: date,
      playback_completion: z.number(),
    }),
  ),
});
export async function unpack(file: Blob, status: (s: string) => void) {
  const zip = new ZipReader(new BlobReader(file)),
    files = new Map<string, FileEntry>(),
    stages: string[] = [];
  try {
    let total = 0;
    for await (const e of zip.getEntriesGenerator()) {
      const p = e.filename;
      schema.safePath.parse(e.directory ? p.replace(/\/$/, "") : p);
      if (e.directory) continue;
      total += e.uncompressedSize;
      check(
        !e.encrypted &&
          !files.has(p) &&
          files.size < 30000 &&
          Object.hasOwn(types, p.split(".").pop()!.toLowerCase()) &&
          e.uncompressedSize <= (p.endsWith(".json") ? 50 : 150) * 1024 ** 2 &&
          total < 4 * 1024 ** 3,
        p,
      );
      files.set(p, e);
    }
    async function read(p: string) {
      const e = files.get(p);
      check(e, p);
      files.delete(p);
      return e!.getData(new BlobWriter(mime(p)), { checkSignature: true });
    }
    async function data(p: string) {
      check(p.endsWith(".json"), p);
      return JSON.parse(await (await read(p)).text());
    }
    const restore = files.has("backup.json")
      ? backup.parse(await data("backup.json"))
      : null;
    if (
      restore &&
      !confirm("Replace all local datasets and history with this backup?")
    )
      throw Error("Restore cancelled");
    const sets: {
      id: string;
      m: schema.Manifest;
      stage: string;
      characters: z.infer<typeof schema.characters>;
      words: schema.Word[];
      scenes: schema.Scene[];
    }[] = [];
    let done = 0;
    for (let i = 0; i < (restore?.count ?? 1); i++) {
      const pre = restore ? i + "/" : "",
        m = schema.manifest.parse(await data(pre + "manifest.json")),
        d = m.dataset_id;
      const characters = schema.characters.parse(
          await data(pre + m.character_file),
        ),
        words = schema.vocabulary.parse(await data(pre + m.vocabulary_file)),
        scenes = schema.scenes.parse(await data(pre + m.scenes_file));
      const c = unique(characters),
        v = unique(words),
        music = unique(m.music_tracks);
      unique(scenes);
      function ref(p: string | null | undefined, type: string) {
        if (p != null)
          check(files.has(pre + p) && mime(p)?.startsWith(type), p);
      }
      for (const x of characters) ref(x.illustration_reference, "image");
      for (const x of m.music_tracks) ref(x.path, "audio");
      for (const s of scenes) {
        check(
          s.character_ids.every((x) => c.has(x)) &&
            s.target_vocabulary_ids.every((x) => v.has(x)) &&
            (!s.music_id || music.has(s.music_id)),
          s.id,
        );
        ref(s.illustration, "image");
        for (const n of s.narration_segments) {
          ref(n.audio_file, "audio");
          check(
            !n.speaker_id || n.speaker_id === "narrator" || c.has(n.speaker_id),
            s.id,
          );
        }
      }
      const stage = ":" + crypto.randomUUID();
      stages.push(stage);
      for (const p of files.keys())
        if (p.startsWith(pre)) {
          const blob = await read(p);
          if (p.endsWith(".json")) JSON.parse(await blob.text());
          else await media(blob);
          await putFile(stage, p.slice(pre.length), await encodeFile(blob));
          done += blob.size;
          status("Importing " + Math.round((done / total) * 100) + "%");
        }
      sets.push({ id: d, m, stage, characters, words, scenes });
    }
    unique(sets);
    check(!files.size, "backup paths");
    if (restore?.active)
      check(
        sets.some((s) => s.id === restore.active),
        "active dataset",
      );
    await db.transaction("rw", db.tables, async () => {
      if (restore) {
        for (const t of db.tables) if (t.name !== "assets") await t.clear();
        await table("assets").where("dataset_id").noneOf(stages).delete();
        await table("progress").bulkPut(restore.progress);
        await table("review_events").bulkPut(restore.events);
        await table("settings").put({ id: "seed" });
        if (restore.settings) await table("settings").put(restore.settings);
      }
      for (const { id, m, stage, characters, words, scenes } of sets) {
        await clearData(id);
        await table("datasets").put({
          id,
          manifest: m,
          version: m.dataset_version,
          name: m.dataset_name,
          created_at: new Date(),
          imported_at: new Date(),
          active: false,
        });
        for (const [name, items] of Object.entries({
          characters,
          vocabulary: words,
          scenes,
        }))
          await table(name).bulkPut(
            items.map((x) => ({ ...x, dataset_id: id })),
          );
        await indexStory(id);
        for (const [, p] of (await list(
          "assets",
          stage,
        ).primaryKeys()) as string[][]) {
          const staged = await table("assets").get([stage, p]);
          await table("assets").put({ ...staged, dataset_id: id });
          await table("assets").delete([stage, p]);
        }
      }
      await activate(restore?.active ?? sets[0]?.id);
    });
  } finally {
    await zip.close();
    for (const d of stages) await list("assets", d).delete();
  }
}
