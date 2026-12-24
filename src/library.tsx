import { useState } from "react";
import {
  ChevronDown,
  Layers,
  Infinity as Loop,
  Trophy,
  Check,
} from "lucide-react";
import type { Data } from "./main";
import { mastery, summary } from "./mastery";
import { modes } from "./player";
export function Library({
  data,
  today,
  begin,
}: {
  data: Data;
  today: number;
  begin: (mode: number, ep: string, id?: string) => void;
}) {
  const { scores, streak, hall, earned } = mastery(data, today);
  const [expanded, expand] = useState<string>();
  function buttons(ep: string) {
    return (
      <div className="launch">
        {[Layers, Loop].map((Icon, i) => (
          <button
            className={ep ? "" : "story"}
            key={i}
            onClick={() => begin(i, ep)}
          >
            <Icon />
            {modes[i]}
          </button>
        ))}
      </div>
    );
  }
  const total = summary(data.scenes, scores);
  return (
    <div className="library">
      <section className="goal">
        <div className="metric">
          <div>
            <strong>All episodes</strong>
            <small>
              {total.count} / {data.scenes.length} at 100%
            </small>
          </div>
          <b>{total.percent}%</b>
        </div>
        <progress max={100} value={total.percent} />
        <div className="trophies">
          <Trophy />
          {hall ? "Hall of Fame" : earned ? "Day complete" : "Hall of Fame"}
          <span>
            {Array.from({ length: 5 }, (_, i) => (
              <i key={i} className={hall || i < streak ? "won" : ""}>
                {hall || i < streak ? <Check /> : i + 1}
              </i>
            ))}
          </span>
        </div>
        <details>
          <summary>
            {hall
              ? "Unlocked · Keep practising anytime"
              : "Reach 100% five days in a row"}
          </summary>
          <p>
            Mark a sentence Understood or finish it in Continuous Viewing for
            100% today. Struggling? A left swipe resets that sentence to zero.
            Review it to recover.
          </p>
          <p>
            Scores average all sentences and fade each day with estimated
            retention. Listening counts as practice without changing your
            flashcard schedule. Complete the whole story on five consecutive
            local days to keep the trophy permanently.
          </p>
        </details>
        {buttons("")}
      </section>
      <h2>Episodes</h2>
      {data.episodes.map((ep, i) => {
        const items = data.scenes.filter((s) => s.episode_id === ep.id);
        const { count, percent } = summary(items, scores),
          open = expanded === ep.id;
        return (
          <section
            className={"unit" + (percent === 100 ? " clear" : "")}
            key={ep.id}
          >
            <button
              className="metric"
              aria-expanded={open}
              onClick={() => expand(open ? undefined : ep.id)}
            >
              <span className="num">
                {percent === 100 ? <Check /> : String(i + 1).padStart(2, "0")}
              </span>
              <span className="epname">
                {ep.id}
                <small>
                  {count} / {items.length} at 100%
                </small>
              </span>
              <b>{percent}%</b>
              <ChevronDown />
            </button>
            <progress max={100} value={percent} />
            {buttons(ep.id)}
            {open &&
              items.map((s) => (
                <button
                  className="sentence"
                  key={s.id}
                  onClick={() => begin(0, ep.id, s.id)}
                >
                  <span>{s.german_text}</span>
                  <b>{scores.get(s.id)}%</b>
                </button>
              ))}
          </section>
        );
      })}
    </div>
  );
}
