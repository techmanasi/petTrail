import { headers } from "next/headers";
import { currentOwner } from "@/lib/auth";
import { getDefaultPool } from "@/app/api/intake/shared";
import { NearbyAlerts } from "./NearbyAlerts";
import { nearbyState } from "./state";

export const metadata = { title: "Nearby alerts" };

export default async function Page() {
  const request = new Request("http://pettrail.invalid", { headers: new Headers(await headers()) });
  const state = await nearbyState(await getDefaultPool(), currentOwner, request);
  return <NearbyAlerts state={state} />;
}
