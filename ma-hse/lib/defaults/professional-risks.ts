export type DefaultProfessionalRisk = {
  code: string;
  category: string;
  name: string;
};

/** Default professional risks: legacy Portuguese name (source of the codes) -> canonical English name. */
export const PROFESSIONAL_RISK_NAME_EN: Readonly<Record<string, string>> = {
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

// The Portuguese lists below are the legacy source the stable codes derive from (do not reorder or rename).
const PROFESSIONAL_RISK_GROUPS: Array<{
  prefix: string;
  category: string;
  items: string[];
}> = [
  {
    prefix: "MEC",
    category: "Mechanical",
    items: [
      "Esmagamento",
      "Corte por máquina",
      "Aprisionamento entre equipamentos",
      "Aprisionamento de mãos/dedos",
      "Arrastamento por partes móveis",
      "Projeção de partículas",
      "Rotura de ferramenta",
      "Falta de proteção de máquina",
      "Batida contra objetos fixos",
      "Batida contra objetos móveis",
      "Desabamento de carga",
      "Queda de objetos",
      "Queda de materiais",
      "Colapso de estruturas",
      "Contacto com superfícies quentes",
    ],
  },
  {
    prefix: "ELE",
    category: "Electrical",
    items: [
      "Choque elétrico",
      "Fuga de ar comprimido",
    ],
  },
  {
    prefix: "CHE",
    category: "Chemical",
    items: [
      "Derrame químico",
      "Inalação de vapores",
      "Contacto com substâncias químicas",
      "Exposição a gases",
      "Exposição a fumos",
      "Exposição a poeiras",
      "Atmosfera perigosa",
      "Queimadura química",
    ],
  },
  {
    prefix: "ERG",
    category: "Ergonomic",
    items: [
      "Postura inadequada",
      "Movimentação manual de cargas",
      "Sobrecarga física",
      "Fadiga física",
      "Exposição a vibrações",
      "Risco ergonómico",
    ],
  },
  {
    prefix: "ENV",
    category: "Environmental",
    items: [
      "Pavimento escorregadio",
      "Pavimento irregular",
      "Falha de iluminação",
      "Ventilação insuficiente",
      "Temperaturas extremas",
      "Stress térmico",
      "Exposição a ruído elevado",
      "Visibilidade reduzida",
      "Queda ao mesmo nível",
    ],
  },
  {
    prefix: "WAC",
    category: "Work Activity",
    items: [
      "Trabalhos em altura",
      "Trabalhos a quente",
      "Trabalhos em espaço confinado",
      "Soldadura / radiação UV",
      "Utilização incorreta de EPI",
      "Utilização de ferramenta defeituosa",
      "Trânsito industrial",
      "Choque com veículos industriais",
      "Atropelamento por empilhador",
    ],
  },
  {
    prefix: "FEX",
    category: "Fire & Explosion",
    items: [
      "Incêndio",
      "Explosão",
      "Queimadura termica",
    ],
  },
  {
    prefix: "BIO",
    category: "Biological & Psychosocial",
    items: [
      "Risco biológico",
      "Risco psicossocial",
    ],
  },
];

const PROFESSIONAL_RISKS_WITH_LEGACY_PT = PROFESSIONAL_RISK_GROUPS.flatMap((group) =>
  [...group.items]
    .sort((left, right) => left.localeCompare(right))
    .map((ptName, index) => ({
      code: `PR-${group.prefix}-${String(index + 1).padStart(3, "0")}`,
      category: group.category,
      ptName,
    })),
);

export const DEFAULT_PROFESSIONAL_RISKS: DefaultProfessionalRisk[] = PROFESSIONAL_RISKS_WITH_LEGACY_PT.map((risk) => {
  const name = PROFESSIONAL_RISK_NAME_EN[risk.ptName];
  if (!name) throw new Error(`Missing English name for default professional risk "${risk.ptName}"`);
  return { code: risk.code, category: risk.category, name };
});

/** Legacy Portuguese default name per risk code (used to migrate untouched rows). */
export const DEFAULT_PROFESSIONAL_RISK_LEGACY_PT_NAMES: Readonly<Record<string, string>> = Object.fromEntries(
  PROFESSIONAL_RISKS_WITH_LEGACY_PT.map((risk) => [risk.code, risk.ptName]),
);

export const DEFAULT_PROFESSIONAL_RISK_CATEGORIES = PROFESSIONAL_RISK_GROUPS.map((group) => group.category);
