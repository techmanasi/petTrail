export interface TrailProps {
  confirmed?: boolean;
  lengthPx?: number;
  label?: string;
  className?: string;
}

export function Trail({
  confirmed = true,
  lengthPx = 120,
  label,
  className,
}: TrailProps) {
  const ariaLabel = label ?? (confirmed ? "Confirmed trail" : "Unconfirmed trail");
  const classes = className ? `pt-trail ${className}` : "pt-trail";

  return (
    <svg
      className={classes}
      width={lengthPx}
      height={12}
      viewBox={`0 0 ${lengthPx} 12`}
      role="img"
      aria-label={ariaLabel}
    >
      <line
        x1={2}
        y1={6}
        x2={Math.max(4, lengthPx - 2)}
        y2={6}
        stroke="var(--trail)"
        strokeWidth={3}
        strokeDasharray={confirmed ? undefined : "6 4"}
      />
    </svg>
  );
}
