export interface SearchRingProps {
  radiusMetres: number;
  label?: string;
  sizePx?: number;
  className?: string;
}

export function SearchRing({
  radiusMetres,
  label,
  sizePx = 148,
  className,
}: SearchRingProps) {
  const ringLabel = label ?? `${radiusMetres} m`;
  const classes = className ? `pt-search-ring ${className}` : "pt-search-ring";

  return (
    <div
      className={classes}
      style={{ width: sizePx, height: sizePx }}
      role="img"
      aria-label={`Search ring radius ${ringLabel}`}
    >
      <span className="pt-search-ring-fill" aria-hidden="true" />
      <span className="pt-search-ring-label">{ringLabel}</span>
    </div>
  );
}
