import { AgentDetailClient } from "@/features/agents/agent-detail-client";

export default async function AdminAgentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <AgentDetailClient agentId={id} />;
}
