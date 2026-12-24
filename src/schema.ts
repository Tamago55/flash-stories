import { z } from "zod";
export const moods = [
  "neutral",
  "calm",
  "happy",
  "sad",
  "tense",
  "romantic",
  "triumphant",
  "adventurous",
  "reflective",
] as const;
export const motions = [
  "slow_zoom_in",
  "slow_zoom_out",
  "pan_left",
  "pan_right",
  "pan_up",
  "pan_down",
  "fade_in",
  "zoom_and_pan",
  "static",
] as const;
const str = z.string().trim().min(1).max(10000),
  id = str
    .max(160)
    .regex(/^[^/\\:\0]+$/)
    .refine(
      (x) => !["__proto__", "constructor", "prototype", ".", ".."].includes(x),
    );
const ids = z.array(id),
  rows = z.array(z.union([str, z.number()])),
  profile = z.union([id, z.record(str, str)]),
  path = str
    .max(512)
    .regex(/^[^\\:\x00-\x1f]+$/)
    .refine((x) => x.split("/").every((p) => p && p !== "." && p !== ".."));
export const safePath = path;
const lang = z.enum(["de-DE", "it-IT", "en-US"]);
export const manifest = z.object({
  schema_version: z.coerce.string().regex(/^1(\.0)*$/),
  dataset_id: id,
  dataset_version: z.union([str, z.number()]).transform(String),
  dataset_name: str,
  story: z
    .object({
      id,
      title: str,
      kind: z
        .enum(["listening", "speaking", "writing", "other"])
        .default("listening"),
    })
    .optional(),
  source_language: z.enum(["de", "de-DE", "it", "it-IT"]),
  translation_language: z.enum(["en", "en-US"]),
  cefr_level: str,
  character_file: path,
  vocabulary_file: path,
  scenes_file: path,
  music_tracks: z.array(z.object({ id, mood: z.enum(moods), path })),
  voice_profiles: z.record(id, profile),
});
export const characters = z.array(
  z.object({
    id,
    name: str,
    description: z.string().default(""),
    voice_profile: profile.nullish(),
    illustration_reference: path.nullish(),
  }),
);
export const vocabulary = z.array(
  z.object({
    id,
    lemma: str,
    article: z.string().nullish(),
    plural: z.string().nullish(),
    part_of_speech: str,
    english_meaning: str,
    source_row_ids: rows,
    forms: z.array(str).default([]),
  }),
);
export const scenes = z
  .array(
    z.object({
      id,
      episode_id: id,
      sequence: z.number().int().nonnegative(),
      cefr_level: str,
      character_ids: ids,
      german_text: str,
      english_text: str,
      target_vocabulary_ids: ids,
      source_row_ids: rows,
      illustration: path,
      mood: z.enum(moods),
      music_id: id.nullable(),
      animation: z.enum(motions),
      narration_segments: z.array(
        z.object({
          language: lang,
          speaker_id: id.nullable(),
          voice_profile: profile.nullish(),
          text: str,
          audio_file: path.nullable(),
        }),
      ),
    }),
  )
  .min(1);
export type Scene = z.infer<typeof scenes>[number];
export type Word = z.infer<typeof vocabulary>[number];
export type Manifest = z.infer<typeof manifest>;

export function source(m?: Manifest) {
  return m?.source_language.startsWith("it")
    ? ({ locale: "it-IT", name: "Italian" } as const)
    : ({ locale: "de-DE", name: "German" } as const);
}
