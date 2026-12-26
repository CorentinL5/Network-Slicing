/** User-declared information for a client dossier. Never include credentials. */
export interface DossierDetails {
  client?: string;
  reference?: string;
  technician?: string;
  scope?: string;
  dueDate?: string;
  stage?: string;
}

export const dossierFields = {
  client: 120,
  reference: 80,
  technician: 120,
  scope: 1000,
  dueDate: 10,
  stage: 20,
} as const;

export const dossierStages = ["planned", "design", "review", "intervention", "completed"] as const;
export function validDossierDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Keep only bounded, printable fields when loading or saving project data. */
export function readDossierDetails(value: unknown): DossierDetails | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const source = value as Record<string, unknown>;
  const result: DossierDetails = {};
  for (const key of Object.keys(dossierFields) as (keyof DossierDetails)[]) {
    const field = source[key];
    if (typeof field !== "string") continue;
    const clean = [...field].filter(character => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127 || key === "scope" && ["\n", "\r", "\t"].includes(character);
    }).join("").trim().slice(0, dossierFields[key]);
    if (key === "dueDate" && !validDossierDate(clean)) continue;
    if (key === "stage" && !dossierStages.some(stage => stage === clean)) continue;
    if (clean) result[key] = clean;
  }
  return Object.keys(result).length ? result : undefined;
}
