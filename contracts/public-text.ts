// Pet names and general areas are printed on share pages, flyers and nearby alerts,
// so contact details are refused when a lost report is made.
import { nonempty } from "./domain";

export const MAX_PET_NAME = 40;
export const MAX_GENERAL_AREA = 80;

// Seven or more digits, however they are spaced or punctuated.
const phone = /\p{Nd}(?:[\s\p{P}+]*\p{Nd}){6}/u;
const email = /[^\s@]\s*@\s*[^\s@]+\.\p{L}{2,}/u;
const link = /(?:\b[a-z][a-z\d+.-]*:\/\/|\bwww\.|[\p{L}\p{N}-]\.(?:com|net|org|info|biz|io|co|me|ae|uk|in|us|ca|au|de|fr|app|ly|gg|link|xyz|site|online)(?![\p{L}\p{N}]))/iu;

/** A readable reason the text cannot be published, or null. */
export function publicTextProblem(value: string, label: string, maximum: number): string | null {
  if (value.trim().length > maximum) return `${label} must be ${maximum} characters or fewer.`;
  // NFKC folds look-alike forms such as full-width digits.
  const text = value.normalize("NFKC");
  if (email.test(text)) return `${label} is shown publicly, so it cannot contain an email address.`;
  if (link.test(text)) return `${label} is shown publicly, so it cannot contain a web address.`;
  if (phone.test(text)) return `${label} is shown publicly, so it cannot contain a phone number or other long number.`;
  return null;
}

function publicText(label: string, maximum: number) {
  return nonempty.superRefine((value, context) => {
    const message = publicTextProblem(value, label, maximum);
    if (message) context.addIssue({ code: "custom", message });
  });
}

export const publicPetName = publicText("Pet name", MAX_PET_NAME);
export const publicGeneralArea = publicText("General area", MAX_GENERAL_AREA);
