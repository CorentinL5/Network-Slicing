/** User-declared information for a client dossier. Never include credentials. */
export interface DossierDetails {
  client?: string;
  reference?: string;
  technician?: string;
  scope?: string;
}

export const dossierFields = {
  client: 120,
  reference: 80,
  technician: 120,
  scope: 1000,
} as const;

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
    if (clean) result[key] = clean;
  }
  return Object.keys(result).length ? result : undefined;
}
