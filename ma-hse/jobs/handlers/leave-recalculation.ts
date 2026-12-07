import { recalculateOngoingLeaves } from "@/lib/services/leave-recalculation";

export async function handleLeaveRecalculation(data: { plantId: string }) {
  return recalculateOngoingLeaves(data.plantId);
}
