import { MasterDataEntityType, RoleCode } from "@prisma/client";
import Link from "next/link";
import { notFound } from "next/navigation";
import { redirect } from "next/navigation";
import { getRequestSession } from "@/lib/auth/session";
import { getCreatableRoles } from "@/lib/rbac/user-management";
import { UserManager } from "@/components/feature/user-manager";
import { QrTokenManager } from "@/components/feature/qr-token-manager";
import { RepeatabilityAlertEditor } from "@/components/feature/repeatability-alert-editor";
import { SafetyCommunicationRecipientManager } from "@/components/feature/safety-communication-recipient-manager";
import { SafetyDaysAdminEditor } from "@/components/feature/safety-days-admin-editor";
import { SafetyKpiHistoryImporter } from "@/components/feature/safety-kpi-history-importer";
import { SewoRecipientListManager } from "@/components/feature/sewo-recipient-list-manager";
import { RoleModuleManager } from "@/components/feature/role-module-manager";
import { getPlantRoleModuleSettings } from "@/lib/services/role-module-service";
import { SlaEditor } from "@/components/feature/sla-editor";
import { LanguageSelector } from "@/components/feature/language-selector";
import { MasterDataManager } from "@/components/feature/master-data-manager";
import { N0MasterDataManager } from "@/components/feature/n0-master-data-manager";
import { CompetenceTypeManager } from "@/components/feature/competence-type-manager";
import { TrainingTopicManager } from "@/components/feature/training-topic-manager";
import { getTrainingUi } from "@/lib/training-ui";
import { HelpPopover } from "@/components/ui/help-popover";
import { findPlantByCode } from "@/lib/plant";
import { prisma } from "@/lib/prisma";
import { canManagePlantQr } from "@/lib/plant-qr";
import { getPlantQrState } from "@/lib/services/plant-qr-service";
import { env } from "@/lib/env";
import { isAllPlantsScope } from "@/lib/plant-scope";
import { canManageSafetyCommunicationAlertRecipients } from "@/lib/rbac/safety-communication-alerts";
import { canManagePlantEquipment } from "@/lib/rbac/master-data";
import { canOpenPlantAdmin } from "@/lib/rbac/plant-admin";
import { getServerUiLocale } from "@/lib/server-ui-language";
import { getAgentAuditUi } from "@/lib/agent-audit-ui";
import { getUiDictionary } from "@/lib/ui-language";
import { getPlantRepeatabilityAlertConfig, getPlantSafetyDaysConfig } from "@/lib/services/parameter-service";
import { ensureDefaultNearMissTypes } from "@/lib/services/near-miss-type-service";
import { getLocalizedN0MasterDataUi } from "@/lib/services/master-data-ui-localization";
import { localizeMasterDataRows } from "@/lib/services/master-data-translation-service";
import { SafetyCommunicationAlertService } from "@/lib/services/safety-communication-alert-service";
import { ensureDefaultUnsafeActTypes } from "@/lib/services/unsafe-act-type-service";
import { ensureDefaultUnsafeConditionTypes } from "@/lib/services/unsafe-condition-type-service";
import { listSewoReportRecipients } from "@/lib/services/sewo-recipient-service";
import { plantPageMetadata } from "@/lib/page-metadata";

export const generateMetadata = plantPageMetadata("admin");

