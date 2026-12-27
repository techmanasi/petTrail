/** Shown wherever a photo can be added. Opens in a new tab so a half-filled form is kept. */
export function TermsNote() {
  return (
    <p className="pt-data" style={{ margin: 0 }}>
      Images you add will be used to train models, and you cannot withdraw this later.{" "}
      <a href="/terms" target="_blank" rel="noopener" style={{ display: "flex", alignItems: "center", minHeight: "var(--touch-min)" }}>Read the terms</a>
    </p>
  );
}
