import { Suspense } from "react";
import { FlyerHeader, Screen } from "@/ui";
import { LostReportClient } from "./LostReportClient";

function LostFallback() {
  return (
    <Screen header={<FlyerHeader title="Lost" size="masthead" status="Loading form" />}>
      <p role="status" className="pt-data">
        Loading lost pet form...
      </p>
    </Screen>
  );
}

export default function LostPage() {
  return (
    <Suspense fallback={<LostFallback />}>
      <LostReportClient />
    </Suspense>
  );
}
