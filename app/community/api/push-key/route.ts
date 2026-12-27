import { api } from "@/contracts/http";

// Read on each request, so keys can be set without rebuilding.
export const dynamic = "force-dynamic";

export function GET() {
  const set = process.env.VAPID_PUBLIC_KEY?.trim() && process.env.VAPID_PRIVATE_KEY?.trim();
  return Response.json(api.pushKey.response.parse({ publicKey: set ? process.env.VAPID_PUBLIC_KEY!.trim() : null }));
}
