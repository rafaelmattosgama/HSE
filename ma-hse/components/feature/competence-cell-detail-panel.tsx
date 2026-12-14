"use client";

import { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import { RoleCode } from "@prisma/client";
import { CompetenceRecordEditForm } from "@/components/feature/competence-record-edit-form";
import { X } from "lucide-react";
import { STATE_META } from "@/components/feature/competence-matrix-manager";
import { CreateCompetenceAction, type CompetenceActionOwnerOption } from "@/components/feature/create-competence-action";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { actionStatusTone } from "@/lib/status-tone";
import { Dialog } from "@/components/ui/dialog";
import { ApiError, requireApiResponse } from "@/lib/client-api";
import { formatCompetenceBlockedReason, formatCompetenceCellText } from "@/lib/competence-cell-text";
import { formatDate, formatDateTime } from "@/lib/format";
import { groupCompetenceHistory } from "@/lib/competence-history-grouping";
import {
  BLOCKED_REASON_MEDICAL_FITNESS_EXPIRED,
  BLOCKED_REASON_TRAINING_CERTIFICATE_EXPIRED,
} from "@/lib/services/competence-state-service";
import type { CompetencesUiDictionary } from "@/lib/ui-language";
import { FormMessage } from "@/components/ui/form-message";

type CompetenceRowWire = {
  competenceTypeId: string;
  code: string;
  name: string;
  category: string;
  state: string;
  isRequired: boolean;
  requirementSource: string | null;
  validUntil: string | null;
  daysToExpiry: number | null;
  blockedReason: string | null;
  currentAuthorizationId: string | null;
};

export type HistoryEventWire =
  | { type: "TRAINING"; id: string; occurredAt: string; competenceTypeId: string; entryGroupId: string | null; result: string; provider: string | null; trainerName: string | null; certificateExpiresAt: string | null; durationHours: number | null; certificateNumber: string | null; notes: string | null }
  | { type: "ASSESSMENT"; id: string; occurredAt: string; competenceTypeId: string; entryGroupId: string | null; result: string; method: string; assessorName: string | null; score: number | null; observations: string | null }
  | { type: "AUTHORIZATION_GRANTED"; id: string; occurredAt: string; competenceTypeId: string; entryGroupId: string | null; validFrom: string; validUntil: string; restrictions: string | null; grantedByName: string | null }
  | { type: "AUTHORIZATION_SUSPENDED"; id: string; occurredAt: string; competenceTypeId: string; reason: string | null; actorName: string | null }
  | { type: "AUTHORIZATION_REACTIVATED"; id: string; occurredAt: string; competenceTypeId: string; actorName: string | null }
  | { type: "AUTHORIZATION_REVOKED"; id: string; occurredAt: string; competenceTypeId: string; reason: string | null; actorName: string | null };

/** §8: an Action created from a gap, via CompetenceActionLink — never a direct FK on Action. */
type LinkedActionWire = {
  id: string;
  competenceTypeId: string;
  actionId: string;
  title: string;
  status: string;
  priority: string;
  dueDate: string;
  closedAt: string | null;
  createdAt: string;
};

type ProfileWire = {
  worker: { id: string; name: string; roleName: string | null; areaName: string | null };
  competences: CompetenceRowWire[];
  history: HistoryEventWire[];
  actionLinks: LinkedActionWire[];
};

type ActiveForm = "entry" | "suspend" | "reactivate" | "revoke" | "action" | null;

function roleCanAny(viewerRole: RoleCode, allowed: RoleCode[]) {
  return viewerRole === RoleCode.N0_ADMIN || viewerRole === RoleCode.N1_CORPORATE || allowed.includes(viewerRole);
}

function todayInputValue() {
  return new Date().toISOString().slice(0, 10);
}

export function CompetenceCellDetailPanel({
  plant,
  labels,
  viewerRole,
  competenceWorkerId,
  competenceTypeId,
  competenceTypeName,
  competenceType,
  workerName,
  owners,
  assessorOptions,
  onClose,
  onChanged,
  locale,
  timeZone,
}: {
  plant: string;
  labels: CompetencesUiDictionary;
  viewerRole: RoleCode;
  competenceWorkerId: string;
  competenceTypeId: string;
  competenceTypeName: string;
  competenceType: { requiresAssessment: boolean; requiresAuthorization: boolean };
  workerName: string;
  owners: CompetenceActionOwnerOption[];
  assessorOptions: Array<{ id: string; name: string }>;
  onClose: () => void;
  onChanged: () => void;
  locale: string;
  /** The plant's time zone (Plant.timezone). */
  timeZone: string;
}) {
  // Event times are instants (plant zone); validity, certificate and due dates are date-only values
  // stored at midnight UTC.
  const inPlantZone = { locale, timeZone };
  const dateOnly = { locale, timeZone: "UTC" };
  const [profile, setProfile] = useState<ProfileWire | null>(null);
  const [loadError, setLoadError] = useState("");
  const [activeForm, setActiveForm] = useState<ActiveForm>(null);
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const titleId = useId();
  const workerNameId = useId();

  useEffect(() => {
    let cancelled = false;
    setLoadError("");
    fetch(`/api/plants/${plant}/competences/workers/${competenceWorkerId}`)
      .then((response) => requireApiResponse<ProfileWire>(response, labels.formError))
      .then((envelope) => {
        if (!cancelled) setProfile(envelope.data ?? null);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : labels.formError);
      });
    return () => {
      cancelled = true;
    };
  }, [plant, competenceWorkerId, labels.formError]);

  const currentRow = profile?.competences.find((row) => row.competenceTypeId === competenceTypeId) ?? null;
  const relevantHistory = useMemo(
    () => (profile?.history ?? []).filter((event) => event.competenceTypeId === competenceTypeId),
    [profile, competenceTypeId],
  );

  const historyGroups = useMemo(() => groupCompetenceHistory(relevantHistory), [relevantHistory]);

  const latestPassedTraining = relevantHistory.find(
    (event): event is HistoryEventWire & { type: "TRAINING" } => event.type === "TRAINING" && event.result === "PASSED",
  );
  const latestCompetentAssessment = relevantHistory.find(
    (event): event is HistoryEventWire & { type: "ASSESSMENT" } => event.type === "ASSESSMENT" && event.result === "COMPETENT",
  );

  const canRegister = roleCanAny(viewerRole, [RoleCode.N3_SAFETY, RoleCode.N4_SUPERVISOR, RoleCode.N6_HR]);
  const canSuspendOrReactivate = roleCanAny(viewerRole, [RoleCode.N2_PLANT_MANAGER, RoleCode.N3_SAFETY, RoleCode.N4_SUPERVISOR, RoleCode.N6_HR]);
  const canRevoke = roleCanAny(viewerRole, [RoleCode.N3_SAFETY, RoleCode.N6_HR]);
  const canCreateAction = roleCanAny(viewerRole, [RoleCode.N2_PLANT_MANAGER, RoleCode.N3_SAFETY, RoleCode.N4_SUPERVISOR]);

  const hasActiveAuthorization = currentRow ? ["VALID", "EXPIRING", "EXPIRED"].includes(currentRow.state) && currentRow.currentAuthorizationId : false;
  const hasSuspendedAuthorization = currentRow?.state === "SUSPENDED" && currentRow.currentAuthorizationId;

  const relevantActionLinks = useMemo(
    () => (profile?.actionLinks ?? []).filter((link) => link.competenceTypeId === competenceTypeId),
    [profile, competenceTypeId],
  );

  async function submit(url: string, method: string, body: unknown) {
    setSaving(true);
    setFormError("");
    try {
      const response = await fetch(url, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      await requireApiResponse(response, labels.formError);
      setActiveForm(null);
      setEditingRecordId(null);
      onChanged();
    } catch (error) {
      if (error instanceof ApiError && error.errorCode === "SEGREGATION_OF_DUTIES") {
        setFormError(labels.errorSegregationOfDuties);
      } else {
        setFormError(error instanceof Error ? error.message : labels.formError);
      }
    } finally {
      setSaving(false);
    }
  }

  const meta = currentRow ? STATE_META[currentRow.state] : null;
  const explainedBlockedReason = currentRow?.blockedReason === BLOCKED_REASON_TRAINING_CERTIFICATE_EXPIRED
    ? labels.cellPanelExplainTrainingExpired
    : currentRow?.blockedReason === BLOCKED_REASON_MEDICAL_FITNESS_EXPIRED
      ? labels.cellPanelExplainMedical
      : null;

  return (
    <Dialog
      aria-labelledby={`${titleId} ${workerNameId}`}
      onClose={onClose}
      closeDisabled={saving}
      overlayClassName="z-[95] justify-end bg-slate-950/40 backdrop-blur-[2px]"
      className="app-panel flex h-full w-full max-w-lg flex-col overflow-y-auto rounded-l-2xl shadow-2xl"
      data-onboarding="competence-cell-panel"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
        <div>
          <h2 id={titleId} className="text-lg font-semibold text-slate-900">{competenceTypeName}</h2>
          <p id={workerNameId} data-no-translate className="mt-1 text-sm text-slate-600">{workerName}</p>
        </div>
        <button type="button" onClick={onClose} className="app-icon-button" aria-label={labels.cellPanelClose}>
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 space-y-5 px-6 py-4">
        {loadError ? <FormMessage tone="error" className="text-sm font-medium text-rose-600">{loadError}</FormMessage> : null}

        {currentRow && meta ? (
          <section>
            <h3 className="app-section-eyebrow">{labels.cellPanelCurrentStateTitle}</h3>
            <div className="mt-2 flex items-center gap-2">
              <StatusBadge tone={meta.tone}>
                {formatCompetenceCellText(currentRow, labels, locale)}
              </StatusBadge>
            </div>
            {explainedBlockedReason ? (
              <p className="mt-2 text-sm text-slate-600">{explainedBlockedReason}</p>
            ) : currentRow.blockedReason ? (
              <p className="mt-2 text-sm text-slate-600">{formatCompetenceBlockedReason(currentRow.blockedReason, labels)}</p>
            ) : null}
          </section>
        ) : null}

        <section>
          <h3 className="app-section-eyebrow">{labels.cellPanelTimelineTitle}</h3>
          {relevantHistory.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">{labels.cellPanelNoHistory}</p>
          ) : (
            <ol className="mt-2 space-y-3">
              {historyGroups.map((group, groupIndex) => (
                <li key={group.entryGroupId ?? `legacy-${groupIndex}`} className="rounded-lg border border-slate-200 p-3 text-sm">
                  {group.events.length > 1 ? <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">{labels.entryGroupHistoryLabel}</p> : null}
                  <ol className="space-y-2">
                  {group.events.map((event) => (
                <li key={`${event.type}-${event.id}`} className="rounded-lg border border-slate-200 p-3 text-sm">
                  <p className="font-semibold text-slate-900">
                    {event.type === "TRAINING" && labels.eventTraining}
                    {event.type === "ASSESSMENT" && labels.eventAssessment}
                    {event.type === "AUTHORIZATION_GRANTED" && labels.eventAuthorizationGranted}
                    {event.type === "AUTHORIZATION_SUSPENDED" && labels.eventAuthorizationSuspended}
                    {event.type === "AUTHORIZATION_REACTIVATED" && labels.eventAuthorizationReactivated}
                    {event.type === "AUTHORIZATION_REVOKED" && labels.eventAuthorizationRevoked}
                  </p>
                  <p className="text-slate-500">{formatDateTime(event.occurredAt, inPlantZone)}</p>
                  {event.type === "TRAINING" ? (
                    <p className="mt-1 text-slate-700">
                      {event.result === "PASSED" ? labels.trainingResultPassed : labels.trainingResultFailed}
                      {event.provider ? ` · ${event.provider}` : ""}
                    </p>
                  ) : null}
                  {event.type === "TRAINING" && event.certificateExpiresAt ? (
                    <p className="mt-1 text-slate-700">{labels.recordCertificateValidity}: {formatDate(event.certificateExpiresAt, dateOnly)}</p>
                  ) : null}
                  {event.type === "ASSESSMENT" ? (
                    <p className="mt-1 text-slate-700">
                      {event.result === "COMPETENT" ? labels.assessmentResultCompetent : labels.assessmentResultNotYetCompetent}
                    </p>
                  ) : null}
                  {event.type === "AUTHORIZATION_GRANTED" ? (
                    <p className="mt-1 text-slate-700">
                      {formatDate(event.validFrom, dateOnly)} → {formatDate(event.validUntil, dateOnly)}
                      {event.grantedByName ? ` · ${event.grantedByName}` : ""}
                    </p>
                  ) : null}
                  {(event.type === "AUTHORIZATION_SUSPENDED" || event.type === "AUTHORIZATION_REVOKED") ? (
                    <p className="mt-1 text-slate-700">
                      {event.reason}
                      {event.actorName ? ` · ${event.actorName}` : ""}
                    </p>
                  ) : null}
                  {event.type === "AUTHORIZATION_REACTIVATED" && event.actorName ? (
                    <p className="mt-1 text-slate-700">{event.actorName}</p>
                  ) : null}
                  {(event.type === "TRAINING" || event.type === "ASSESSMENT" || event.type === "AUTHORIZATION_GRANTED") && (event.type === "AUTHORIZATION_GRANTED" ? canRevoke : canRegister) ? (
                    editingRecordId === event.id ? <>
                      <CompetenceRecordEditForm key={event.id} record={event} labels={labels} saving={saving}
                        onCancel={() => { setEditingRecordId(null); setFormError(""); }}
                        onSubmit={(data) => submit(`/api/plants/${plant}/competences/entries/${event.id}`, "PATCH", { kind: event.type, data })} />
                      {formError ? <p role="alert" className="mt-2 text-sm text-rose-600">{formError}</p> : null}
                    </> : <Button type="button" size="sm" variant="secondary" className="mt-2" disabled={saving}
                      onClick={() => { setEditingRecordId(event.id); setActiveForm(null); setFormError(""); }}>{labels.recordEdit}</Button>
                  ) : null}
                  </li>
                  ))}
                  </ol>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section>
          <h3 className="app-section-eyebrow">{labels.actionLinkedTitle}</h3>
          {relevantActionLinks.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">{labels.actionLinkedEmpty}</p>
          ) : (
            <ol className="mt-2 space-y-2">
              {relevantActionLinks.map((link) => {
                const isResolved = link.status === "CLOSED";
                return (
                  <li key={link.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{link.title}</p>
                      <p className="text-slate-500">{formatDate(link.dueDate, dateOnly)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge tone={actionStatusTone(link.status)} className="shrink-0">
                        {isResolved ? labels.actionStatusResolved : labels.actionStatusOpen}
                      </StatusBadge>
                      <Link href={`/app/${plant}/actions/${link.actionId}`} className="shrink-0 text-sm font-medium text-[var(--brand-700)] hover:underline">
                        {labels.actionOpenLink}
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          <p className="mt-2 text-xs text-slate-500">{labels.actionResolvedNote}</p>
        </section>

        {formError ? <FormMessage tone="error" className="text-sm font-medium text-rose-600">{formError}</FormMessage> : null}

        {activeForm === "entry" ? (
          <CompetenceEntryForm
            labels={labels}
            saving={saving}
            competenceType={competenceType}
            allowAuthorization={canRevoke}
            existingEntry={
              latestPassedTraining?.entryGroupId
                ? { entryGroupId: latestPassedTraining.entryGroupId, trainingCompletedAt: formatDate(latestPassedTraining.occurredAt, dateOnly) }
                : null
            }
            hasCompetentAssessment={Boolean(latestCompetentAssessment)}
            assessorOptions={assessorOptions}
            onCancel={() => setActiveForm(null)}
            onSubmit={(payload) => submit(`/api/plants/${plant}/competences/entries`, "POST", { competenceWorkerId, competenceTypeId, ...payload })}
          />
        ) : activeForm === "suspend" || activeForm === "revoke" ? (
          <ReasonForm
            labels={labels}
            saving={saving}
            onCancel={() => setActiveForm(null)}
            onSubmit={(reason) =>
              submit(
                `/api/plants/${plant}/competences/authorizations/${currentRow?.currentAuthorizationId}/${activeForm}`,
                "POST",
                { reason },
              )
            }
          />
        ) : activeForm === "reactivate" ? (
          <ReactivateForm
            labels={labels}
            saving={saving}
            onCancel={() => setActiveForm(null)}
            onSubmit={(note) =>
              submit(`/api/plants/${plant}/competences/authorizations/${currentRow?.currentAuthorizationId}/reactivate`, "POST", { note })
            }
          />
        ) : activeForm === "action" && currentRow ? (
          <CreateCompetenceAction
            plant={plant}
            labels={labels}
            locale={locale}
            competenceWorkerId={competenceWorkerId}
            competenceTypeId={competenceTypeId}
            owners={owners}
            gap={{
              competenceTypeName,
              workerName,
              state: currentRow.state,
              isRequired: currentRow.isRequired,
              validUntil: currentRow.validUntil,
              daysToExpiry: currentRow.daysToExpiry,
              roleName: profile?.worker.roleName ?? null,
              departmentName: profile?.worker.areaName ?? null,
              blockedReason: currentRow.blockedReason,
            }}
            onCreated={() => {
              setActiveForm(null);
              onChanged();
            }}
            onCancel={() => setActiveForm(null)}
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            {canRegister ? (
              <Button type="button" size="sm" onClick={() => setActiveForm("entry")}>
                {labels.entryFormOpenButton}
              </Button>
            ) : null}
            {canSuspendOrReactivate && hasActiveAuthorization ? (
              <Button type="button" size="sm" variant="destructive" onClick={() => setActiveForm("suspend")}>
                {labels.actionSuspend}
              </Button>
            ) : null}
            {canSuspendOrReactivate && hasSuspendedAuthorization ? (
              <Button type="button" size="sm" variant="secondary" onClick={() => setActiveForm("reactivate")}>
                {labels.actionReactivate}
              </Button>
            ) : null}
            {canRevoke && (hasActiveAuthorization || hasSuspendedAuthorization) ? (
              <Button type="button" size="sm" variant="destructive" onClick={() => setActiveForm("revoke")}>
                {labels.actionRevoke}
              </Button>
            ) : null}
            {canCreateAction && currentRow && currentRow.state !== "VALID" && currentRow.state !== "NOT_APPLICABLE" ? (
              <Button type="button" size="sm" variant="secondary" onClick={() => setActiveForm("action")}>
                {labels.actionCreateButton}
              </Button>
            ) : null}
          </div>
        )}
      </div>
    </Dialog>
  );
}

function CompetenceEntryForm({
  labels,
  saving,
  competenceType,
  allowAuthorization,
  existingEntry,
  hasCompetentAssessment,
  assessorOptions,
  onSubmit,
  onCancel,
}: {
  labels: CompetencesUiDictionary;
  saving: boolean;
  competenceType: { requiresAssessment: boolean; requiresAuthorization: boolean };
  allowAuthorization: boolean;
  existingEntry: { entryGroupId: string; trainingCompletedAt: string } | null;
  hasCompetentAssessment: boolean;
  assessorOptions: Array<{ id: string; name: string }>;
  onSubmit: (payload: {
    entryGroupId?: string;
    training?: { completedAt: string; result: "PASSED" | "FAILED"; provider: string | null; certificateExpiresAt: string | null; notes: string | null };
    assessment?: { assessedAt: string; result: "COMPETENT" | "NOT_YET_COMPETENT"; method: "PRACTICAL_TEST" | "OBSERVATION" | "THEORY_TEST" | "SIMULATOR"; assessorUserId: string | null; assessorName: string | null; score: number | null; observations: string | null };
    authorization?: { validFrom: string; restrictions: string | null };
  }) => void;
  onCancel: () => void;
}) {
  const [completedAt, setCompletedAt] = useState(todayInputValue());
  const [trainingResult, setTrainingResult] = useState<"PASSED" | "FAILED">("PASSED");
  const [provider, setProvider] = useState("");
  const [certificateExpiresAt, setCertificateExpiresAt] = useState("");
  const [notes, setNotes] = useState("");
  const [assessmentOpen, setAssessmentOpen] = useState(false);
  const [assessedAt, setAssessedAt] = useState(todayInputValue());
  const [assessmentResult, setAssessmentResult] = useState<"COMPETENT" | "NOT_YET_COMPETENT">("COMPETENT");
  const [method, setMethod] = useState<"PRACTICAL_TEST" | "OBSERVATION" | "THEORY_TEST" | "SIMULATOR">("PRACTICAL_TEST");
  const [assessorType, setAssessorType] = useState<"internal" | "external">("internal");
  const [assessorUserId, setAssessorUserId] = useState("");
  const [assessorName, setAssessorName] = useState("");
  const [score, setScore] = useState("");
  const [observations, setObservations] = useState("");
  const [authorizationOpen, setAuthorizationOpen] = useState(false);
  const [validFrom, setValidFrom] = useState(todayInputValue());
  const [restrictions, setRestrictions] = useState("");
  const authorizationAvailable = assessmentOpen
    ? assessmentResult === "COMPETENT"
    : !competenceType.requiresAssessment || hasCompetentAssessment;

  return (
    <form
      className="space-y-4 rounded-lg border border-slate-200 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({
          entryGroupId: existingEntry?.entryGroupId,
          training: existingEntry ? undefined : { completedAt, result: trainingResult, provider: provider.trim() || null, certificateExpiresAt: certificateExpiresAt || null, notes: notes.trim() || null },
          assessment: assessmentOpen
            ? { assessedAt, result: assessmentResult, method, assessorUserId: assessorType === "internal" ? assessorUserId || null : null, assessorName: assessorType === "external" ? assessorName.trim() || null : null, score: score ? Number(score) : null, observations: observations.trim() || null }
            : undefined,
          authorization: authorizationOpen && authorizationAvailable ? { validFrom, restrictions: restrictions.trim() || null } : undefined,
        });
      }}
    >
      <section className="space-y-3">
        <h4 className="text-sm font-semibold text-slate-900">{labels.entryFormTrainingSectionTitle}</h4>
        {existingEntry ? <p className="text-sm text-slate-500">{labels.entryFormContinuingNotice.replace("{date}", existingEntry.trainingCompletedAt)}</p> : (
          <>
            <FormField label={labels.formCompletedAt}><input type="date" required value={completedAt} onChange={(event) => setCompletedAt(event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" /></FormField>
            <FormField label={labels.formTrainingResult}><select value={trainingResult} onChange={(event) => setTrainingResult(event.target.value as "PASSED" | "FAILED")} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"><option value="PASSED">{labels.trainingResultPassed}</option><option value="FAILED">{labels.trainingResultFailed}</option></select></FormField>
            <FormField label={labels.formProvider}><input value={provider} onChange={(event) => setProvider(event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" /></FormField>
            <FormField label={labels.formCertificateExpiresAt}><input type="date" value={certificateExpiresAt} onChange={(event) => setCertificateExpiresAt(event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" /></FormField>
            <FormField label={labels.formNotes}><textarea value={notes} onChange={(event) => setNotes(event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" rows={2} /></FormField>
          </>
        )}
      </section>

      <section className="space-y-3 border-t border-slate-200 pt-3">
        <button type="button" onClick={() => setAssessmentOpen((open) => !open)} className="flex w-full items-center justify-between text-left text-sm font-semibold text-slate-900">
          {labels.entryFormAssessmentSectionTitle}<span className="text-xs font-normal text-slate-500">{assessmentOpen ? labels.entryFormCollapse : labels.entryFormExpand}</span>
        </button>
        {assessmentOpen ? <>
          <FormField label={labels.formAssessedAt}><input type="date" required value={assessedAt} onChange={(event) => setAssessedAt(event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" /></FormField>
          <FormField label={labels.formAssessmentResult}><select value={assessmentResult} onChange={(event) => setAssessmentResult(event.target.value as "COMPETENT" | "NOT_YET_COMPETENT")} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"><option value="COMPETENT">{labels.assessmentResultCompetent}</option><option value="NOT_YET_COMPETENT">{labels.assessmentResultNotYetCompetent}</option></select></FormField>
          <FormField label={labels.formAssessmentMethod}><select value={method} onChange={(event) => setMethod(event.target.value as typeof method)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"><option value="PRACTICAL_TEST">{labels.assessmentMethodPracticalTest}</option><option value="OBSERVATION">{labels.assessmentMethodObservation}</option><option value="THEORY_TEST">{labels.assessmentMethodTheoryTest}</option><option value="SIMULATOR">{labels.assessmentMethodSimulator}</option></select></FormField>
          <FormField label={labels.entryFormAssessorTypeLabel}><div className="flex gap-4"><label className="flex items-center gap-1.5"><input type="radio" checked={assessorType === "internal"} onChange={() => setAssessorType("internal")} />{labels.entryFormAssessorTypeInternal}</label><label className="flex items-center gap-1.5"><input type="radio" checked={assessorType === "external"} onChange={() => setAssessorType("external")} />{labels.entryFormAssessorTypeExternal}</label></div></FormField>
          {assessorType === "internal" ? <FormField label={labels.entryFormAssessorUserLabel}><select required value={assessorUserId} onChange={(event) => setAssessorUserId(event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"><option value="">{labels.entryFormAssessorUserPlaceholder}</option>{assessorOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}</select></FormField> : <FormField label={labels.entryFormAssessorNameLabel}><input required value={assessorName} onChange={(event) => setAssessorName(event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" /></FormField>}
          <FormField label={labels.formScore}><input type="number" min={0} max={100} value={score} onChange={(event) => setScore(event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" /></FormField>
          <FormField label={labels.formObservations}><textarea value={observations} onChange={(event) => setObservations(event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" rows={2} /></FormField>
        </> : null}
      </section>

      {competenceType.requiresAuthorization && allowAuthorization ? <section className="space-y-3 border-t border-slate-200 pt-3">
        <button type="button" disabled={!authorizationAvailable} onClick={() => setAuthorizationOpen((open) => !open)} className="flex w-full items-center justify-between text-left text-sm font-semibold text-slate-900 disabled:cursor-not-allowed disabled:text-slate-400">
          {labels.entryFormAuthorizationSectionTitle}<span className="text-xs font-normal text-slate-500">{authorizationOpen ? labels.entryFormCollapse : labels.entryFormExpand}</span>
        </button>
        {!authorizationAvailable ? <p className="text-xs text-slate-500">{labels.entryFormAuthorizationDisabledReason}</p> : null}
        {authorizationOpen && authorizationAvailable ? <><FormField label={labels.formValidFrom}><input type="date" required value={validFrom} onChange={(event) => setValidFrom(event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" /></FormField><FormField label={labels.formRestrictions}><textarea value={restrictions} onChange={(event) => setRestrictions(event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" rows={2} /></FormField></> : null}
      </section> : null}
      <FormActions labels={labels} saving={saving} onCancel={onCancel} />
    </form>
  );
}

function ReasonForm({
  labels,
  saving,
  onSubmit,
  onCancel,
}: {
  labels: CompetencesUiDictionary;
  saving: boolean;
  onSubmit: (reason: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");

  return (
    <form
      className="space-y-3 rounded-lg border border-slate-200 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(reason.trim());
      }}
    >
      <FormField label={labels.formReason}>
        <textarea required value={reason} onChange={(event) => setReason(event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" rows={2} />
      </FormField>
      <FormActions labels={labels} saving={saving} onCancel={onCancel} />
    </form>
  );
}

function ReactivateForm({
  labels,
  saving,
  onSubmit,
  onCancel,
}: {
  labels: CompetencesUiDictionary;
  saving: boolean;
  onSubmit: (note: string | null) => void;
  onCancel: () => void;
}) {
  const [note, setNote] = useState("");

  return (
    <form
      className="space-y-3 rounded-lg border border-slate-200 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(note.trim() || null);
      }}
    >
      <FormField label={labels.formNote}>
        <textarea value={note} onChange={(event) => setNote(event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" rows={2} />
      </FormField>
      <FormActions labels={labels} saving={saving} onCancel={onCancel} />
    </form>
  );
}

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-slate-700">{label}</span>
      {children}
    </label>
  );
}

function FormActions({ labels, saving, onCancel }: { labels: CompetencesUiDictionary; saving: boolean; onCancel: () => void }) {
  return (
    <div className="flex justify-end gap-2">
      <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={saving}>
        {labels.formCancel}
      </Button>
      <Button type="submit" size="sm" disabled={saving}>
        {saving ? labels.formSaving : labels.formSave}
      </Button>
    </div>
  );
}
