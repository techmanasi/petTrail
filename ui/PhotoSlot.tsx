import { useId } from "react";
import type { ChangeEventHandler } from "react";

interface PhotoSlotBaseProps {
  label: string;
  src?: string | null;
  alt?: string;
  caption?: string;
  aspect?: "square" | "landscape" | "portrait";
  className?: string;
}

export type PhotoSlotProps = PhotoSlotBaseProps &
  (
    | {
        onClick: () => void;
        upload?: never;
        id?: never;
        name?: never;
        accept?: never;
        disabled?: never;
        onChange?: never;
        onFileSelect?: never;
      }
    | {
        onClick?: never;
        upload?: boolean;
        id?: string;
        name?: string;
        accept?: string;
        disabled?: boolean;
        onChange?: ChangeEventHandler<HTMLInputElement>;
        onFileSelect?: (file: File | null) => void;
      }
  );

export function PhotoSlot(props: PhotoSlotProps) {
  const { label, src, alt, caption, aspect = "square", className } = props;
  const generatedId = useId();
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
      <span className="pt-photo-slot-frame">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="pt-photo-slot-img" src={src} alt={alt ?? label} />
        ) : (
          <>
            <span className="pt-photo-slot-label">{label}</span>
            {caption ? <span className="pt-photo-slot-caption">{caption}</span> : null}
          </>
        )}
      </span>
      {hasImage ? (
        <span className="pt-photo-slot-bar">
          <span className="pt-photo-slot-label">{label}</span>
          {caption ? <span className="pt-photo-slot-caption">{caption}</span> : null}
        </span>
      ) : null}
    </>
  );

  if (props.onClick) {
    return (
      <button
        type="button"
        className={classes}
        onClick={props.onClick}
        aria-label={caption ? `${label}: ${caption}` : label}
      >
        {inner}
      </button>
    );
  }

  const isUpload =
    props.upload === true ||
    (props.upload !== false &&
      Boolean(
        props.onChange ||
          props.onFileSelect ||
          props.accept ||
          props.name ||
          props.id ||
          props.disabled !== undefined,
      ));

  if (isUpload) {
    const inputId = props.id ?? generatedId;
    const handleChange: ChangeEventHandler<HTMLInputElement> = (event) => {
      props.onChange?.(event);
      props.onFileSelect?.(event.currentTarget.files?.[0] ?? null);
    };

    return (
      <label className={classes} htmlFor={inputId}>
        <input
          id={inputId}
          name={props.name}
          type="file"
          accept={props.accept ?? "image/*"}
          disabled={props.disabled}
          className="pt-photo-slot-input"
          onChange={handleChange}
        />
        {inner}
      </label>
    );
  }

  return <figure className={classes}>{inner}</figure>;
}
