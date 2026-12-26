// Remove contact details and links before text is sent to a hosted model.
// Google's unpaid AI Studio terms forbid personal information; only test data is
// used in the POC, and this keeps pasted posts from carrying emails, phone
// numbers or URLs into the prompt.
const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;
const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_CANDIDATE_PATTERN = /\+?[\d(][\d\s().-]{4,}\d/g;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isPhoneNumber(candidate: string): boolean {
  if (ISO_DATE_PATTERN.test(candidate)) return false;
  const digits = candidate.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}

export function scrubPersonalData(text: string): string {
  return text
    .replace(URL_PATTERN, " ")
    .replace(EMAIL_PATTERN, " ")
    .replace(PHONE_CANDIDATE_PATTERN, candidate => (isPhoneNumber(candidate) ? " " : candidate))
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
