import { useMemo } from "react";
import { activeAt, formatTime, groupCues, lanes, type Cue } from "./analysis-model";

interface TimelineProps {
  cues: Cue[];
  duration: number;
  time: number;
  onSeek: (ms: number, cue?: Cue) => void;
}

export function AnalysisTimeline({ cues, time, duration, onSeek }: TimelineProps) {
  const tracks = useMemo(() => lanes.map(([kind, name]) => ({
    kind, name, groups: groupCues(cues.filter(cue => cue.kind === kind)),
  })), [cues]);
  const percent = (ms: number) => Math.min(100, Math.max(0, ms * 100 / Math.max(1, duration)));
  return (
    <section className="rr-timeline" aria-label="Unified timeline">
      <header><strong>Timeline</strong><time>{formatTime(time)} / {formatTime(duration)}</time></header>
      <div className="rr-scroll-track">
        <div className="rr-lanes" style={{ minWidth: Math.max(456, ...tracks.map(t => t.groups.length * 28)) }}>
          <div className="rr-track">
            <span />
            <div className="rr-ruler">
              {[0, .25, .5, .75, 1].map(part => <span key={part}>{formatTime(duration * part)}</span>)}
              <input type="range" min={0} max={duration} step={1} value={Math.round(time)}
                aria-label="Seek timeline" aria-valuetext={formatTime(time)}
                onChange={e => onSeek(Number(e.currentTarget.value))} />
            </div>
          </div>
          {tracks.map(({ kind, name, groups }) => (
            <div className="rr-track" key={kind} data-kind={kind}>
              <span>{name}</span>
              <div className="rr-rail">
                {groups.map((group, i) => {
                  const first = group[0];
                  const end = Math.max(...group.map(cue => cue.end));
                  // Split overlapping spans at the next onset. The panel keeps
                  // the original interval of every item, including sustained text.
                  const right = Math.min(end, groups[i + 1]?.[0].start ?? duration);
                  const description = formatTime(first.start) + " · " + group.map(c => c.label).join(" / ");
                  return <button type="button" key={first.start} title={description} aria-label={description}
                    data-active={time < right && group.some(cue => activeAt(cue, time))}
                    style={{ left: percent(first.start) + "%", width: (percent(right) - percent(first.start)) + "%" }}
                    onClick={() => onSeek(first.start, first)}>
                    {group.length > 1 && <b>+{group.length - 1} </b>}{first.label}
                  </button>;
                })}
                <i style={{ left: percent(time) + "%" }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
