import React from '../ma-hse/node_modules/react/index.js';
import { renderToStaticMarkup } from '../ma-hse/node_modules/react-dom/server.js';
import { writeFileSync } from 'node:fs';
import { SafetyDashboardOverview } from '../ma-hse/components/feature/safety-dashboard-overview';
import { SafetyCommunicationPyramid } from '../ma-hse/components/feature/safety-communication-pyramid';
import { SafetyDaysSpotlight } from '../ma-hse/components/feature/safety-days-dashboard';
import { PlantSafetyRankings } from '../ma-hse/components/feature/plant-safety-rankings';
import { SafetyDashboardKpiGroups } from '../ma-hse/components/feature/safety-dashboard-kpi-groups';
import { getUiDictionary } from '../ma-hse/lib/ui-language';
Object.assign(globalThis, { React });
const labels = getUiDictionary('pt').dashboard;
const metrics = { validatedEvents: 113, injuries: 0, daysLost: 0, firstAids: 3, frequencyRate: 0, gravityRate: 0, firstAidRate: 1, nearMisses: 2, unsafeActs: 80, unsafeConditions: 35, rootCauses: 4, openActions: 32, overdueActions: 7, closedOnTimePercent: 90, unsafeActsClosedPercent: 80, unsafeConditionsClosedPercent: 90, pendingValidation: 7, openCommunications: 15, myOpenActions: 3, hoursWorked: 25000, backlog: { total:32, trend:[{label:'Jan',value:12},{label:'Fev',value:32}],ageing:{recent:20,aging:10,longRunning:2} } };
const counts = {fatal:0,seriousInjury:0,minorInjury:0,firstAid:3,nearMiss:2,unsafeCondition:35,unsafeAct:80};
const rankings = [labels.rootCauseTopFive,labels.unsafeActTypeTopFive,labels.unsafeConditionTypeTopFive,labels.nearMissTypeTopFive].map((title,i)=>({id:String(i),title,variant:'percent' as const,higher:['Falta de concentração','Incumprimento das regras de segurança','Não utilização de EPI'].map((plantName,j)=>({plantCode:String(j),plantName,value:j?25:50,count:j?1:2,total:4,percentage:j?25:50})),lower:[]}));
const props = {locale:'pt',labels,periodLabel:'2026-01-01 — 2026-09-17',metrics,detailed:true,showPendingValidationKpi:true,canViewOpenCommunications:true};
const content=renderToStaticMarkup(<main style={{padding:24,maxWidth:'100%'}} className="space-y-5">
 <header><p className="app-section-eyebrow">Valença — MAAP</p><h1 className="text-2xl font-bold">Segurança</h1></header>
 <SafetyDashboardOverview {...props}/>
 <SafetyDaysSpotlight plantName="MAAP" labels={labels} compact locale="pt" summary={{currentDays:442,recordDays:823,lastAccidentDate:'2025-07-02',source:'last-accident',recordSource:'historical',historicalRecordStartDate:null}}/>
 <h2 className="text-lg font-bold">Comunicações de segurança · Produção</h2>
 <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]"><SafetyCommunicationPyramid title={labels.safetyCommunicationPyramid} counts={counts} previousCounts={counts} locale="pt" scopeLabel="Valença / Produção" periodLabel={props.periodLabel}/><PlantSafetyRankings rankings={rankings} scopeLabel="Valença / Produção" locale="pt" labels={labels}/></div>
 <details id="all-details"><summary>Indicadores detalhados · Toda a fábrica</summary><SafetyDashboardKpiGroups {...props}/></details>
</main>);
writeFileSync('C:/HSE/outputs/implemented-dashboard.html',`<!doctype html><html lang="pt"><head><meta charset="utf-8"><link rel="stylesheet" href="implemented-dashboard.css"><style>body{font-family:Arial,sans-serif;margin:0;background:var(--surface-muted)}@media(min-width:1024px){body{padding-left:264px}}@media(max-width:400px){main{padding:12px!important}}</style></head><body>${content}</body></html>`);
