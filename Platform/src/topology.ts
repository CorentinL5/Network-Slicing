// The Studio validator has no runtime package dependencies. Load its TypeScript
// source from the monorepo so the browser and API share topology rules.
const validatorUrl = new URL(
  "../../Studio/src/network/projects.ts",
  import.meta.url,
);
const validator = (await import(validatorUrl.href)) as {
  readTopology(value: unknown): unknown;
};

export function validateTopology(value: unknown): Record<string, unknown> {
  const topology = validator.readTopology(value);
  if (!topology || typeof topology !== "object" || Array.isArray(topology)) {
    throw new Error("Invalid topology");
  }
  return topology as Record<string, unknown>;
}
