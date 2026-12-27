import { AgentLog } from "@/app/log/AgentLog";

export const metadata = { title: "Agent log" };

export default async function LogPetPage({ params }: { params: Promise<{ petId: string }> }) {
  const { petId } = await params;
  return <AgentLog petId={petId} />;
}
