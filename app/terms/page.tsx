import Link from "next/link";
import { FlyerHeader, Screen } from "@/ui";

export default function Page() {
  return (
    <Screen header={<FlyerHeader title="Terms" status="Version 2 · Test data only" />}
      action={<Link className="pt-btn pt-btn-secondary" href="/">Back to home</Link>}>
      <h2 className="pt-heading">Your photos</h2>
      <p>Images you add to PetTrail will be used to train models.</p>
      <p>We keep a copy of every image for this. Removing a report or a photo hides it from the app but does not delete the image or its record.</p>
      <p>You give this permission when you send a report, and <strong>you cannot withdraw it later</strong>.</p>
      <p>Do not add an image if you do not agree, or if you do not have the right to share it. A lost or sighting report works with words alone.</p>
      <h2 className="pt-heading">Test data</h2>
      <p>This is a proof of concept. Add test data only: no people, number plates or other personal details.</p>
    </Screen>
  );
}
