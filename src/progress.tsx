import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Data } from "./main";
import { key } from "./db";
const midnight = (date: Date) =>
  +new Date(date.getFullYear(), date.getMonth(), date.getDate());
export function Progress({ data }: { data: Data }) {
  const today = midnight(new Date()),
    [selected, set] = useState(today);
  const date = new Date(selected),
    year = date.getFullYear(),
    month = date.getMonth();
  const first = new Date(year, month, 1),
    count = new Date(year, month + 1, 0).getDate();
  const days = Array.from({ length: count }, (_, i) => ({
    date: +new Date(year, month, i + 1),
    plays: 0,
    unique: new Set<string>(),
    known: 0,
  }));
  const ids = new Set(data.scenes.map((s) => key(data.d, s.id)));
  const known = new Set<string>();
  const events = data.events
    .filter((e) => ids.has(e.scene_id))
    .sort((a, b) => +a.timestamp - +b.timestamp || a.id - b.id);
  let i = 0;
  for (const day of days) {
    while (i < events.length && midnight(events[i].timestamp) <= day.date) {
      const e = events[i++];
      if (e.action === "Good") known.add(e.scene_id);
      if (e.action === "Again") known.delete(e.scene_id);
      if (e.action === "Play" && midnight(e.timestamp) === day.date) {
        day.plays++;
        day.unique.add(e.scene_id);
      }
    }
    day.known = known.size;
  }
  const chosen = days[date.getDate() - 1],
    max = Math.max(1, ...days.map((d) => d.plays)),
    visible = days.filter((d) => d.date <= today);
  const limit = Math.max(1, ...visible.map((d) => d.known));
  const label = (d: number) =>
    new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return (
    <>
      <div className="title">
        <h1>Progress</h1>
        <small>{data.m?.dataset_name}</small>
      </div>
      <div className="month">
        <button
          aria-label="Previous month"
          onClick={() => set(+new Date(year, month, 0))}
        >
          <ChevronLeft />
        </button>
        <button onClick={() => set(today)}>
          {first.toLocaleDateString("en-US", {
            month: "long",
            year: "numeric",
          })}
        </button>
        <button
          aria-label="Next month"
          disabled={days[count - 1].date >= today}
          onClick={() => set(+new Date(year, month + 1, 1))}
        >
          <ChevronRight />
        </button>
      </div>
      <section className="panel">
        <div className="title">
          <h2>Sentence plays</h2>
          <small>{days.reduce((n, x) => n + x.plays, 0)} this month</small>
        </div>
        <div className="calendar">
          {"Sun Mon Tue Wed Thu Fri Sat".split(" ").map((x) => (
            <small key={x}>{x}</small>
          ))}
          {days.map((x, j) => (
            <button
              key={x.date}
              aria-label={label(x.date) + ", " + x.plays + " plays"}
              disabled={x.date > today}
              aria-pressed={x === chosen}
              style={{
                gridColumnStart: j ? undefined : first.getDay() + 1,
                background: x.plays
                  ? "rgba(255,132,108," + (0.12 + (0.48 * x.plays) / max) + ")"
                  : undefined,
              }}
              onClick={() => set(x.date)}
            >
              {j + 1}
              <b>{x.plays || "·"}</b>
            </button>
          ))}
        </div>
        <div className="metrics">
          <b>{label(selected)}</b>
          <span>{chosen.plays} plays</span>
          <span>{chosen.unique.size} unique</span>
        </div>
      </section>
      <section className="panel">
        <div className="title">
          <h2>Understood</h2>
          <strong>
            {chosen.known} / {ids.size} · {label(selected)}
          </strong>
        </div>
        <div className="graph">
          {days.map((x, j) => (
            <button
              key={x.date}
              disabled={x.date > today}
              aria-label={label(x.date) + ", " + x.known + " understood"}
              onClick={() => set(x.date)}
              title={label(x.date) + " · " + x.known}
            >
              <span
                style={{
                  height: (x.known * 100) / limit + "%",
                  visibility: x.date > today ? "hidden" : "visible",
                  background: x === chosen ? "#fff" : undefined,
                }}
              />
            </button>
          ))}
        </div>
        <div className="title">
          <small>{label(days[0].date)}</small>
          <small>{label(days[count - 1].date)}</small>
        </div>
        <p>
          Each bar counts sentences last rated Understood by the end of that
          day. Choosing “I don’t know” removes a sentence until you mark it
          Understood again.
        </p>
      </section>
    </>
  );
}
