import { source } from "./schema";
import { useEffect, useState } from "react";
import {
  db,
  indexStory,
  table,
  encodeFile,
  putFile,
  activate,
  clearData,
} from "./db";
import { moods, motions, scenes, type Scene } from "./schema";
import { pack, unpack, media, types } from "./packages";
import type { Data } from "./main";
const image = ".png,.jpg,.jpeg,.webp",
  audio = ".mp3,.ogg,.wav,.aac,.m4a";
async function prepare(file: File, folder: string) {
  const ext = file.name.split(".").pop()!.toLowerCase();
  if (
    !(folder === "illustrations" ? image : audio)
      .split(",")
      .includes("." + ext) ||
    file.size > 150 * 1024 ** 2
  )
    throw Error("Unsupported file type or size");
  const blob = file.slice(0, file.size, types[ext]);
  await media(blob);
  return {
    file: await encodeFile(blob),
    path: folder + "/" + crypto.randomUUID() + "." + ext,
  };
}
export function Manager({
  data,
  reload,
}: {
  data: Data;
  reload: () => Promise<void>;
}) {
  const { sets, d, m, characters } = data;
  const [status, msg] = useState(""),
    [busy, lock] = useState(false),
    [storage, usage] = useState(""),
    [mood, pick] = useState("calm"),
    [scene, edit] = useState<Scene>();
  useEffect(() => {
    navigator.storage
      ?.estimate?.()
      .then(({ usage: u, quota: q }) =>
        usage(
          Math.round((u || 0) / 1e6) +
            " MB used of " +
            ((q || 0) / 1e9).toFixed(1) +
            " GB",
        ),
      );
  }, [data]);
  async function run(fn: () => Promise<unknown>) {
    lock(true);
    msg("Working…");
    try {
      await fn();
      await reload();
      edit(undefined);
      msg("Ready");
    } catch (e) {
      msg(String(e).slice(0, 250));
    } finally {
      lock(false);
    }
  }
  async function music(files: File[]) {
    const tracks = [...m.music_tracks],
      items: Awaited<ReturnType<typeof prepare>>[] = [];
    for (const f of files) {
      const item = await prepare(f, "music");
      items.push(item);
      tracks.push({
        id: crypto.randomUUID(),
        mood: mood as Scene["mood"],
        path: item.path,
      });
    }
    await db.transaction("rw", table("assets"), table("datasets"), async () => {
      for (const x of items) await putFile(d, x.path, x.file);
      await table("datasets").update(d, {
        manifest: { ...m, music_tracks: tracks },
      });
    });
  }
  async function save(form: FormData, s: Scene) {
    const files: Awaited<ReturnType<typeof prepare>>[] = [];
    const value = (k: string) => String(form.get(k) ?? "").trim();
    const updated = {
      ...s,
      german_text: value(source(m).name),
      english_text: value("English"),
      episode_id: value("Episode"),
      sequence: Number(value("Sequence")),
      animation: value("Animation"),
      mood: value("Mood"),
      music_id: value("Track") || null,
      target_vocabulary_ids: form.getAll("Words").map(String),
    };
    const photo = form.get("Image") as File;
    if (photo.size) {
      const item = await prepare(photo, "illustrations");
      files.push(item);
      updated.illustration = item.path;
    }
    for (const [i, language] of (
      [source(m).locale, "en-US"] as const
    ).entries()) {
      const f = form.get(language) as File,
        k = i ? "english_text" : "german_text";
      if (f.size || updated[k] !== s[k] || form.has("reset" + i)) {
        const item = f.size
          ? await prepare(
              f,
              i ? "audio/english" : "audio/" + source(m).name.toLowerCase(),
            )
          : null;
        if (item) files.push(item);
        updated.narration_segments = [
          ...updated.narration_segments.filter((x) => x.language !== language),
          {
            language,
            text: updated[k],
            speaker_id: s.character_ids[0] ?? null,
            audio_file: item?.path ?? null,
          },
        ];
      }
    }
    const [valid] = scenes.parse([updated]);
    await db.transaction("rw", db.tables, async () => {
      for (const f of files) await putFile(d, f.path, f.file);
      await table("scenes").put({ ...valid, dataset_id: d });
      await indexStory(d);
    });
  }
  return (
    <fieldset disabled={busy}>
      <h2>Dataset Manager</h2>
      <p>
        Clearing browser data can erase your stories and learning history. Keep
        a backup on another device.
      </p>
      <small>{storage}</small>
      <output>{status}</output>
      <div className="tools">
        <label className="chip">
          Import ZIP or restore
          <input
            hidden
            type="file"
            accept=".zip"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) run(() => unpack(f, msg));
              e.target.value = "";
            }}
          />
        </label>
        <button onClick={() => run(() => pack(""))}>Export history</button>
        <button onClick={() => run(() => pack())}>Full backup</button>
        <button
          onClick={async () =>
            msg(
              (await navigator.storage?.persist?.())
                ? "Storage protected"
                : "Persistent storage unavailable",
            )
          }
        >
          Keep offline data
        </button>
      </div>
      {sets.map((x) => (
        <section key={x.id} className="panel">
          <strong>
            {x.name} · {x.version}
          </strong>
          <label>
            Story type
            <select
              value={x.manifest.story.kind}
              onChange={(e) => {
                const kind = e.target.value;
                run(() =>
                  db.transaction(
                    "rw",
                    table("datasets"),
                    table("stories"),
                    async () => {
                      await table("datasets").update(x.id, {
                        "manifest.story.kind": kind,
                      });
                      await table("stories").update(x.id, { kind });
                    },
                  ),
                );
              }}
            >
              {["listening", "speaking", "writing", "other"].map((kind) => (
                <option key={kind} value={kind}>
                  {kind[0].toUpperCase() + kind.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <div className="tools">
            <button
              disabled={x.id === d}
              onClick={() => run(() => activate(x.id))}
            >
              {x.id === d ? "Active" : "Use dataset"}
            </button>
            <button onClick={() => run(() => pack(x.id))}>Export ZIP</button>
            <button
              onClick={() => {
                if (
                  confirm("Delete this dataset? Learning history will be kept.")
                )
                  run(() =>
                    db.transaction("rw", db.tables, async () => {
                      await clearData(x.id);
                      if (d === x.id)
                        await activate(sets.find((y) => y.id !== d)?.id);
                    }),
                  );
              }}
            >
              Delete
            </button>
          </div>
        </section>
      ))}
      {d && (
        <>
          <h2>Background music</h2>
          <label>
            Mood
            <select value={mood} onChange={(e) => pick(e.target.value)}>
              {moods.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Add tracks
            <input
              type="file"
              multiple
              accept={audio}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                if (files.length) run(() => music(files));
                e.target.value = "";
              }}
            />
          </label>
          {m.music_tracks
            .filter((t) => t.mood === mood)
            .map((t) => (
              <small key={t.id}>{t.path}</small>
            ))}
          <h2>Scenes</h2>
          <label>
            Edit scene
            <select
              value={scene?.id ?? ""}
              onChange={(e) =>
                edit(data.scenes.find((s) => s.id === e.target.value))
              }
            >
              <option value="">Choose scene</option>
              {data.scenes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.german_text}
                </option>
              ))}
            </select>
          </label>
          <button
            className="chip"
            onClick={() =>
              edit({
                ...data.scenes[0],
                id: crypto.randomUUID(),
                sequence: Math.max(...data.scenes.map((s) => s.sequence)) + 1,
                german_text: "",
                english_text: "",
                illustration: "",
                character_ids: characters.slice(0, 1).map((c) => c.id),
                target_vocabulary_ids: [],
                source_row_ids: [],
                narration_segments: [],
                music_id: null,
              })
            }
          >
            Add scene
          </button>
          {scene && (
            <form
              key={scene.id}
              className="panel"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                run(() => save(f, scene));
              }}
            >
              <label>
                Episode
                <input
                  required
                  name="Episode"
                  defaultValue={scene.episode_id}
                />
              </label>
              <label>
                Sequence
                <input
                  type="number"
                  min="0"
                  required
                  name="Sequence"
                  defaultValue={scene.sequence}
                />
              </label>
              <label>
                {source(m).name}
                <textarea
                  required
                  name={source(m).name}
                  defaultValue={scene.german_text}
                />
              </label>
              <label>
                English
                <textarea
                  required
                  name="English"
                  defaultValue={scene.english_text}
                />
              </label>
              <label>
                Vocabulary
                <select
                  multiple
                  name="Words"
                  defaultValue={scene.target_vocabulary_ids}
                >
                  {data.words.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.lemma}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Illustration
                <input
                  type="file"
                  required={!scene.illustration}
                  name="Image"
                  accept={image}
                />
              </label>
              <small>
                Changing a sentence replaces its narration with device speech
                unless you add a recording.
              </small>
              {[source(m).locale, "en-US"].map((l, i) => (
                <div key={l}>
                  <label>
                    {i ? "English" : source(m).name} audio
                    <input type="file" accept={audio} name={l} />
                  </label>
                  <label>
                    Use device speech
                    <input type="checkbox" name={"reset" + i} />
                  </label>
                </div>
              ))}
              <label>
                Animation
                <select name="Animation" defaultValue={scene.animation}>
                  {motions.map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </label>
              <label>
                Mood
                <select name="Mood" defaultValue={scene.mood}>
                  {moods.map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </label>
              <label>
                Track
                <select name="Track" defaultValue={scene.music_id ?? ""}>
                  <option value="">By mood</option>
                  {m.music_tracks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.path}
                    </option>
                  ))}
                </select>
              </label>
              <button className="chip">Save scene</button>
            </form>
          )}
        </>
      )}
    </fieldset>
  );
}
