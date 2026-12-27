import { headers } from "next/headers";
import { getDefaultPool } from "@/app/api/intake/shared";
import { nearbyState } from "@/app/community/nearby/state";
import { currentOwner } from "@/lib/auth";
import { NearMe } from "./NearMe";

export const metadata = { title: "Lost near me" };

export default async function Page() {
  const request = new Request("http://pettrail.invalid", { headers: new Headers(await headers()) });
  const state = await nearbyState(await getDefaultPool(), currentOwner, request);
  return <NearMe home={state.home} />;
}
