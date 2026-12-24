import { chromium } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const site = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const url = site.resolvedUrls.local[0];
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({
    viewport: { width: 402, height: 874 },
    isMobile: true,
    hasTouch: true,
  });
  p.setDefaultTimeout(75000);
  p.on("pageerror", console.error);
  await p.goto(url + "icon.svg");
  await p.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const create = indexedDB.open("FlashStories", 10);
        create.onupgradeneeded = () => {
          const db = create.result;
          for (const name of [
            "datasets",
            "settings",
            "characters",
            "scenes",
            "vocabulary",
            "assets",
            "review_events",
            "progress",
          ]) {
            const isContent = [
              "scenes",
              "characters",
              "vocabulary",
              "assets",
            ].includes(name);
            const t = db.createObjectStore(name, {
              keyPath: isContent
                ? ["dataset_id", "id"]
                : name === "progress"
                  ? "scene_id"
                  : "id",
              autoIncrement: name === "review_events",
            });
            if (isContent) t.createIndex("dataset_id", "dataset_id");
            if (name === "review_events")
              t.createIndex("timestamp", "timestamp");
            if (name === "datasets")
              t.put({
                id: "old",
                name: "Legacy",
                active: true,
                manifest: {
                  dataset_id: "old",
                  dataset_name: "Legacy",
                  music_tracks: [],
                  voice_profiles: {},
                },
              });
            if (name === "progress")
              t.put({ scene_id: '["old","0"]', review_count: 7 });
            if (name === "scenes")
              for (let i = 0; i < 29; i++)
                t.put({
                  id: String(i),
                  sequence: i,
                  dataset_id: "old",
                  episode_id: "Part " + (i + 1),
                  illustration: "illustrations/0.jpg",
                  german_text: "Test",
                  english_text: "English",
                  animation: "static",
                  mood: "happy",
                  cefr_level: "B2",
                  character_ids: [],
                  target_vocabulary_ids: [],
                  narration_segments: [],
                });
            if (name === "review_events") {
              for (const [id, action] of [
                ["12", "Listen"],
                ["13", "Good"],
              ]) {
                t.put({
                  scene_id: JSON.stringify(["old", id]),
                  action,
                  timestamp: new Date(),
                  playback_completion: 1,
                });
              }
            }
            if (name === "assets")
              t.put({
                id: "illustrations/0.jpg",
                dataset_id: "old",
                blob: new Blob(),
              });
          }
        };
        create.onsuccess = () => {
          create.result.close();
          resolve();
        };
        create.onerror = () => reject(create.error);
      }),
  );
  await p.goto(url);
  await p.waitForSelector(".story");
  assert.equal(await p.locator(".unit").count(), 29);
  await p.getByRole("button", { name: "Settings", exact: true }).click();
  await p.getByLabel("Story type").selectOption("writing");
  await p.waitForFunction(
    () => document.querySelector("output")?.textContent === "Ready",
  );
  await p.reload();
  await p.waitForSelector(".story");
  assert.match(
    await p
      .getByRole("combobox", { name: "Story", exact: true })
      .locator("option")
      .first()
      .innerText(),
    /writing/,
  );
  assert.equal(
    await p.evaluate(
      () =>
        new Promise((r) => {
          const q = indexedDB.open("FlashStories");
          q.onsuccess = () => {
            const v = q.result
              .transaction("progress")
              .objectStore("progress")
              .getAll();
            v.onsuccess = () => {
              r(v.result[0].review_count);
              q.result.close();
            };
          };
        }),
    ),
    7,
  );
  console.log("PASS migration, story types, history");
  const ep = p.locator(".unit").nth(12);
  await ep.locator(".metric").click();
  assert.equal(await ep.locator(".sentence").count(), 1);
  assert.equal(await ep.locator(".launch button").count(), 2);
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await ep.locator(".launch button").first().click();
  await p.waitForSelector(".badge");
  assert.match(await p.locator(".badge").innerText(), /Part 13/);
  await p.waitForSelector(".captions");
  assert.match(await p.locator(".badge b").innerText(), / 0%/);
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const atPart = (n) =>
    p.waitForFunction(
      (n) =>
        document
          .querySelector(".badge span")
          ?.textContent.includes("Part " + n + " ·"),
      n,
    );
  await click("Understood");
  await atPart(15);
  await click("Stories");
  const launch = p.locator(".unit").nth(14).locator(".launch button");
  await launch.last().click();
  const range = p.getByLabel("Repeat range");
  assert.equal(await range.inputValue(), "episode");
  await click("Next scene");
  await atPart(15);
  await range.selectOption("all");
  await click("Next scene");
  await atPart(16);
  await range.selectOption("episode");
  await click("Next scene");
  await atPart(16);
  assert(
    await p.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        document.querySelector(".listening").getBoundingClientRect().bottom <=
          document.querySelector("nav").getBoundingClientRect().top,
    ),
  );
  await click("Stories");
  await launch.first().click();
  await atPart(15);
  assert.match(await p.locator(".badge b").innerText(), / 0%/);
  console.log(
    "PASS Smart Feed skips finished episodes and listening scope switches",
  );
  const list = process.argv.slice(2);
  const samples = list.length
    ? (
        await Promise.all(
          list.map(async (f) => JSON.parse(await readFile(f, "utf8"))),
        )
      ).flat()
    : [
        {
          german_text:
            "Die Gesundheits- und Krankenpflegerin spricht über die Arbeitslosenversicherung und die regelmäßige wöchentliche Arbeitszeit.",
          english_text:
            "The nurse talks about unemployment insurance and regular weekly working hours.",
          episode_id: "A conversation about work",
        },
      ];
  await p.addStyleTag({
    content:
      "body{padding-top:59px!important}nav{padding-bottom:34px!important} body:has(article) main{padding-block-end:108px!important}article{height:calc(100dvh - 228px)!important}",
  });
  for (const [width, height] of [
    [402, 874],
    [402, 745],
    [390, 844],
  ]) {
    await p.setViewportSize({ width, height });
    const result = await p.evaluate((samples) => {
      const q = (x) => document.querySelector(x);
      const area = q(".swipe");
      const bad = [];
      const rect = (x) => q(x).getBoundingClientRect();
      for (const s of samples) {
        q(".captions h1").textContent = s.german_text;
        q(".captions p").textContent = s.english_text;
        q(".captions p").style.opacity = 1;
        q(".badge").lastChild.textContent = s.episode_id;
        area.classList.remove("dense", "compact");
        for (const size of ["dense", "compact"]) {
          if (area.scrollHeight <= area.clientHeight + 1) break;
          area.classList.add(size);
        }
        if (
          document.documentElement.scrollWidth > innerWidth ||
          document.documentElement.scrollHeight > innerHeight + 1 ||
          rect(".actions").bottom > rect("nav").top ||
          rect(".captions").bottom > rect(".actions").top + 1 ||
          rect(".stage").height < 129
        )
          bad.push(s.german_text);
      }
      return bad;
    }, samples);
    console.log(
      width,
      height,
      samples.length,
      "failures",
      result.length,
      result.slice(0, 2),
    );
    assert.equal(result.length, 0);
  }
} finally {
  await browser.close();
  site.httpServer.close();
}
