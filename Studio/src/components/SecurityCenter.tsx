import { FortiGateReview } from "./FortiGateReview";
import { useState, useRef, useEffect } from "react";
import { ShieldCheck, Search, FileText, AlertTriangle } from "lucide-react";
import {
  auditTopology,
  inspectConfiguration,
  siteFor,
  sitesOf,
  type AuditFinding,
} from "../network/audit";
import {
  checkCpe,
  cveCoverageCsv,
  exactCpe,
  productSearchTerm,
  searchCpe,
  type CpeProduct,
  type CvePage,
} from "../network/vulnerabilities";
import type { Topology } from "../network/projects";
import type { Device } from "../network/model";
import { verificationCommands } from "../network/verification";
import {
  MAX_CONFIGURATION_LENGTH,
  reviewCiscoConfiguration,
} from "../network/ciscoReview";
import { createCiscoChangePlan, formatCiscoChangePlan } from "../network/ciscoChangePlan";
import { AgentReportPanel } from "./AgentReportPanel";
import { BackupPanel } from "./BackupPanel";
import { SecurityPaths } from "./SecurityPaths";
import { CveHistoryPanel } from "./CveHistoryPanel";
import { appendCveObservation, loadCveHistory, observeCve, saveCveHistory } from "../network/cveHistory";
function FindingList({ findings }: { findings: AuditFinding[] }) {
  return findings.length ? (
    <div className="findings-list">
      {findings.map((item, i) => (
        <article className={`finding ${item.severity}`} key={i}>
          <AlertTriangle size={17} />
          <div>
            <strong>
              {item.title}
              {item.device ? ` · ${item.device}` : ""}
            </strong>
            <p>{item.explanation}</p>
            <small>
              {
                {
                  critical: "À corriger",
                  warning: "À vérifier",
                  info: "Information",
                }[item.severity]
              }
            </small>
          </div>
        </article>
      ))}
    </div>
  ) : (
    <p className="guide-note">
      Aucune anomalie identifiée par les contrôles exécutés. Vérifiez aussi
      l’équipement réel et sa version.
    </p>
  );
}
export function SecurityCenter({
  topology,
  onUpdate,
  change,
  download,
  initialTab = "audit",
}: {
  topology: Topology;
  onUpdate: (id: string, patch: Partial<Device>) => void;
  change: (topology: Topology) => void;
  download: (name: string, content: string) => void;
  initialTab?: "audit" | "verify";
}) {
  const [tab, setTab] = useState<
      "audit" | "cve" | "verify" | "agent" | "backup"
    >(initialTab),
    [site, setSite] = useState("all"),
    [deviceId, setDeviceId] = useState(topology.nodes[0]?.id ?? ""),
    [query, setQuery] = useState(
      topology.nodes[0] ? productSearchTerm(topology.nodes[0].data) : "",
    ),
    [products, setProducts] = useState<CpeProduct[]>([]),
    [cpe, setCpe] = useState(topology.nodes[0]?.data.cpe ?? ""),
    [page, setPage] = useState<CvePage | null>(null),
    [cveResults, setCveResults] = useState<Record<string, CvePage>>({}),
    [cveHistory, setCveHistory] = useState(loadCveHistory),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [raw, setRaw] = useState(""),
    [imported, setImported] = useState<AuditFinding[] | null>(null),
    [review, setReview] = useState<ReturnType<
      typeof reviewCiscoConfiguration
    > | null>(null),
    [changePlan, setChangePlan] = useState<ReturnType<typeof createCiscoChangePlan> | null>(null);
  const controller = useRef<AbortController | null>(null);
  const importSequence = useRef(0);
  useEffect(
    () => () => {
      controller.current?.abort();
      importSequence.current++;
    },
    [],
  );
  const node = topology.nodes.find((n) => n.id === deviceId),
    findings = auditTopology(topology).filter(
      (f) =>
        site === "all" ||
        !f.device ||
        topology.nodes.some(
          (n) =>
            n.data.hostname === f.device &&
            siteFor(topology, n.data).id === site,
        ),
    );
  function select(id: string) {
    importSequence.current++;
    controller.current?.abort();
    setBusy(false);
    setDeviceId(id);
    const data = topology.nodes.find((n) => n.id === id)?.data;
    setQuery(data ? productSearchTerm(data) : "");
    setCpe(data?.cpe ?? "");
    setProducts([]);
    setPage(null);
    setError("");
    setReview(null);
    setChangePlan(null);
    setRaw("");
    setImported(null);
  }
  async function run<T>(
    task: (signal: AbortSignal) => Promise<T>,
    apply: (result: T) => void,
  ) {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError("");
    try {
      const result = await task(
        AbortSignal.any([abort.signal, AbortSignal.timeout(25000)]),
      );
      if (!abort.signal.aborted) apply(result);
    } catch (e) {
      if (!abort.signal.aborted)
        setError((e as Error).message || "Recherche interrompue.");
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  }
  function search() {
    setProducts([]);
    setPage(null);
    void run(
      (signal) => searchCpe(query, signal),
      (result) => {
        setProducts(result);
        if (!result.length)
          setError(
            "Aucun produit exact trouvé. Précisez le modèle, le système et la version.",
          );
      },
    );
  }
  function check(index = 0) {
    if (!exactCpe(cpe)) {
      setError("Sélectionnez un produit et une version précis.");
      return;
    }
    if (node && index === 0) onUpdate(node.id, { cpe });
    if (index === 0) setPage(null);
    void run(
      (signal) => checkCpe(cpe, index, signal),
      (result) => {
        const merged = index && page ? { ...result, checkedAt: page.checkedAt, findings: [...page.findings, ...result.findings] } : result;
        setPage(merged);
        setCveResults(current => ({ ...current, [cpe]: merged }));
        try { const next = appendCveObservation(loadCveHistory(), observeCve(cpe, merged)); saveCveHistory(next); setCveHistory(next); }
        catch { setError("Résultats affichés. L’historique local n’a pas pu être enregistré."); }
      },
    );
  }
  function report() {
    download(
      "audit-reseau.md",
      "# Rapport d’audit réseau\n\n" +
        new Date().toISOString() +
        "\n\n" +
        findings
          .map(
            (f) =>
              `- ${f.severity.toUpperCase()} — ${f.title}${f.device ? ` (${f.device})` : ""} : ${f.explanation}`,
          )
          .join("\n"),
    );
  }
  return (
    <div className="security-center">
      <div className="tab-bar">
        <button
          className={tab === "audit" ? "active" : ""}
          onClick={() => setTab("audit")}
        >
          <ShieldCheck size={17} />
          Audit
        </button>
        <button
          className={tab === "cve" ? "active" : ""}
          onClick={() => setTab("cve")}
        >
          <Search size={17} />
          Vulnérabilités CVE
        </button>
        <button
          className={tab === "verify" ? "active" : ""}
          onClick={() => setTab("verify")}
        >
          <FileText size={17} />
          Vérifier / modifier
        </button>
        <button
          className={tab === "agent" ? "active" : ""}
          onClick={() => setTab("agent")}
        >
          <FileText size={17} />
          Collecte locale
        </button>
        <button
          className={tab === "backup" ? "active" : ""}
          onClick={() => setTab("backup")}
        >
          <FileText size={17} />
          Sauvegardes
        </button>
      </div>
      {tab === "agent" && (
        <AgentReportPanel topology={topology} change={change} />
      )}
      {tab === "backup" && <BackupPanel />}
      {tab === "audit" && (
        <>
          <div className="guide-note">
            <strong>Analyse de la conception</strong>
            <p>
              Le studio vérifie les adresses, la segmentation, les règles de
              pare-feu, les liaisons et les services. Chaque résultat explique
              quoi corriger.
            </p>
          </div>
          <div className="audit-summary">
            <div>
              <strong>
                {findings.filter((f) => f.severity === "critical").length}
              </strong>{" "}
              À corriger
            </div>
            <div>
              <strong>
                {findings.filter((f) => f.severity === "warning").length}
              </strong>{" "}
              À vérifier
            </div>
            <div>
              <strong>
                {findings.filter((f) => f.severity === "info").length}
              </strong>{" "}
              Informations
            </div>
          </div>
          <label>
            Site
            <select value={site} onChange={(e) => setSite(e.target.value)}>
              <option value="all">Tous les sites</option>
              {sitesOf(topology).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <FindingList findings={findings} />
          <SecurityPaths topology={topology}/>
          <button className="secondary" onClick={report}>
            Exporter le rapport
          </button>
        </>
      )}
      {tab === "cve" && (
        <>
          <button className="secondary" onClick={() => download("COUVERTURE-CVE.csv", cveCoverageCsv(topology, cveResults))}>Exporter la couverture CVE / Export CVE coverage</button>
          <CveHistoryPanel history={cveHistory} cpe={cpe} download={download}/>
          <div className="guide-note">
            <strong>Recherche de vulnérabilités connues</strong>
            <p>
              Une CVE identifie une vulnérabilité publiée. Indiquez la version
              du logiciel installée, choisissez la référence exacte du produit
              dans le dictionnaire NVD, puis recherchez les CVE. Les seules
              données envoyées sont les termes du produit et son identifiant
              CPE.
            </p>
          </div>
          <label>
            Équipement
            <select value={deviceId} onChange={(e) => select(e.target.value)}>
              {topology.nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.data.hostname} · {n.data.model ?? n.data.vendor}
                </option>
              ))}
            </select>
          </label>
          {node && (
            <label>
              Version / firmware
              <input
                value={node.data.firmware ?? ""}
                disabled={busy}
                placeholder="Version exacte, ex. 7.4.7"
                onChange={(e) => {
                  onUpdate(node.id, {
                    firmware: e.target.value,
                    cpe: undefined,
                  });
                  setCpe("");
                  setQuery(
                    productSearchTerm({
                      ...node.data,
                      firmware: e.target.value,
                    }),
                  );
                  setPage(null);
                }}
              />
            </label>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              search();
            }}
          >
            <label>
              Nom du logiciel et version
              <input
                value={query}
                disabled={busy}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Fortinet FortiOS 7.4.7"
              />
            </label>
            <button
              className="secondary"
              disabled={busy || !query.trim()}
              type="submit"
            >
              Rechercher dans NVD
            </button>
          </form>
          {products.length > 0 && (
            <label>
              Produit exact (CPE)
              <select
                value={cpe}
                disabled={busy}
                onChange={(e) => {
                  setCpe(e.target.value);
                  setPage(null);
                  if (node) onUpdate(node.id, { cpe: e.target.value });
                }}
              >
                <option value="">Sélectionner le logiciel et sa version</option>
                {products.map((product) => (
                  <option value={product.name} key={product.name}>
                    {product.title} · {product.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Identifiant CPE (avancé)
            <input
              value={cpe}
              disabled={busy}
              onChange={(e) => {
                setCpe(e.target.value);
                setPage(null);
              }}
              placeholder="cpe:2.3:o:..."
            />
          </label>
          <button
            className="primary"
            disabled={busy || !cpe}
            onClick={() => check()}
          >
            {busy ? "Recherche en cours…" : "Vérifier les CVE"}
          </button>
          {busy && (
            <button
              className="secondary"
              onClick={() => {
                controller.current?.abort();
                setBusy(false);
                setError("Recherche annulée.");
              }}
            >
              Annuler la recherche
            </button>
          )}
          {page && (
            <>
              <p className="muted">
                {page.total} correspondance(s) potentielle(s) NVD. Consultation
                : {new Date(page.checkedAt).toLocaleString("fr-FR")}. Un
                résultat nul ne garantit pas l’absence de vulnérabilité.
                Confirmez les versions affectées et les conditions d’application
                dans l’avis du constructeur.
              </p>
              <div className="audit-summary">
                <div>
                  <strong>
                    {page.findings.filter((f) => f.exploited).length}
                  </strong>{" "}
                  KEV connues (résultats chargés)
                </div>
                <div>
                  <strong>
                    {
                      page.findings.filter(
                        (f) => f.score !== null && f.score >= 9,
                      ).length
                    }
                  </strong>{" "}
                  Scores critiques
                </div>
                <div>
                  <strong>{page.findings.length}</strong> Résultats chargés
                </div>
              </div>
              <div className="findings-list">
                {[...page.findings]
                  .sort(
                    (a, b) =>
                      Number(b.exploited) - Number(a.exploited) ||
                      (b.score ?? -1) - (a.score ?? -1),
                  )
                  .map((f) => (
                    <article
                      className={`finding ${f.exploited || (f.score !== null && f.score >= 9) ? "critical" : "warning"}`}
                      key={f.id}
                    >
                      <div>
                        <strong>
                          <a
                            href={`https://nvd.nist.gov/vuln/detail/${f.id}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {f.id}
                          </a>{" "}
                          · {f.score ?? "—"}{" "}
                          {(
                            {
                              CRITICAL: "Critique",
                              HIGH: "Élevée",
                              MEDIUM: "Moyenne",
                              LOW: "Faible",
                              NONE: "Nulle",
                            } as Record<string, string>
                          )[f.severity] ?? f.severity}
                          {f.exploited
                            ? " · Exploitation connue (CISA KEV)"
                            : ""}
                        </strong>
                        <p>
                          <strong>Description officielle NVD.</strong>{" "}
                          {f.description}
                        </p>
                        <p className="muted">
                          {f.exploited
                            ? "Priorité élevée : exploitation déjà signalée. "
                            : f.score !== null && f.score >= 9
                              ? "Risque technique critique. "
                              : "À examiner selon l’exposition de votre équipement. "}
                          Vérifiez les versions corrigées dans l’avis du
                          constructeur.
                        </p>
                        {f.due && <small>Échéance CISA : {f.due}</small>}
                        {f.references.length > 0 && (
                          <p>
                            <a
                              href={f.references[0]}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Consulter l’avis ou la référence
                            </a>
                          </p>
                        )}
                      </div>
                    </article>
                  ))}
              </div>
              {page.nextIndex !== null && (
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => check(page.nextIndex!)}
                >
                  Afficher plus
                </button>
              )}
              <button
                className="secondary"
                onClick={() =>
                  download(
                    "rapport-cve.json",
                    JSON.stringify(
                      {
                        cpe,
                        device: node?.data.hostname,
                        version: node?.data.firmware,
                        check: page,
                      },
                      null,
                      2,
                    ),
                  )
                }
              >
                Exporter le rapport CVE
              </button>
            </>
          )}
          <p className="muted">
            <a
              href="https://nvd.nist.gov/developers/vulnerabilities"
              target="_blank"
              rel="noreferrer"
            >
              NVD
            </a>{" "}
            ·{" "}
            <a
              href="https://www.cisa.gov/known-exploited-vulnerabilities-catalog"
              target="_blank"
              rel="noreferrer"
            >
              Catalogue CISA KEV
            </a>
            . Les données KEV affichées sont celles indiquées par NVD. Confirmez
            le correctif dans l’avis officiel du constructeur.
          </p>
        </>
      )}
      {tab === "verify" && (
        <>
          <div className="guide-note">
            <strong>Contrôler après installation</strong>
            <p>
              Exécutez ces commandes en lecture seule sur votre équipement
              autorisé. Vous pouvez coller une configuration ou un résultat de
              commande pour détecter les réglages manifestement risqués. Le
              texte reste dans cette fenêtre et n'est pas ajouté au projet.
            </p>
          </div>
          <label>
            Équipement
            <select value={deviceId} onChange={(e) => select(e.target.value)}>
              {topology.nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.data.hostname}
                </option>
              ))}
            </select>
          </label>
          {node && (
            <>
              <pre className="verification-output">
                {verificationCommands(node.data).join("\n")}
              </pre>
              <button
                className="secondary"
                onClick={() =>
                  download(
                    `${node.data.hostname}-verification.txt`,
                    verificationCommands(node.data).join("\n"),
                  )
                }
              >
                Télécharger les vérifications
              </button>
            </>
          )}
          <label>
            Configuration ou sortie de commande
            <textarea
              className="audit-input"
              value={raw}
              onChange={(e) => {
                importSequence.current++;
                if (e.target.value.length > MAX_CONFIGURATION_LENGTH) {
                  setRaw("");
                  setError(
                    "Configuration trop volumineuse (512 000 caractères maximum).",
                  );
                  setReview(null);
                  setChangePlan(null);
                  setImported(null);
                  return;
                }
                setRaw(e.target.value);
                setReview(null);
                setChangePlan(null);
                setImported(null);
                setError("");
              }}
              placeholder="Collez les informations que vous souhaitez vérifier"
            />
          </label>
          <label>
            Importer une configuration texte
            <input
              type="file"
              accept=".txt,.cfg,.conf,.log,text/plain"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                const sequence = ++importSequence.current;
                setRaw("");
                setReview(null);
                setChangePlan(null);
                setImported(null);
                try {
                  if (file.size > MAX_CONFIGURATION_LENGTH)
                    throw new Error(
                      "Fichier trop volumineux (512 Ko maximum).",
                    );
                  const source = await file.text();
                  if (sequence !== importSequence.current) return;
                  if (source.includes("\0"))
                    throw new Error("Sélectionnez un fichier texte.");
                  setRaw(source);
                  setError("");
                } catch (e) {
                  if (sequence === importSequence.current)
                    setError((e as Error).message);
                }
              }}
            />
          </label>
          <p className="muted">
            Pour Cisco IOS/IOS XE, collez la sortie complète de show
            running-config afin de comparer les VLAN, interfaces et adresses
            explicites au projet. Les données restent dans cette fenêtre. Les
            commandes non reconnues et les valeurs implicites ne sont pas
            interprétées.
          </p>
          <div className="modal-actions">
            <button
              className="secondary"
              onClick={() => {
                importSequence.current++;
                setRaw("");
                setImported(null);
                setReview(null);
                setChangePlan(null);
                setError("");
              }}
            >
              Effacer
            </button>
            <button
              className="primary"
              disabled={!raw.trim()}
              onClick={() => setImported(inspectConfiguration(raw))}
            >
              Analyser localement
            </button>
            {node?.data.vendor === "cisco" && node.data.kind !== "pc" && (
              <button
                className="primary"
                disabled={!raw.trim()}
                onClick={() => {
                  try {
                    const plan = createCiscoChangePlan(node.data, raw);
                    setReview(plan.review);
                    setChangePlan(plan);
                    setError("");
                  } catch (e) {
                    setError((e as Error).message);
                    setReview(null);
                    setChangePlan(null);
                  }
                }}
              >
                Comparer au projet
              </button>
            )}
          </div>
          {node?.data.vendor === "fortinet" && node.data.kind === "firewall" && <FortiGateReview key={node.id} device={node.data}/>}
          {imported && <FindingList findings={imported} />}
          {review && (
            <section>
              <h3>État observé et état souhaité</h3>
              <p className="muted">
                {
                  review.differences.filter(
                    (item) => item.status === "different",
                  ).length
                }{" "}
                écarts explicites ·{" "}
                {
                  review.differences.filter((item) => item.status === "unknown")
                    .length
                }{" "}
                valeurs indéterminées · {review.unsupportedLines} lignes hors
                périmètre. Ce rapport partiel ne valide pas toute la
                configuration.
              </p>
              <div className="table-wrap">
                <table className="configuration-review">
                  <thead>
                    <tr>
                      <th>Équipement / ressource</th>
                      <th>Paramètre</th>
                      <th>Observé</th>
                      <th>Souhaité</th>
                      <th>Résultat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {review.differences.map((item) => (
                      <tr key={`${item.resource}:${item.setting}`}>
                        <td>
                          {item.resource === "global"
                            ? "Équipement"
                            : item.resource}
                        </td>
                        <td>{item.setting}</td>
                        <td>{item.observed ?? "Indéterminé"}</td>
                        <td>{item.desired}</td>
                        <td>
                          <span className={`review-status ${item.status}`}>
                            {
                              {
                                match: "Identique",
                                different: "Écart",
                                unknown: "À vérifier",
                              }[item.status]
                            }
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                className="secondary"
                onClick={() =>
                  download(
                    "comparaison-cisco.json",
                    JSON.stringify(review, null, 2),
                  )
                }
              >
                Exporter la comparaison JSON
              </button>
              {node && changePlan && (
                <section>
                  <h3>Plan de modification proposé</h3>
                  <p className="muted">
                    {changePlan.steps.length} changements avec retour proposé ·{" "}
                    {changePlan.manual.length} écarts à examiner manuellement.
                    Vérifiez les accès de gestion avant toute intervention.
                  </p>
                  {changePlan.steps.map((step, index) => (
                    <details key={`${step.resource}:${step.setting}`}>
                      <summary>{index + 1}. {step.resource} · {step.setting}</summary>
                      <p>{step.caution}</p>
                      <p>En mode de configuration, après validation en laboratoire</p>
                      <pre>{step.apply.join("\n")}</pre>
                      <p>Retour à la valeur observée, après vérification de l’état courant</p>
                      <pre>{step.rollback.join("\n")}</pre>
                    </details>
                  ))}
                  <p className="muted">
                    Les paramètres inconnus ou hors périmètre restent à vérifier.
                    Le plan couvre le nom de l’équipement, le nom des VLAN existants
                    l’état administratif explicite des interfaces et les VLAN access/trunk dont l’état initial est connu.
                  </p>
                  <button
                    className="secondary"
                    onClick={() => download(
                      "plan-modification.md",
                      formatCiscoChangePlan(node.data, changePlan),
                    )}
                  >
                    Exporter le plan de modification
                  </button>
                </section>
              )}
            </section>
          )}
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
