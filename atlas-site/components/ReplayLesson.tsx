"use client";

import { useState } from "react";
import { labels, type Locale } from "@/lib/i18n";
import { replayHours } from "@/lib/replay";

const hours = replayHours("2026-12-01T09:57:23Z", "2026-12-01T11:00:00Z");

export function ReplayLesson({ locale }: { locale: Locale }) {
  const t = labels(locale);
  const [mode, setMode] = useState<"full" | "gap" | "missing">("full");
  return <div id="replay-example" className="replay-lesson">
    <p className="eyebrow">{t.simulation}</p>
    <h3>{t.l4Example}</h3><p>{t.l4Intro}</p>
    <div className="simulation-buttons">{(["full","gap","missing"] as const).map((id, i) =>
      <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)}>
        {[t.l4Full,t.l4Gap,t.l4Missing][i]}</button>)}</div>
    <div className="replay-line" aria-hidden="true">
      <span>09:57:23<small>{t.l4Start}</small></span><span>10:00</span>
      <span>10:15<small>{t.l4Target}</small></span><span>11:00</span>
    </div>
    <div className="replay-row"><strong>ABCI State · H</strong><span>09:57:23 UTC</span></div>
    <h4>{t.replayHour}</h4>
    {hours.map((hour,i) =>
      <div key={hour} className={"replay-row " + (i === 0 && mode !== "full" ? "warning" : "")}>
        <span>Raw Book Diffs + Order Status</span>
        <span>{hour.slice(11)} UTC · ZIP {i === 0 && mode !== "full" && (mode === "gap" ? t.l4Gap : t.l4Missing)}</span>
      </div>)}
    <p role="status" className={mode === "full" ? "lesson-result" : "lesson-result warning"}>
      {mode === "full" ? t.l4Ready : mode === "gap" ? t.l4GapBody : t.l4MissingBody}
    </p>
    <p>{t.l4Fills}</p>
  </div>;
}
