import { OwnerHq } from "./owner-hq";

export default async function Page({ params }: PageProps<"/pet/[petId]">) {
  const { petId } = await params;
  return <OwnerHq key={petId} petId={petId} />;
}
