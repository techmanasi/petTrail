import { AgentLog } from "@/app/log/AgentLog";

export default async function LogPetPage({ params }: { params: Promise<{ petId: string }> }) {
  const { petId } = await params;
  return <AgentLog petId={petId} />;
}
