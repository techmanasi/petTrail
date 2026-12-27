// Forms are noValidate, so bring the first app error into view after React has drawn it.
export function showFirstError(form: HTMLElement) {
  requestAnimationFrame(() => {
    const first = form.querySelector<HTMLElement>('[aria-invalid="true"], .pt-field-error');
    first?.scrollIntoView({ block: "center" });
    if (first?.matches('[aria-invalid="true"]')) first.focus({ preventScroll: true });
  });
}
