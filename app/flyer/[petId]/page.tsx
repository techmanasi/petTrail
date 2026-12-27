import { FlyerScreen } from "@/app/flyer/FlyerScreen";

export default async function FlyerPage({ params }: { params: Promise<{ petId: string }> }) {
  const { petId } = await params;
  return <FlyerScreen petId={petId} />;
}
