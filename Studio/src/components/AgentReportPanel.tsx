import { useEffect, useRef, useState } from "react";
import {
  MAX_AGENT_REPORT_BYTES,
  readAgentReport,
  type AgentReport,
} from "../network/agentReport";

const labels: Record<string, string> = {
  ok: "Collecte réussie",
  partial: "Collecte partielle",
  invalid_target: "Cible invalide",
  known_hosts_unavailable: "Fichier de clés hôtes indisponible",
  authentication_unavailable: "Authentification indisponible",
  connection_failed: "Connexion impossible",
  ssh_handshake_failed: "Échec de négociation SSH ou de vérification de clé",
  timeout: "Délai dépassé",
  command_failed: "Commande refusée ou en échec",
  output_truncated: "Sortie tronquée",
};

function displayText(value: string) {
  return [...value.replace(/\r\n/g, "\n")]
    .map((character) => {
      const code = character.codePointAt(0)!;
      return (code < 32 && code !== 9 && code !== 10) ||
        code === 127 ||
        (code >= 0x202a && code <= 0x202e) ||
        (code >= 0x2066 && code <= 0x2069)
        ? "�"
        : character;
    })
    .join("");
}

export function AgentReportPanel() {
  const [report, setReport] = useState<AgentReport | null>(null);
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  useEffect(
    () => () => {
      sequence.current++;
    },
    [],
  );
  const target = report?.targets[selected];
  return (
    <section>
      <div className="guide-note">
        <strong>Rapport du collecteur local</strong>
        <p>
          Le collecteur Network Studio Agent exécute des commandes de lecture
          seule sur les équipements explicitement autorisés. Importez son
          fichier JSON pour consulter les observations. Le rapport reste dans
          cette fenêtre. Il est déclaré par le collecteur et ne comporte pas de
          signature vérifiable.
        </p>
      </div>
      <label>
        Rapport de collecte JSON
        <input
          type="file"
          accept=".json,application/json"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            const current = ++sequence.current;
            setReport(null);
            setError("");
            setSelected(0);
            try {
              if (file.size > MAX_AGENT_REPORT_BYTES)
                throw new Error("Rapport trop volumineux (16 Mio maximum).");
              const text = await file.text();
              if (current === sequence.current)
                setReport(readAgentReport(text));
            } catch (e) {
              if (current === sequence.current) setError((e as Error).message);
            }
          }}
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {report && (
        <>
          <p className="muted">
            Collecte déclarée le{" "}
            {new Date(report.collectedAt).toLocaleString("fr-FR")} ·{" "}
            {report.targets.length} cibles.
          </p>
          <label>
            Équipement collecté
            <select
              value={selected}
              onChange={(event) => setSelected(Number(event.target.value))}
            >
              {report.targets.map((item, index) => (
                <option value={index} key={item.name}>
                  {item.name} · {item.address}
                </option>
              ))}
            </select>
          </label>
          {target && (
            <>
              <h3>
                {target.name} — {target.vendor}
              </h3>
              <p>{labels[target.status] ?? target.status}</p>
              {target.commands.map((command) => (
                <details className="agent-command" key={command.command}>
                  <summary>
                    {command.command} ·{" "}
                    {labels[command.status] ?? command.status}
                  </summary>
                  {command.truncated && (
                    <p className="muted">Sortie incomplète.</p>
                  )}
                  {command.stdout && (
                    <pre className="verification-output">
                      {displayText(command.stdout)}
                    </pre>
                  )}
                  {command.stderr && (
                    <pre className="verification-output">
                      {displayText(command.stderr)}
                    </pre>
                  )}
                </details>
              ))}
            </>
          )}
          <button
            className="secondary"
            onClick={() => {
              sequence.current++;
              setReport(null);
              setSelected(0);
            }}
          >
            Effacer le rapport
          </button>
        </>
      )}
    </section>
  );
}
