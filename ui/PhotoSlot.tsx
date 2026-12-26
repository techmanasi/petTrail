import type { ReactNode } from "react";

export interface PhotoSlotProps {
  label: string;
  src?: string | null;
  alt?: string;
  caption?: string;
  aspect?: "square" | "landscape" | "portrait";
  onClick?: () => void;
  className?: string;
  children?: ReactNode;
}

export function PhotoSlot({
  label,
  src,
  alt,
  caption,
  aspect = "square",
  onClick,
  className,
  children,
}: PhotoSlotProps) {
  const hasImage = Boolean(src);
  const classes = [
    "pt-photo-slot",
    `pt-photo-slot-${aspect}`,
    hasImage ? "pt-photo-slot-has-image" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const inner = (
    <>
      <div className="pt-photo-slot-frame">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="pt-photo-slot-img" src={src} alt={alt ?? label} />
        ) : (
          <>
            <span className="pt-photo-slot-label">{label}</span>
            {caption ? <span className="pt-photo-slot-caption">{caption}</span> : null}
          </>
        )}
        {children}
      </div>
      {hasImage ? (
        <div className="pt-photo-slot-bar">
          <span className="pt-photo-slot-label">{label}</span>
          {caption ? <span className="pt-photo-slot-caption">{caption}</span> : null}
        </div>
      ) : null}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={classes}
        onClick={onClick}
        aria-label={caption ? `${label}: ${caption}` : label}
      >
        {inner}
      </button>
    );
  }

  return <figure className={classes}>{inner}</figure>;
}
