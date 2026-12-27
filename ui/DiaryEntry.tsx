import type { ReactNode } from "react";

export type DiaryStatus = "confirmed" | "possible" | "waiting" | "rejected";

export interface DiaryEntryProps {
  time: string;
  number: number | string;
  description: string;
  status: DiaryStatus;
  statusLabel?: string;
  area?: string;
  action?: ReactNode;
  className?: string;
}

const DEFAULT_LABELS: Record<DiaryStatus, string> = {
  confirmed: "Confirmed sighting",
  possible: "Possible match, not certain",
  waiting: "Waiting for owner",
  rejected: "Not this pet",
};

export function DiaryEntry({
  time,
  number,
  description,
  status,
  statusLabel,
  area,
  action,
  className,
}: DiaryEntryProps) {
  const classes = className ? `pt-diary-entry ${className}` : "pt-diary-entry";
  const resolvedStatus = statusLabel ?? DEFAULT_LABELS[status];

  return (
    <article className={classes}>
      <time className="pt-diary-time">{time}</time>
      <div className="pt-diary-content">
        <p className="pt-diary-desc">
          <span className="pt-diary-num">#{number}</span>
          {description}
        </p>
        <div className="pt-diary-meta">
          <span className={`pt-status-tag pt-status-${status}`}>{resolvedStatus}</span>
          {area ? <span className="pt-diary-area">{area}</span> : null}
        </div>
        {action ? <div>{action}</div> : null}
      </div>
    </article>
  );
}
