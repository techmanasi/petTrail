export interface MapPinProps {
  number: number | string;
  status: "confirmed" | "pending";
  label?: string;
  showStatus?: boolean;
  onClick?: () => void;
  className?: string;
}

const DEFAULT_STATUS_TEXT: Record<MapPinProps["status"], string> = {
  confirmed: "Confirmed sighting",
  pending: "Waiting for owner",
};

export function MapPin({
  number,
  status,
  label,
  showStatus = true,
  onClick,
  className,
}: MapPinProps) {
  const statusText = DEFAULT_STATUS_TEXT[status];
  const accessibleLabel = label ?? `Sighting ${number}, ${statusText}`;
  const pinCircle = (
    <span className={`pt-map-pin pt-map-pin-${status}`} aria-hidden="true">
      {number}
    </span>
  );

  const wrapClasses = className ? `pt-map-pin-wrap ${className}` : "pt-map-pin-wrap";

  if (onClick) {
    return (
      <span className={wrapClasses}>
        <button
          type="button"
          className="pt-map-pin-button"
          onClick={onClick}
          aria-label={accessibleLabel}
        >
          {pinCircle}
          {showStatus ? (
            <span className="pt-map-pin-status" aria-hidden="true">
              {statusText}
            </span>
          ) : null}
        </button>
      </span>
    );
  }

  return (
    <span className={wrapClasses}>
      {pinCircle}
      <span className="sr-only">{accessibleLabel}</span>
      {showStatus ? (
        <span className="pt-map-pin-status" aria-hidden="true">
          {statusText}
        </span>
      ) : null}
    </span>
  );
}