export default async function AdminPage({
  params,
}: {
  params: Promise<{ plant: string }>;
}) {
  const { plant } = await params;
  const session = await getRequestSession();
  if (isAllPlantsScope(plant)) {
    const firstPlant = session?.user.plantRoles.find((entry) => entry.plantCode)?.plantCode;
    redirect(firstPlant ? `/app/${firstPlant}/admin` : "/app/corporate");
  }
  const plantRow = await findPlantByCode(plant);
  if (!plantRow) {
    notFound();
  }

  const actorRole = session?.user.plantRoles.some((entry) => entry.role === RoleCode.N0_ADMIN)
    ? RoleCode.N0_ADMIN
    : session?.user.plantRoles.some((entry) => entry.role === RoleCode.N1_CORPORATE)
      ? RoleCode.N1_CORPORATE
    : session?.user.plantRoles.find((entry) => entry.plantCode === plant)?.role;
  // The menu hides Administration from N4–N6; a typed URL must not open it either, nor seed the plant's defaults.
  if (!canOpenPlantAdmin(actorRole)) {
    redirect(`/app/${plant}/dashboards`);
  }

  await Promise.all([
    ensureDefaultNearMissTypes(plantRow.id),
    ensureDefaultUnsafeActTypes(plantRow.id),
    ensureDefaultUnsafeConditionTypes(plantRow.id),
  ]);
  const uiLocale = await getServerUiLocale({
    userLanguage: session?.user.language,
    plantLanguage: plantRow.defaultLanguage,
  });
  const ui = getUiDictionary(uiLocale);
  const masterDataUi = await getLocalizedN0MasterDataUi(uiLocale);

  const canManageUsers =
    actorRole === RoleCode.N0_ADMIN ||
    actorRole === RoleCode.N1_CORPORATE ||
    actorRole === RoleCode.N2_PLANT_MANAGER ||
    actorRole === RoleCode.N3_SAFETY;
  const manageableUserRoles =
    actorRole === RoleCode.N2_PLANT_MANAGER
      ? [RoleCode.N6_HR]
      : actorRole === RoleCode.N3_SAFETY
        ? [RoleCode.N4_SUPERVISOR, RoleCode.N5_OPERATOR, RoleCode.N6_HR]
        : undefined;
  const canViewAgentAudit =
    actorRole === RoleCode.N0_ADMIN || actorRole === RoleCode.N1_CORPORATE || actorRole === RoleCode.N3_SAFETY;
  const canManageSafetyCommunicationRecipients = canManageSafetyCommunicationAlertRecipients(actorRole);
  const roleModuleConfig = actorRole === RoleCode.N3_SAFETY ? await getPlantRoleModuleSettings(plantRow.id) : null;
  const allowedCreateRoles = actorRole ? getCreatableRoles(actorRole) : [];
  // §2.7: the competence catalog and requirement matrix belong to the plant's
  // N3_SAFETY, with N1_CORPORATE able to intervene. N0_ADMIN keeps read
  // access for support but is rendered read-only — see the route guards.
  const canManageCompetenceCatalog =
    actorRole === RoleCode.N1_CORPORATE || actorRole === RoleCode.N3_SAFETY;
  const canViewCompetenceCatalog = actorRole === RoleCode.N0_ADMIN || canManageCompetenceCatalog;
  const canImportHistoricalSafetyKpis = actorRole === RoleCode.N0_ADMIN || actorRole === RoleCode.N1_CORPORATE || actorRole === RoleCode.N3_SAFETY;
  // The QR card carries the plant's live QR links: only the profiles that manage them receive it.
  const qrState = canManagePlantQr(actorRole) ? await getPlantQrState(plantRow.id) : null;

  const [
    sla,
    rules,
    areas,
    workstations,
    equipments,
    workers,
    unsafeActTypes,
    unsafeConditionTypes,
    nearMissTypes,
    injuryTypes,
    safetyCommunicationRecipients,
    safetyCommunicationRecipientOptions,
    sewoRecipients,
    repeatabilityConfig,
    safetyDaysConfig,
    competenceTypes,
    trainingTopics,
  ] = await Promise.all([
    prisma.systemParameter.findUnique({
      where: {
        plantId_key: {
          plantId: plantRow.id,
          key: "SLA_CONFIG",
        },
      },
    }),
    prisma.alertRule.findMany({
      where: {
        plantId: plantRow.id,
      },
      include: {
        repetitionRule: true,
      },
    }),
    prisma.area.findMany({
      where: { plantId: plantRow.id, isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.workstation.findMany({
      where: { plantId: plantRow.id, isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.equipment.findMany({
      where: {
        plantId: plantRow.id,
        ...(canManagePlantEquipment(actorRole) ? {} : { isActive: true }),
      },
      orderBy: { name: "asc" },
    }),
    prisma.employeeDirectory.findMany({
      // Admin is the source of truth for worker status. Keep inactive rows
      // visible here so they can be audited/reactivated instead of appearing
      // to have been deleted.
      where: { plantId: plantRow.id },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
    }),
    prisma.unsafeActType.findMany({
      where: { plantId: plantRow.id, isActive: true },
      orderBy: [{ category: "asc" }, { name: "asc" }, { code: "asc" }],
    }),
    prisma.unsafeConditionType.findMany({
      where: { plantId: plantRow.id, isActive: true },
      orderBy: [{ category: "asc" }, { name: "asc" }, { code: "asc" }],
    }),
    prisma.nearMissType.findMany({
      where: { plantId: plantRow.id, isActive: true },
      orderBy: [{ code: "asc" }, { name: "asc" }],
    }),
    prisma.injuryType.findMany({
      where: { plantId: plantRow.id, isActive: true },
      orderBy: [{ code: "asc" }, { name: "asc" }],
    }),
    canManageSafetyCommunicationRecipients
      ? SafetyCommunicationAlertService.listRecipients(plantRow.id)
      : Promise.resolve([]),
    canManageSafetyCommunicationRecipients
      ? SafetyCommunicationAlertService.listRecipientOptions(plantRow.id)
      : Promise.resolve({ users: [], departments: [] }),
    actorRole === RoleCode.N0_ADMIN ? listSewoReportRecipients(plantRow.id) : Promise.resolve([]),
    getPlantRepeatabilityAlertConfig(plantRow.id),
    getPlantSafetyDaysConfig(plantRow.id),
    canViewCompetenceCatalog
      ? prisma.competenceType.findMany({ where: { plantId: plantRow.id }, orderBy: [{ displayOrder: "asc" }, { name: "asc" }] })
      : Promise.resolve([]),
    canViewCompetenceCatalog
      ? prisma.plantTrainingTopic.findMany({ where: { plantId: plantRow.id }, orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } })
      : Promise.resolve([]),
  ]);
  const [localizedAreas, localizedWorkstations, localizedEquipments] = await Promise.all([
    localizeMasterDataRows(MasterDataEntityType.AREA, areas, uiLocale),
    localizeMasterDataRows(MasterDataEntityType.WORKSTATION, workstations, uiLocale),
    localizeMasterDataRows(MasterDataEntityType.EQUIPMENT, equipments, uiLocale),
  ]);
  const localizedAreaById = new Map(localizedAreas.map((area) => [area.id, area.name]));

  const userPlantRoles = canManageUsers
    ? await prisma.userPlantRole.findMany({
        where: {
          OR: [
            { plantId: plantRow.id },
            ...(actorRole === RoleCode.N0_ADMIN || actorRole === RoleCode.N1_CORPORATE
              ? [{ plantId: null, role: { code: RoleCode.N1_CORPORATE } }]
              : []),
          ],
        },
        include: {
          role: true,
          user: true,
        },
      })
    : [];

  const slaConfig = (sla?.valueJson as { LOW?: number; MEDIUM?: number; HIGH?: number } | null) ?? {
    LOW: 21,
    MEDIUM: 14,
    HIGH: 7,
  };

  const users = userPlantRoles
    .map((entry) => ({
      id: entry.user.id,
      email: entry.user.email,
      name: entry.user.name,
      language: entry.user.language,
      isActive: entry.user.isActive,
      role: entry.role.code,
      departmentId: entry.departmentId,
      createdAt: entry.user.createdAt,
      updatedAt: entry.user.updatedAt,
    }))
    .sort((a, b) => {
      if (a.role !== b.role) return a.role.localeCompare(b.role);
      return a.name.localeCompare(b.name);
    });

  return (
    <>
      <header data-onboarding="plant-admin" className="rounded-2xl bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">{ui.modules.admin}</h1>
      </header>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{ui.modules.settings}</h2>
        <div className="flex flex-wrap items-center gap-3">
          <LanguageSelector currentLocale={uiLocale} label={ui.dashboard.language} />
          {canViewAgentAudit ? (
            <Link href={`/app/${plant}/admin/agent-audit`} data-onboarding="agent-audit" className="app-toolbar">
              {getAgentAuditUi(uiLocale).title}
            </Link>
          ) : null}
        </div>
      </section>

      {roleModuleConfig ? <RoleModuleManager
        key={`role-modules:${plant}`}
        plantCode={plant}
        authorized={roleModuleConfig.authorized}
        initialRoles={roleModuleConfig.roles}
        labels={masterDataUi}
        moduleLabels={{
          ACTIONS: ui.modules.actions, SEWO: ui.modules.sewo,
          SMAT: ui.modules.smat, COMMUNICATIONS: ui.modules.communications,
          OCCUPATIONAL_HEALTH: ui.modules.occupationalHealth, COMPETENCE_AUTHORIZATIONS: ui.modules.competences,
          FIRE_SAFETY_EQUIPMENT: ui.modules.fireEquipment,
        }}
      /> : null}

      <section className="grid gap-4 md:grid-cols-2">
        <SlaEditor
          initial={{
            LOW: Number(slaConfig.LOW ?? 21),
            MEDIUM: Number(slaConfig.MEDIUM ?? 14),
            HIGH: Number(slaConfig.HIGH ?? 7),
          }}
          labels={masterDataUi}
        />
        <SafetyDaysAdminEditor
          initialManualLastAccidentDate={safetyDaysConfig.manualLastAccidentDate}
          initialHistoricalRecordDays={safetyDaysConfig.historicalRecordDays}
          initialHistoricalRecordStartDate={safetyDaysConfig.historicalRecordStartDate}
          labels={masterDataUi}
        />
        {qrState ? (
          <QrTokenManager labels={masterDataUi} initialState={qrState} reportGenerationBlocked={env.DEMO_MODE} />
        ) : null}
      </section>

      {canImportHistoricalSafetyKpis ? (
        <SafetyKpiHistoryImporter allowReplace={actorRole === RoleCode.N0_ADMIN || actorRole === RoleCode.N1_CORPORATE} locale={uiLocale} />
      ) : null}

      <RepeatabilityAlertEditor
        endpoint={`/api/plants/${plant}/admin/repeatability-alerts`}
        title={ui.dashboard.repeatabilityAlerts}
        description={ui.dashboard.plantRepeatabilityAlertsDescription}
        initial={repeatabilityConfig}
        labels={ui.dashboard}
      />

      {actorRole === RoleCode.N0_ADMIN || actorRole === RoleCode.N3_SAFETY ? (
        <N0MasterDataManager
          key={`n0-master-data:${plant}`}
          plantCode={plant}
          initialAreas={localizedAreas.map((item) => ({ id: item.id, code: item.code, name: item.name, originalName: item.originalName }))}
          initialWorkstations={localizedWorkstations.map((item) => ({ id: item.id, code: item.code, name: item.name, originalName: item.originalName }))}
          initialEquipments={localizedEquipments.map((item) => ({
            id: item.id,
            code: item.code,
            name: item.name,
            originalName: item.originalName,
            isActive: item.isActive,
          }))}
          initialWorkers={workers.map((item) => ({ id: item.id, employeeNo: item.employeeNo, name: item.name, dept: item.dept, isActive: item.isActive }))}
          initialNearMissTypes={nearMissTypes.map((item) => ({ id: item.id, code: item.code, name: item.name }))}
          initialUnsafeActTypes={unsafeActTypes.map((item) => ({ id: item.id, code: item.code, name: item.name, category: item.category }))}
          initialUnsafeConditionTypes={unsafeConditionTypes.map((item) => ({ id: item.id, code: item.code, name: item.name, category: item.category }))}
          initialInjuryTypes={injuryTypes.map((item) => ({ id: item.id, code: item.code, name: item.name }))}
          visibleCatalogTypes={
            actorRole === RoleCode.N3_SAFETY && canManagePlantEquipment(actorRole)
              ? ["area", "workstation", "equipment"]
              : undefined
          }
          labels={masterDataUi}
        />
      ) : (
        <MasterDataManager
          key={`master-data:${plant}`}
          plantCode={plant}
          initialAreas={localizedAreas.map((item) => ({ id: item.id, code: item.code, name: item.name, originalName: item.originalName }))}
          initialWorkstations={localizedWorkstations.map((item) => ({ id: item.id, code: item.code, name: item.name, originalName: item.originalName }))}
          initialWorkers={workers.map((item) => ({ id: item.id, employeeNo: item.employeeNo, name: item.name, dept: item.dept, isActive: item.isActive }))}
          labels={masterDataUi}
        />
      )}

      {canViewCompetenceCatalog && <TrainingTopicManager plant={plant} topics={trainingTopics} ui={getTrainingUi(uiLocale)} readOnly={!canManageCompetenceCatalog} />}
      {canViewCompetenceCatalog ? (
        <CompetenceTypeManager
          plant={plant}
          labels={ui.competences}
          initialTypes={competenceTypes.map((type) => ({
            id: type.id,
            code: type.code,
            name: type.name,
            category: type.category,
            requiresTraining: type.requiresTraining,
            requiresAssessment: type.requiresAssessment,
            requiresAuthorization: type.requiresAuthorization,
            validityMonths: type.validityMonths,
            refresherMonths: type.refresherMonths,
            legalReference: type.legalReference,
            displayOrder: type.displayOrder,
            isActive: type.isActive,
          }))}
          readOnly={!canManageCompetenceCatalog}
        />
      ) : null}

      {actorRole === RoleCode.N0_ADMIN ? (
        <SewoRecipientListManager
          key={`sewo-recipients:${plant}`}
          plantCode={plant}
          initialRecipients={sewoRecipients}
          labels={masterDataUi}
        />
      ) : null}

      {canManageSafetyCommunicationRecipients ? (
        <SafetyCommunicationRecipientManager
          plantCode={plant}
          initialRecipients={safetyCommunicationRecipients.map((recipient) => ({
            ...recipient,
            departmentName: localizedAreaById.get(recipient.departmentId) ?? recipient.departmentName,
          }))}
          users={safetyCommunicationRecipientOptions.users}
          departments={safetyCommunicationRecipientOptions.departments.map((department) => ({
            ...department,
            name: localizedAreaById.get(department.id) ?? department.name,
          }))}
          labels={masterDataUi}
        />
      ) : null}

      <section data-onboarding="alert-rules" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{ui.dashboard.alertRules}</h2>
          <HelpPopover title={ui.dashboard.alertRules} body={masterDataUi.alertRulesHelp} buttonLabel={masterDataUi.helpButton} />
        </div>
        <div className="mt-3 space-y-3">
          {rules.map((rule) => (
            <article key={rule.id} className="rounded-md border border-slate-200 p-3">
              <p className="text-sm font-semibold text-slate-900">{rule.name}</p>
              <p className="text-xs text-slate-600">
                {rule.repetitionRule?.triggerType} - {ui.dashboard.threshold} {rule.repetitionRule?.thresholdCount} /{" "}
                {rule.repetitionRule?.windowDays} {ui.dashboard.days}
              </p>
            </article>
          ))}
          {rules.length === 0 ? <p className="text-sm text-slate-600">{masterDataUi.noAlertRules}</p> : null}
        </div>
      </section>

      {canManageUsers ? (
        <UserManager
          key={`users:${plantRow.code}`}
          users={users}
          allowedCreateRoles={allowedCreateRoles}
          manageableRoles={manageableUserRoles}
          labels={masterDataUi}
        />
      ) : (
        <section className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-700 shadow-sm">
          {ui.dashboard.userManagementUnavailable}
        </section>
      )}
    </>
  );
}
