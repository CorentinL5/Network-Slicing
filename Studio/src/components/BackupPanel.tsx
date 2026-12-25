import { useState } from "react";

type BackupTarget = {
  name: string;
  vendor: string;
  status: string;
  complete: boolean;
  encryptedFile?: string;
};
type BackupManifest = {
  collectedAt: string;
  complete: boolean;
  targets: BackupTarget[];
};
function readBackupManifest(source: string): BackupManifest {
  if (source.length > 256_000)
    throw new Error("Rapport de sauvegarde trop volumineux.");
  const value = JSON.parse(source);
  if (
    value?.version !== 5 ||
    value.kind !== "backup" ||
    typeof value.collectedAt !== "string" ||
    !Number.isFinite(Date.parse(value.collectedAt)) ||
    typeof value.complete !== "boolean" ||
    !Array.isArray(value.targets) ||
    value.targets.length > 32
  )
    throw new Error("Rapport de sauvegarde invalide.");
  const targets: BackupTarget[] = value.targets.map((target: unknown) => {
    if (!target || typeof target !== "object")
      throw new Error("Cible invalide.");
    const item = target as Record<string, unknown>;
    if (
      typeof item.name !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(item.name) ||
      typeof item.vendor !== "string" ||
      !["cisco-ios", "fortios"].includes(item.vendor) ||
      typeof item.status !== "string" ||
      item.status.length > 64 ||
      typeof item.complete !== "boolean" ||
      (item.encryptedFile !== undefined &&
        (typeof item.encryptedFile !== "string" ||
          !/^[A-Za-z0-9_.-]{1,200}\.age$/.test(item.encryptedFile)))
    )
      throw new Error("Cible de sauvegarde invalide.");
    return {
      name: item.name,
      vendor: item.vendor,
      status: item.status,
      complete: item.complete,
      encryptedFile: item.encryptedFile as string | undefined,
    };
  });
  return {
    collectedAt: value.collectedAt,
    complete: value.complete && targets.every((item) => item.complete),
    targets,
  };
}
export function BackupPanel() {
  const [manifests, setManifests] = useState<BackupManifest[]>([]),
    [error, setError] = useState("");
  return (
    <section>
      <div className="guide-note">
        <strong>Sauvegardes chiffrées locales</strong>
        <p>
          Le collecteur conserve les configurations dans des archives age.
          Importez uniquement leurs manifestes JSON. Les clés privées et les
          fichiers de configuration restent sur votre poste.
        </p>
      </div>
      <label>
        Manifestes de sauvegarde
        <input
          type="file"
          multiple
          accept=".json,application/json"
          onChange={async (event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            setError("");
            try {
              if (files.length > 60) throw new Error("60 manifestes maximum.");
              const reports: BackupManifest[] = [];
              for (const f of files) {
                if (f.size > 256_000)
                  throw new Error("Manifeste trop volumineux.");
                reports.push(readBackupManifest(await f.text()));
              }
              setManifests(
                reports.sort(
                  (a, b) =>
                    Date.parse(b.collectedAt) - Date.parse(a.collectedAt),
                ),
              );
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {manifests.map((manifest, index) => (
        <article key={index}>
          <h3>
            {new Date(manifest.collectedAt).toLocaleString("fr-FR")} ·{" "}
            {manifest.complete
              ? "Collecte complète déclarée"
              : "Collecte incomplète"}
          </h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Équipement</th>
                  <th>Résultat</th>
                  <th>Archive locale</th>
                </tr>
              </thead>
              <tbody>
                {manifest.targets.map((target, i) => (
                  <tr key={i}>
                    <td>{target.name}</td>
                    <td>
                      {target.complete ? "Chiffrée" : "À vérifier"} ·{" "}
                      {target.status}
                    </td>
                    <td>{target.encryptedFile ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      ))}
      <p className="muted">
        La qualification d'une archive exige son déchiffrement local, une
        vérification d'intégrité et un essai de restauration sur un équipement
        de laboratoire compatible.
      </p>
    </section>
  );
}
