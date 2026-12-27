import { readApiError } from "@/app/_components/apiError";

/** JSON request that throws the server's readable message. */
export async function send(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(path, {
      method, signal, cache: "no-store",
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error("Could not reach the server. Try again.");
  }
  if (!response.ok) throw new Error(await readApiError(response, "That did not work"));
  return response.json();
}
