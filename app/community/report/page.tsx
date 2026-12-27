import Link from "next/link";
import { id as uuid } from "@/contracts/domain";
import { FlyerHeader, Screen } from "@/ui";
import { ReportAbuse } from "../ReportAbuse";

const KINDS = ["pet", "sighting", "message"] as const;

// Linked as /community/report?kind=pet&id=<uuid> from any screen that shows the target.
export default async function Page({ searchParams }: { searchParams: Promise<{ kind?: string; id?: string }> }) {
  const query = await searchParams;
  const kind = KINDS.find(value => value === query.kind);
  const target = kind && uuid.safeParse(query.id).success ? { kind, id: query.id! } : null;
  return (
    <Screen header={<FlyerHeader title="Report abuse" status="Test data only" />}
      action={<Link className="pt-btn pt-btn-secondary" href="/">Back to home</Link>}>
      {target ? <>
        <p style={{ margin: 0 }}>Tell us what is wrong with this {target.kind}.</p>
        <ReportAbuse target={target} startOpen />
      </> : <p>Nothing to report here. Open this page from a pet, sighting or message.</p>}
    </Screen>
  );
}
