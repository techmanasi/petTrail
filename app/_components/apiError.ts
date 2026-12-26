import { httpError } from "@/contracts/http";

export async function readApiError(response: Response, fallback: string): Promise<string> {
  try {
    const json: unknown = await response.json();
    const parsed = httpError.safeParse(json);
    if (parsed.success) {
      return parsed.data.message;
    }
    if (
      typeof json === "object" &&
      json !== null &&
      "message" in json &&
      typeof (json as { message: unknown }).message === "string" &&
      (json as { message: string }).message.trim().length > 0
    ) {
      return (json as { message: string }).message.trim();
    }
  } catch {
    // Non-JSON error response (e.g., 500 HTML/text) falls back to generic message below.
  }
  return `${fallback} (HTTP ${response.status}).`;
}
