import { Suspense } from "react";
import { FlyerHeader, Screen } from "@/ui";
import { SightingClient } from "./SightingClient";

function SightingFallback() {
  return (
    <Screen header={<FlyerHeader title="Saw an animal?" status="Loading form" />}>
      <p role="status" className="pt-data">
        Loading sighting form...
      </p>
    </Screen>
  );
}

export const metadata = { title: "Report a sighting" };

export default function SightingPage() {
  return (
    <Suspense fallback={<SightingFallback />}>
      <SightingClient />
    </Suspense>
  );
}
