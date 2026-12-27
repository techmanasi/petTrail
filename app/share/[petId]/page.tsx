import { SharePet } from "@/app/share/SharePet";

export const metadata = { title: "Lost pet" };

export default async function SharePetPage({ params }: { params: Promise<{ petId: string }> }) {
  const { petId } = await params;
  return <SharePet petId={petId} />;
}
