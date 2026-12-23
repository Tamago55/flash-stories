import { db, indexStory, table } from "./db";
export async function seed() {
  if (
    (await table("settings").get("seed")) ||
    (await table("datasets").count())
  )
    return;
  await db.transaction("rw", db.tables, async () => {
    const id = "berlin",
      dataset_id = id;
    await table("settings").put({ id: "seed" });
    await table("datasets").put({
      id,
      name: "Berlin Diaries",
      version: "1",
      active: true,
      created_at: new Date(),
      imported_at: new Date(),
      manifest: {
        schema_version: "1",
        dataset_id: id,
        dataset_version: "1",
        dataset_name: "Berlin Diaries",
        source_language: "de-DE",
        translation_language: "en-US",
        cefr_level: "A1",
        character_file: "characters.json",
        vocabulary_file: "vocabulary.json",
        scenes_file: "scenes.json",
        music_tracks: [],
        voice_profiles: {},
      },
    });
    await table("characters").put({
      id: "lena",
      dataset_id,
      name: "Lena",
      description: "A student in Berlin",
      voice_profile: "lena",
    });
    for (const [sequence, [german_text, english_text, words]] of [
      [
        "Lena trinkt einen Kaffee am Fenster.",
        "Lena drinks a coffee by the window.",
        "trinkt|trinken|to drink;Kaffee|Kaffee|coffee|der|Kaffees;Fenster|Fenster|window|das|Fenster",
      ],
      [
        "Sie geht am Kanal entlang.",
        "She walks along the canal.",
        "geht|gehen|to walk;Kanal|Kanal|canal|der|Kanäle;entlang|entlang|along",
      ],
      [
        "Lena liest ein Buch im Laden.",
        "Lena reads a book in the shop.",
        "liest|lesen|to read;Buch|Buch|book|das|Bücher;Laden|Laden|shop|der|Läden",
      ],
    ].entries()) {
      const illustration = "illustrations/" + sequence + ".jpg";
      // These images are part of the offline app shell.
      await table("assets").put({
        dataset_id: id,
        id: illustration,
        path: illustration,
        bundled: true,
        mime_type: "image/jpeg",
      });
      const target_vocabulary_ids = [];
      for (const w of words.split(";")) {
        const [form, lemma, english_meaning, article, plural] = w.split("|");
        target_vocabulary_ids.push(lemma);
        await table("vocabulary").put({
          dataset_id,
          id: lemma,
          lemma,
          english_meaning,
          article,
          plural,
          part_of_speech: article
            ? "noun"
            : lemma === "entlang"
              ? "preposition"
              : "verb",
          forms: [form],
          source_row_ids: [],
        });
      }
      await table("scenes").put({
        dataset_id,
        id: String(sequence),
        sequence,
        episode_id: "A Morning in Berlin",
        character_ids: ["lena"],
        cefr_level: "A1",
        source_row_ids: [],
        target_vocabulary_ids,
        german_text,
        english_text,
        illustration,
        mood: ["calm", "happy", "calm"][sequence],
        music_id: null,
        animation: ["slow_zoom_in", "pan_left", "slow_zoom_out"][sequence],
        narration_segments: ["de-DE", "en-US"].map((language, i) => ({
          language,
          text: i ? english_text : german_text,
          audio_file: null,
          speaker_id: "lena",
        })),
      });
    }
    await indexStory(id);
  });
}
