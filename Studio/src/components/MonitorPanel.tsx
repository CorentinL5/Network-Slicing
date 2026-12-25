import { useEffect, useState } from "react";
import { cloudClient } from "../network/cloud";
import {
  formatRate,
  MAX_MONITOR_BYTES,
  monitoringStatus,
  readMonitorReport,
  type MonitorReport,
} from "../network/monitoring";

const labels = {
  up: "Accessible",
  down: "Inaccessible",
  partial: "Observations partielles",
  stale: "Données anciennes",
  unknown: "Inconnu",
};
export function MonitorDashboard({ reports }: { reports: MonitorReport[] }) {
  const [selected, setSelected] = useState("");
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  const sorted = [...reports].sort(
    (a, b) => Date.parse(a.collectedAt) - Date.parse(b.collectedAt),
  );
  const latest = sorted.at(-1);
  if (!latest) return <p className="muted">Aucune mesure disponible.</p>;
  const target =
    latest.targets.find((item) => item.name === selected) ?? latest.targets[0];
  const history = sorted
    .flatMap((report) => {
      const item = report.targets.find((t) => t.name === target?.name);
      if (!item) return [];
      const total = (direction: "inBps" | "outBps") =>
        item.ports.length && item.ports.every((p) => p[direction] !== undefined)
          ? item.ports.reduce((sum, p) => sum + p[direction]!, 0)
          : undefined;
      return [
        {
          time: report.collectedAt,
          inBps: total("inBps"),
          outBps: total("outBps"),
        },
      ];
    })
    .slice(-30);
  const max = Math.max(
    1,
    ...history.flatMap((item) => [item.inBps ?? 0, item.outBps ?? 0]),
  );
  return (
    <section className="monitor-dashboard">
      <p className="muted">
        Dernière mesure {new Date(latest.collectedAt).toLocaleString("fr-FR")} ·
        intervalle {latest.intervalSeconds} s.
      </p>
      <div className="audit-summary">
        <div>
          <strong>
            {
              latest.targets.filter(
                (t) => monitoringStatus(latest, t, now) === "up",
              ).length
            }
          </strong>{" "}
          Accessibles
        </div>
        <div>
          <strong>
            {
              latest.targets.filter(
                (t) => monitoringStatus(latest, t, now) === "down",
              ).length
            }
          </strong>{" "}
          Inaccessibles
        </div>
        <div>
          <strong>
            {
              latest.targets.filter(
                (t) =>
                  monitoringStatus(latest, t, now) === "stale" ||
                  t.status === "partial",
              ).length
            }
          </strong>{" "}
          À vérifier
        </div>
      </div>
      <label>
        Équipement
        <select
          value={target?.name ?? ""}
          onChange={(event) => setSelected(event.target.value)}
        >
          {latest.targets.map((item) => (
            <option key={item.name} value={item.name}>
              {item.name} · {labels[monitoringStatus(latest, item, now)]}
            </option>
          ))}
        </select>
      </label>
      {target && (
        <>
          <h3>{target.name}</h3>
          <p>
            {labels[monitoringStatus(latest, target, now)]} ·{" "}
            {target.consecutiveFailures} échec(s) consécutif(s){" "}
            {target.address ? `· ${target.address}` : ""}
          </p>
          {target.alert && (
            <p className="error" role="status">
              Alerte déclarée par l'agent après plusieurs échecs. Vérifiez le
              réseau de gestion.
            </p>
          )}
          {target.uptimeTicks !== undefined && (
            <p>
              Temps de fonctionnement déclaré :{" "}
              {Math.floor(target.uptimeTicks / 100 / 3600)} h{" "}
              {Math.floor(target.uptimeTicks / 100 / 60) % 60} min.
            </p>
          )}
          <h3>Trafic cumulé des interfaces supervisées</h3>
          <div
            className="monitor-chart"
            aria-label="Historique des débits entrants et sortants"
          >
            {history.map((item) => (
              <div
                key={item.time}
                className="monitor-bar-group"
                title={`${new Date(item.time).toLocaleTimeString()} · ${formatRate(item.inBps)} / ${formatRate(item.outBps)}`}
              >
                <span
                  className="monitor-bar in"
                  style={{
                    height:
                      item.inBps === undefined
                        ? "0%"
                        : `${Math.max(3, (item.inBps / max) * 100)}%`,
                  }}
                />
                <span
                  className="monitor-bar out"
                  style={{
                    height:
                      item.outBps === undefined
                        ? "0%"
                        : `${Math.max(3, (item.outBps / max) * 100)}%`,
                  }}
                />
              </div>
            ))}
          </div>
          <p className="muted">
            Bleu : entrant · vert : sortant. Les mesures absentes restent
            inconnues.
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Index SNMP</th>
                  <th>État</th>
                  <th>Entrant</th>
                  <th>Sortant</th>
                  <th>Capacité</th>
                  <th>Erreurs entrées / sorties</th>
                </tr>
              </thead>
              <tbody>
                {target.ports.map((port) => (
                  <tr key={port.index}>
                    <td>{port.index}</td>
                    <td>
                      {labels[port.status]}
                      {port.counterReset ? " · compteur réinitialisé" : ""}
                    </td>
                    <td>{formatRate(port.inBps)}</td>
                    <td>{formatRate(port.outBps)}</td>
                    <td>{formatRate(port.speedBps)}</td>
                    <td>
                      {port.inErrors ?? "—"} / {port.outErrors ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

export function MonitorPanel() {
  const [reports, setReports] = useState<MonitorReport[]>([]),
    [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <section>
      <div className="guide-note">
        <strong>Supervision locale SNMPv3</strong>
        <p>
          Importez les instantanés JSON produits par le collecteur Go V5. Vous
          pouvez charger plusieurs fichiers pour consulter l'historique et les
          alertes. Les rapports restent en mémoire.
        </p>
      </div>
      <label>
        Instantanés de supervision
        <input
          type="file"
          multiple
          accept=".json,application/json"
          disabled={busy}
          onChange={async (event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (!files.length) return;
            setBusy(true);
            setError("");
            try {
              if (
                files.length > 60 ||
                files.reduce((sum, f) => sum + f.size, 0) > 12 * 1024 * 1024
              )
                throw new Error("Sélection limitée à 60 rapports et 12 Mio.");
              const parsed: MonitorReport[] = [];
              for (const file of files) {
                if (file.size > MAX_MONITOR_BYTES)
                  throw new Error("Rapport trop volumineux.");
                parsed.push(readMonitorReport(await file.text()));
              }
              setReports([
                ...new Map(
                  parsed.map((report) => [report.collectedAt, report]),
                ).values(),
              ]);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <MonitorDashboard reports={reports} />
      {reports.length > 0 && (
        <button className="secondary" onClick={() => setReports([])}>
          Effacer les mesures
        </button>
      )}
    </section>
  );
}

export function CloudMonitorPanel({ projectId }: { projectId: string }) {
  const [agents, setAgents] = useState<
      { agentId: string; collectedAt: string }[]
    >([]),
    [agentId, setAgentId] = useState(""),
    [reports, setReports] = useState<MonitorReport[]>([]),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true,
      running = false;
    async function refresh() {
      if (running) return;
      running = true;
      try {
        const client = cloudClient();
        const list = await client.monitorAgents(projectId);
        if (!active) return;
        setAgents(list);
        const id = list.some((item) => item.agentId === agentId)
          ? agentId
          : list[0]?.agentId;
        if (!id) {
          setReports([]);
          setError("");
          return;
        }
        if (id !== agentId) {
          setAgentId(id);
          return;
        }
        const history = await client.monitorHistory(projectId, id);
        if (active) {
          setReports(history);
          setError("");
        }
      } catch (e) {
        if (active) {
          setReports([]);
          setError((e as Error).message);
        }
      } finally {
        running = false;
      }
    }
    void refresh();
    const timer = setInterval(() => void refresh(), 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [projectId, agentId]);
  return (
    <section>
      <h3>Supervision distante</h3>
      <p className="muted">
        Métriques remontées par les agents autorisés. Actualisation chaque
        minute.
      </p>
      <label>
        Agent
        <select
          value={agentId}
          onChange={(event) => {
            setReports([]);
            setAgentId(event.target.value);
          }}
        >
          {agents.map((agent) => (
            <option key={agent.agentId} value={agent.agentId}>
              {agent.agentId}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <MonitorDashboard reports={reports} />
    </section>
  );
}
