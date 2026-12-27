"use client";

import Link from "next/link";
import { FlyerHeader, Screen, SecondaryButton } from "@/ui";

export default function ErrorScreen({ retry }: { retry: () => void }) {
  return (
    <Screen header={<FlyerHeader title="Nearby alerts" />}
      action={<Link className="pt-btn pt-btn-secondary" href="/community">Back to community</Link>}>
      <p role="alert">Could not load your alert settings.</p>
      <SecondaryButton onClick={() => retry()}>Try again</SecondaryButton>
    </Screen>
  );
}
