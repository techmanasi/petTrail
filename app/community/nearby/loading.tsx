import { FlyerHeader, Screen } from "@/ui";

export default function Loading() {
  return <Screen header={<FlyerHeader title="Nearby alerts" />}><p role="status">Loading…</p></Screen>;
}
