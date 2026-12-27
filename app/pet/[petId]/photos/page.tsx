import { AddPhoto } from "./add-photo";

export const metadata = { title: "Add a photo" };

export default async function Page({ params }: PageProps<"/pet/[petId]/photos">) {
  const { petId } = await params;
  return <AddPhoto key={petId} petId={petId} />;
}
