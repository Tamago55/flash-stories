import {
  mastery,
  summary,
  localDay,
  unfinishedEpisode,
} from "./src/mastery.ts";
import assert from "node:assert/strict";
const data = {
  d: "a",
  events: [],
  scenes: [{ id: "1" }, { id: "2" }],
  progress: new Map(),
};
const date = (i) => new Date(2026, 2, 7 + i, 11);
const read = (i) => mastery(data, localDay(date(i)));
function add(i, id, action = "Good", dataset = "a") {
  data.events.unshift({
    timestamp: date(i),
    scene_id: JSON.stringify([dataset, id]),
    action,
  });
}
add(0, "1", "Play");
add(0, "2", "Good", "b");
assert.equal(summary(data.scenes, read(0).scores).percent, 0);
add(0, "1");
assert.equal(summary(data.scenes, read(0).scores).percent, 50);
add(0, "1", "Again");
assert.equal(read(0).scores.get("1"), 0);
for (const i of [0, 1, 3, 4, 5, 6, 7]) {
  add(i, "1");
  add(i, "2", "Listen");
  assert(read(i).scores.get("2") < 100);
  assert.equal(read(i).earned, false);
  add(i, "2");

  assert.equal(summary(data.scenes, read(i).scores).percent, 100);
  assert.equal(read(i).hall, i === 7);
  if (i === 0) assert.equal(read(0).streak, 1);
  if (i === 3) assert.equal(read(3).streak, 1);
}
add(8, "1", "Listen");
add(8, "2", "Listen");
assert.equal(read(8).earned, false);
assert.equal(read(8).streak, 5);
assert.equal(read(9).streak, 0);
assert.equal(read(9).hall, true);
assert.equal(read(8).scores.get("1"), 90);
assert(read(9).scores.get("1") < 90);
data.progress.set("1", { fsrs_state: { difficulty: 5, stability: 100 } });
assert.equal(read(8).scores.get("1"), 99);
add(9, "1");
assert.equal(summary(data.scenes, read(9).scores).count, 1);
console.log("PASS daily decay, recovery, streak, isolation and Hall of Fame");
data.events.sort((a, b) => a.scene_id.localeCompare(b.scene_id));
assert.equal(read(7).hall, true);

const episodes = ["a", "b", "c"].map((id) => ({ id }));
const scenes = ["a", "b", "b", "c"].map((episode_id, i) => ({
  episode_id,
  id: String(i),
}));
const scores = new Map([
  ["0", 100],
  ["1", 100],
  ["2", 99],
  ["3", 100],
]);
const next = (id) => unfinishedEpisode(episodes, scenes, scores, id);
assert.equal(next("a"), "b");
assert.equal(next("b"), "b");
assert.equal(next("c"), "b");
scores.set("2", 100);
assert.equal(next("b"), undefined);
scores.set("0", 0);
assert.equal(next("b"), "a");
console.log("PASS mixed episodes, wraparound and all complete");
