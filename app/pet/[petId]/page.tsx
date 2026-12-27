import { OwnerHq } from "./owner-hq";

export const metadata = { title: "Owner HQ" };

export default async function Page({ params }: PageProps<"/pet/[petId]">) {
  const { petId } = await params;
  return <OwnerHq key={petId} petId={petId} />;
}
