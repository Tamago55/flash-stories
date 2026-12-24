import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { spread, day } from "./src/db.ts";
const now = Date.now(),
  items = Array.from({ length: 12 }, () => ({
    planned_delivery_at: new Date(now - day * 3),
    next_review_at: new Date(now - day * 4),
  }));
const plan = spread(items, 30, now);
assert.equal(+plan[11].planned_delivery_at, now + 3 * day);
assert.equal(+plan[11].next_review_at, now - day * 4);
const server = createServer(async (req, res) => {
  const path =
    req.url.split("?")[0].replace(/^\/Langder\//, "") || "index.html";
  if (path.includes("..") || !/^[\w./-]+$/.test(path))
    return res.writeHead(404).end();
  try {
    const buf = await readFile("dist/" + path);
    res.setHeader(
      "content-type",
      {
        js: "application/javascript",
        css: "text/css",
        html: "text/html",
        jpg: "image/jpeg",
        mp3: "audio/mpeg",
        json: "application/json",
        svg: "image/svg+xml",
        webmanifest: "application/manifest+json",
      }[path.split(".").pop()] || "application/octet-stream",
    );
    res.end(buf);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const b = await chromium.launch({ channel: "chrome" });
try {
  const p = await b.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  p.setDefaultTimeout(45000);
  p.on("pageerror", console.error);
  p.on("dialog", (d) => d.accept());
  await p.addInitScript(() => {
    // Simulate mobile storage engines that cannot persist Blob/File values.
    for (const method of ["put", "add"]) {
      const original = IDBObjectStore.prototype[method];
      IDBObjectStore.prototype[method] = function (row, ...args) {
        if (
          this.name === "assets" &&
          Object.values(row).some((x) => x instanceof Blob)
        ) {
          throw new DOMException(
            "Error preparing Blob/File data to be stored in object store",
            "UnknownError",
          );
        }
        return original.call(this, row, ...args);
      };
    }
    window.log = [];
    window.tracks = [];
    window.music = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.loop) {
        music.push(this);
        this.addEventListener("ended", () => (this.done = true));
      }
      return start.apply(this, args);
    };
    const connect = GainNode.prototype.connect;
    GainNode.prototype.connect = function (node, ...args) {
      if (node === this.context.destination) {
        window.meter = this.context.createAnalyser();
        connect.call(this, meter);
      }
      return connect.call(this, node, ...args);
    };
    window.audible = () => {
      if (!window.meter || meter.context.state !== "running") return false;
      const samples = new Float32Array(meter.fftSize);
      meter.getFloatTimeDomainData(samples);
      return samples.some((n) => Math.abs(n) > 0.0005);
    };
    let active;
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => [],
        addEventListener() {},
        removeEventListener() {},
        resume() {},
        pause() {},
        cancel() {
          clearTimeout(active);
          active = null;
        },
        speak(u) {
          if (active) log.push("overlap");
          log.push(u.lang);
          active = setTimeout(
            () => {
              active = null;
              u.onend();
            },
            log.length === 1 ? 180000 : 350,
          );
        },
      },
    });
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      tracks.push(this);
      return play.call(this);
    };
  });
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const db = (t) =>
    p.evaluate(
      (t) =>
        new Promise((r) => {
          const req = indexedDB.open("FlashStories");
          req.onsuccess = () => {
            const q = req.result.transaction(t).objectStore(t).getAll();
            q.onsuccess = () => {
              r(q.result);
              req.result.close();
            };
          };
        }),
      t,
    );
  await p.goto("http://127.0.0.1:" + server.address().port + "/Langder/");
  await p.waitForSelector(".story");
  assert.equal(await p.locator(".story").count(), 2);
  await p.locator(".story").first().click();
  await p.waitForFunction(() => audible());
  await p.waitForSelector(".film img");
  // Replay during the first utterance, before screenshots or UI checks can trigger the speech timeout.
  await p.waitForFunction(() => log.length > 0);
  await click("Replay");
  await p.waitForFunction(() => log.length >= 3);
  assert.deepEqual(await p.evaluate(() => log), ["de-DE", "de-DE", "en-US"]);
  await p.waitForFunction(
    () =>
      getComputedStyle(document.querySelector(".film img")).transform !==
      "none",
  );
  await p.screenshot({ path: "/tmp/lang-mobile.png" });
  assert(await p.evaluate(() => document.body.scrollWidth <= 390));
  await click("Kaffee");
  await p.getByText("der Kaffee").waitFor();
  await click("Close");

  await click("Understood");
  await p.waitForFunction(() =>
    document.querySelector("h1").innerText.includes("Kanal"),
  );
  assert((await db("progress")).some((x) => x.fsrs_state?.reps === 1));
  const c = await p.context().newCDPSession(p);
  async function swipe(x, y) {
    for (const [type, points] of [
      ["touchStart", [{ x: 190, y: 340 }]],
      ["touchMove", [{ x, y }]],
      ["touchEnd", []],
    ])
      await c.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    await p.waitForTimeout(1000);
  }
  await swipe(50, 340);
  const scheduled = (await db("progress")).filter((x) => x.review_count === 1);
  assert(
    scheduled.find((x) => x.weak).fsrs_state.stability <
      scheduled.find((x) => !x.weak).fsrs_state.stability,
  );
  assert(
    scheduled.find((x) => x.weak).next_review_at <
      scheduled.find((x) => !x.weak).next_review_at,
  );
  await swipe(190, 130);
  await swipe(340, 340);
  await swipe(190, 540);
  assert.deepEqual(
    (await db("review_events"))
      .filter((x) => ["Good", "Again"].includes(x.action))
      .map((x) => x.action),
    ["Good", "Again", "Good"],
  );
  await click("I don't know");
  await p.setViewportSize({ width: 1440, height: 940 });
  await p.waitForTimeout(1500);
  await p.screenshot({ path: "/tmp/lang-desktop.png" });
  await click("Progress");
  await p.waitForFunction(
    () =>
      +document.querySelector(".metrics span").textContent.split(" ")[0] > 0,
  );
  await click("Previous month");
  await click("Next month");
  await click("Settings");
  const wav = Buffer.alloc(8044);
  wav.write("RIFF");
  wav.writeUInt32LE(8036, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(8000, 40);
  wav.fill(128, 44);
  const audio = { name: "test.wav", mimeType: "audio/wav", buffer: wav };
  const ready = async () => {
    await p
      .waitForFunction(
        () => ["Ready"].includes(document.querySelector("output").textContent),
        null,
        { timeout: 45000 },
      )
      .catch(async (e) => {
        throw Error((await p.locator("output").innerText()) || e.message);
      });
  };
  await p.locator("input[multiple]").setInputFiles(audio);
  await ready();
  await p.getByLabel("Mood").first().selectOption("happy");
  await p.locator("input[multiple]").setInputFiles(audio);
  await ready();
  await p.getByLabel("Edit scene").selectOption("0");
  await p.locator('input[name="de-DE"]').setInputFiles(audio);
  await click("Save scene");
  await ready();
  assert.equal((await db("assets")).length, 6);
  async function download(name) {
    const wait = p.waitForEvent("download");
    await click(name);
    const file = await wait;
    await ready();
    return file.path();
  }
  const zip = await download("Export ZIP"),
    backup = await download("Full backup");
  const upload = async (path) => {
    await p.locator('input[accept=".zip"]').setInputFiles(path);
    await ready();
  };
  await p.locator('input[accept=".zip"]').setInputFiles({
    name: "invalid.zip",
    mimeType: "application/zip",
    buffer: Buffer.from("bad archive"),
  });
  await p.waitForFunction(() =>
    document.querySelector("output").textContent.includes("Error"),
  );
  assert.equal((await db("assets")).length, 6);
  await upload(zip);
  assert.equal(
    (await db("progress")).reduce((n, x) => n + x.review_count, 0),
    4,
  );
  await upload(backup);
  assert.equal((await db("assets")).length, 6);
  await click("Stories");
  await p.evaluate(() => {
    music.length = 0;
    tracks.length = 0;
  });
  await p.locator(".story").nth(1).click();
  assert.equal(await p.locator(".actions").count(), 0);
  await p.waitForFunction(() => music.length && tracks.length);
  await click("Replay");
  await click("Previous scene");
  await p.waitForFunction(() =>
    document.querySelector("h1").innerText.includes("Buch"),
  );
  assert.equal(await p.evaluate(() => music.length), 1);
  await click("Previous scene");
  await p.waitForFunction(() => music.length >= 2);
  await p.waitForFunction(() => music[0].done && !music[1].done);
  await p.locator(".shuffle").click();
  assert.equal(
    await p.locator(".shuffle").getAttribute("aria-pressed"),
    "true",
  );
  await swipe(340, 340);
  assert.equal(
    (await db("review_events")).filter(
      (e) => e.action === "Good" || e.action === "Again",
    ).length,
    4,
  );
  const before = (await db("review_events")).length;
  await p.waitForTimeout(5500);
  assert((await db("review_events")).length > before);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.reload();
  await p.waitForSelector(".unit");
  await click("Stories");
  await p.locator(".story").nth(1).click();
  await p.waitForFunction(() => tracks.some((a) => !a.loop && !a.paused));
  assert(await p.evaluate(() => tracks.some((a) => !a.loop && !a.paused)));
  if (existsSync("Berlin-Diaries.zip")) {
    await click("Settings");
    await upload("Berlin-Diaries.zip");
    assert.equal(
      (await db("datasets")).find((x) => x.active).manifest.music_tracks.length,
      3,
    );
    await click("Stories");
    await p.locator(".story").nth(1).click();
    await p.waitForFunction(
      () => music.some((a) => a.buffer.duration > 40 && !a.done) && audible(),
    );
  }
  if (existsSync("Berlin-Diaries.zip")) {
    await click("Stories");
    await p
      .getByRole("combobox", { name: "Story", exact: true })
      .selectOption("berlin");
    await p.waitForFunction(() =>
      document
        .querySelector("label select")
        .selectedOptions[0].textContent.includes("Berlin Diaries"),
    );
  }
  console.log("PASS");
} finally {
  await b.close();
  server.close();
}
