import Link from "next/link";
import { FlyerHeader, Screen } from "@/ui";

export default function Home() {
  return (
    <Screen
      header={
        <FlyerHeader
          title="PetTrail"
          status="Lost pet search log · Test data only"
        />
      }
      action={
        <>
          <Link href="/lost" className="pt-btn pt-btn-primary pt-btn-full">
            Report a lost pet
          </Link>
          <Link href="/sighting" className="pt-btn pt-btn-secondary pt-btn-full">
            Saw an animal
          </Link>
        </>
      }
    >
      <section
        aria-label="Test data notice"
        style={{
          border: "var(--border-width) solid var(--ink)",
          backgroundColor: "var(--flyer)",
          padding: "12px",
        }}
      >
        <p style={{ margin: 0, fontWeight: 600 }}>
          Test data only. Do not enter real names, phone numbers, exact addresses or number plates.
        </p>
      </section>

      <section className="pt-stack" aria-labelledby="home-lost-heading">
        <h2 id="home-lost-heading" className="pt-heading">
          Lost your pet?
        </h2>
        <p style={{ margin: 0 }}>
          Post a lost report with a description and optional photos. Add photos any time later.
        </p>
      </section>

      <section className="pt-stack" aria-labelledby="home-sighting-heading">
        <h2 id="home-sighting-heading" className="pt-heading">
          Saw an animal?
        </h2>
        <p style={{ margin: 0 }}>
          Send what you saw, where and when with no account needed.
        </p>
      </section>

      <section
        className="pt-stack"
        aria-labelledby="home-owner-heading"
        style={{
          borderTop: "1px solid var(--rule)",
          paddingTop: "12px",
        }}
      >
        <h2 id="home-owner-heading" className="pt-heading">
          Owner HQ
        </h2>
        <p style={{ margin: 0, color: "var(--muted)" }}>
          Check your pets, review possible matches and update the search diary.
        </p>
        <Link
          href="/pet"
          style={{
            display: "inline-flex",
            alignItems: "center",
            minHeight: "var(--touch-min)",
            fontWeight: 600,
          }}
        >
          Go to my pets
        </Link>
      </section>

      <Link
        href="/near"
        style={{ display: "inline-flex", alignItems: "center", minHeight: "var(--touch-min)", fontWeight: 600 }}
      >
        Lost pets and sightings near me
      </Link>

      <Link
        href="/community"
        style={{ display: "inline-flex", alignItems: "center", minHeight: "var(--touch-min)", fontWeight: 600 }}
      >
        Volunteers, clinics and nearby alerts
      </Link>
    </Screen>
  );
}
