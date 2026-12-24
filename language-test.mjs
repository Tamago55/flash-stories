import { createServer } from "vite";
import assert from "node:assert/strict";
const vite = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: "custom",
});
try {
  const { segments, audioModes } = await vite.ssrLoadModule("/src/player.ts");
  for (const [locale, label] of [
    ["it-IT", "Italian"],
    ["de-DE", "German"],
  ]) {
    const manifest = { source_language: locale };
    const scene = {
      german_text: "source",
      english_text: "translation",
      character_ids: [],
      narration_segments: [],
    };
    assert.equal(audioModes(manifest)[2], label + " only");
    assert.deepEqual(
      segments(scene, 1, manifest).map((n) => [n.language, n.text]),
      [
        [locale, "source"],
        ["en-US", "translation"],
        [locale, "source"],
      ],
    );
    scene.narration_segments = [{ language: locale, audio_file: "local.mp3" }];
    assert.deepEqual(segments(scene, 2, manifest), scene.narration_segments);
  }
  console.log(
    "PASS Italian and German playback modes and device speech fallback",
  );
} finally {
  await vite.close();
}
