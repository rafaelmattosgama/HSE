import { CompetenceCellState } from "@prisma/client";
import {
  BLOCKED_REASON_MEDICAL_FITNESS_EXPIRED,
  BLOCKED_REASON_TRAINING_CERTIFICATE_EXPIRED,
} from "@/lib/services/competence-state-service";
import { formatMonthYear } from "@/lib/format";
import type { CompetencesUiDictionary } from "@/lib/ui-language";

type CellLike = {
  state: CompetenceCellState | string;
  validUntil: Date | string | null;
  daysToExpiry: number | null;
};

/** §4: cell text is dynamic (date / days), never a static label alone. Validity dates are
 * date-only values stored at midnight UTC, so the month is read in UTC. */
export function formatCompetenceCellText(cell: CellLike, labels: CompetencesUiDictionary, locale: string): string {
  const monthYear = (value: Date | string) => formatMonthYear(value, { locale, timeZone: "UTC" });
  switch (cell.state) {
    case CompetenceCellState.VALID:
      return cell.validUntil ? labels.cellValidUntil.replace("{date}", monthYear(cell.validUntil)) : labels.stateValid;
    case CompetenceCellState.EXPIRING:
      return cell.daysToExpiry != null
        ? labels.cellExpiringInDays.replace("{days}", String(cell.daysToExpiry))
        : labels.stateExpiring;
    case CompetenceCellState.EXPIRED:
      return cell.validUntil ? labels.cellExpiredOn.replace("{date}", monthYear(cell.validUntil)) : labels.stateExpired;
    case CompetenceCellState.MISSING:
      return labels.stateMissing;
    case CompetenceCellState.AWAITING_ASSESSMENT:
      return labels.stateAwaitingAssessment;
    case CompetenceCellState.AWAITING_AUTHORIZATION:
      return labels.stateAwaitingAuthorization;
    case CompetenceCellState.SUSPENDED:
      return labels.stateSuspended;
    case CompetenceCellState.REVOKED:
      return labels.stateRevoked;
    case CompetenceCellState.NOT_APPLICABLE:
      return labels.stateNotApplicable;
    default:
      return cell.state;
  }
}

/** §2.4: a lapsed training certificate or (dead by default) medical fitness
 * check produce a stable code, not free text — translate it here. Anything
 * else is a person's own suspension/revocation reason and passes through. */
export function formatCompetenceBlockedReason(blockedReason: string | null, labels: CompetencesUiDictionary): string | null {
  if (!blockedReason) return null;
  if (blockedReason === BLOCKED_REASON_TRAINING_CERTIFICATE_EXPIRED) return labels.cellBlockedTrainingExpired;
  if (blockedReason === BLOCKED_REASON_MEDICAL_FITNESS_EXPIRED) return labels.cellBlockedMedicalExpired;
  return blockedReason;
}
