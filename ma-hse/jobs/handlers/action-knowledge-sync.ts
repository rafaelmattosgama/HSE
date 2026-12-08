import { logger } from "@/lib/logger";
import { syncActionKnowledge } from "@/lib/services/action-knowledge-sync";

export type ActionKnowledgeJob = { actionId: string } | { reconcile: true };

export async function handleActionKnowledgeSync(data: ActionKnowledgeJob) {
  if ("reconcile" in data) {
    const { reconcileActionKnowledge } = await import("@/lib/services/action-knowledge-reconcile");
    const result = await reconcileActionKnowledge();
    logger.info(result, "action_knowledge_reconcile_done");
    return;
  }
  const result = await syncActionKnowledge(data.actionId);
  logger.info({ actionId: data.actionId, result }, "action_knowledge_sync_done");
}
