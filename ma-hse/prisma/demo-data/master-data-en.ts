// English overrides for the demo plants' master data that the shared production seed
// (prisma/seed-helpers.ts) creates in Portuguese. Matched by the stable PT name / code, so
// the production seed output is untouched. Fire equipment catalogs are intentionally excluded.
import { prisma } from "../seed-helpers";

/** Professional risk themes: Portuguese default name -> English name. */
export const RISK_THEME_EN: Readonly<Record<string, string>> = {
  "Esmagamento": "Crushing",
  "Corte por máquina": "Machine cutting",
  "Aprisionamento entre equipamentos": "Entrapment between equipment",
  "Aprisionamento de mãos/dedos": "Hand/finger entrapment",
  "Arrastamento por partes móveis": "Entanglement in moving parts",
  "Projeção de partículas": "Particle projection",
  "Rotura de ferramenta": "Tool breakage",
  "Falta de proteção de máquina": "Missing machine guarding",
  "Batida contra objetos fixos": "Striking against fixed objects",
  "Batida contra objetos móveis": "Striking against moving objects",
  "Desabamento de carga": "Load collapse",
  "Queda de objetos": "Falling objects",
  "Queda de materiais": "Falling materials",
  "Colapso de estruturas": "Structural collapse",
  "Contacto com superfícies quentes": "Contact with hot surfaces",
  "Choque elétrico": "Electric shock",
  "Fuga de ar comprimido": "Compressed air leak",
  "Derrame químico": "Chemical spill",
  "Inalação de vapores": "Vapour inhalation",
  "Contacto com substâncias químicas": "Contact with chemical substances",
  "Exposição a gases": "Gas exposure",
  "Exposição a fumos": "Fume exposure",
  "Exposição a poeiras": "Dust exposure",
  "Atmosfera perigosa": "Hazardous atmosphere",
  "Queimadura química": "Chemical burn",
  "Postura inadequada": "Poor posture",
  "Movimentação manual de cargas": "Manual handling of loads",
  "Sobrecarga física": "Physical overload",
  "Fadiga física": "Physical fatigue",
  "Exposição a vibrações": "Vibration exposure",
  "Risco ergonómico": "Ergonomic risk",
  "Pavimento escorregadio": "Slippery floor",
  "Pavimento irregular": "Uneven floor",
  "Falha de iluminação": "Lighting failure",
  "Ventilação insuficiente": "Insufficient ventilation",
  "Temperaturas extremas": "Extreme temperatures",
  "Stress térmico": "Heat stress",
  "Exposição a ruído elevado": "High noise exposure",
  "Visibilidade reduzida": "Reduced visibility",
  "Queda ao mesmo nível": "Same-level fall",
  "Trabalhos em altura": "Work at height",
  "Trabalhos a quente": "Hot work",
  "Trabalhos em espaço confinado": "Confined space work",
  "Soldadura / radiação UV": "Welding / UV radiation",
  "Utilização incorreta de EPI": "Incorrect use of PPE",
  "Utilização de ferramenta defeituosa": "Use of defective tools",
  "Trânsito industrial": "Industrial traffic",
  "Choque com veículos industriais": "Collision with industrial vehicles",
  "Atropelamento por empilhador": "Run over by forklift",
  "Incêndio": "Fire",
  "Explosão": "Explosion",
  "Queimadura termica": "Thermal burn",
  "Risco biológico": "Biological risk",
  "Risco psicossocial": "Psychosocial risk",
};

/** Competence types by code (the shared seed names them in Portuguese). */
export const COMPETENCE_TYPE_EN: Readonly<Record<string, string>> = {
  FORKLIFT: "Forklift",
  MEWP: "Mobile elevating work platform",
  OVERHEAD_CRANE: "Overhead crane",
  WORK_AT_HEIGHT: "Work at height",
};

/** Run after upsertMasterData / upsertCompetenceTypes, for demo plants only. */
export async function applyDemoEnglishMasterData(plantId: string) {
  for (const [pt, en] of Object.entries(RISK_THEME_EN)) {
    await prisma.riskTheme.updateMany({ where: { plantId, name: pt }, data: { name: en, sourceLanguage: "en" } });
  }
  for (const [code, name] of Object.entries(COMPETENCE_TYPE_EN)) {
    await prisma.competenceType.updateMany({ where: { plantId, code }, data: { name, sourceLanguage: "en" } });
  }
}
