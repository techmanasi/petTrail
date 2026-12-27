/** A full-width row with a large tick box; the whole row is the target. */
export function CheckboxRow({
  id,
  checked,
  label,
  detail,
  error,
  onChange,
}: {
  id: string;
  checked: boolean;
  label: string;
  detail: string;
  error?: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="pt-stack" style={{ gap: "6px" }}>
      <label
        htmlFor={id}
        className="pt-consent"
        style={{
          position: "relative",
          display: "flex",
          alignItems: "flex-start",
          gap: "12px",
          minHeight: "var(--touch-min)",
          padding: "10px 12px",
          border: "var(--border-width) solid var(--ink)",
          backgroundColor: checked ? "var(--flyer)" : "var(--field)",
          cursor: "pointer",
        }}
      >
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.currentTarget.checked)}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            margin: 0,
            opacity: 0,
            cursor: "pointer",
          }}
        />
        <span
          aria-hidden="true"
          style={{
            flexShrink: 0,
            width: "24px",
            height: "24px",
            marginTop: "2px",
            border: "var(--border-width) solid var(--ink)",
            backgroundColor: checked ? "var(--ink)" : "var(--field)",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {checked ? (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M3 8.5L6.5 12L13 4.5"
                stroke="var(--flyer)"
                strokeWidth="2.5"
                strokeLinecap="square"
              />
            </svg>
          ) : null}
        </span>
        <span className="pt-stack" style={{ gap: "2px", minWidth: 0 }}>
          <span style={{ fontWeight: 600 }}>{label}</span>
          <span className="pt-data">{detail}</span>
        </span>
      </label>
      {error ? (
        <span role="alert" className="pt-field-error">
          {error}
        </span>
      ) : null}
    </div>
  );
}
