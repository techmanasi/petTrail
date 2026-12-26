import { MatchReview } from "./match-review";

export default async function Page({ params }: PageProps<"/match/[candidateId]">) {
  const { candidateId } = await params;
  return <MatchReview key={candidateId} candidateId={candidateId} />;
}
