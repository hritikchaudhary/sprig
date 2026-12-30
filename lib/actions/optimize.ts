"use server";
import { requireUserId } from "@/lib/tenant";
import { refreshCare } from "@/lib/care";
import { commitProposal, previewSchedule } from "@/lib/optimization";

export async function optimizePlantSchedule(plantId: string, answer?: string) {
  return previewSchedule(await requireUserId(), plantId, answer);
}

export async function applyScheduleProposal(plantId: string, ticket: string, selected: string[]) {
  const result = await commitProposal(await requireUserId(), plantId, ticket, selected);
  refreshCare(plantId);
  return result;
}
