import { useState } from "react";
import { useLanguage } from "../i18n/Language";
import { escapeCsvCell } from "../network/ipam";

const storage = "network-studio-productivity-benchmark-v1";
type Mode = "manual" | "studio";
type Measurement = { elapsedMs: number; errors: number };
type Benchmark = { scenario: string; manual?: Measurement; studio?: Measurement; active?: { mode: Mode; started: number } };
const scenarios = ["Switch VLAN / trunk", "Router OSPF", "Firewall policy", "Multisite"];
function read(): Benchmark {
  try {
    const value = JSON.parse(localStorage.getItem(storage) ?? "null");
    const valid = (item: unknown): item is Measurement => !!item && typeof item === "object" && Number.isSafeInteger((item as Measurement).elapsedMs) && (item as Measurement).elapsedMs >= 0 && (item as Measurement).elapsedMs <= 86400000 && Number.isSafeInteger((item as Measurement).errors) && (item as Measurement).errors >= 0 && (item as Measurement).errors <= 1000;
    if (value && scenarios.includes(value.scenario)) return { scenario: value.scenario, ...(valid(value.manual) ? { manual: value.manual } : {}), ...(valid(value.studio) ? { studio: value.studio } : {}), ...(value.active && ["manual", "studio"].includes(value.active.mode) && Number.isSafeInteger(value.active.started) && value.active.started <= Date.now() ? { active: { mode: value.active.mode, started: value.active.started } } : {}) };
  } catch { /* Invalid local measurement. */ }
  return { scenario: scenarios[0] };
}
export function ProductivityBenchmark() {
  const { language } = useLanguage();
  const tr = (fr: string, en: string) => language === "fr" ? fr : en;
  const [benchmark, setBenchmark] = useState(read);
  const [errors, setErrors] = useState(0);
  const [error, setError] = useState("");
  function save(next: Benchmark) { try { localStorage.setItem(storage, JSON.stringify(next)); setBenchmark(next); setError(""); } catch { setError(tr("Stockage local indisponible.", "Local storage unavailable.")); } }
  const label = (mode: Mode) => mode === "manual" ? tr("Manuel", "Manual") : "Studio";
  function stop() {
    if (!benchmark.active) return;
    const elapsedMs = Date.now() - benchmark.active.started;
    if (elapsedMs < 0 || elapsedMs > 86400000 || !Number.isInteger(errors) || errors < 0 || errors > 1000) { setError(tr("Mesure invalide. Annulez puis recommencez si nécessaire.", "Invalid measurement. Cancel and restart if needed.")); return; }
    save({ ...benchmark, active: undefined, [benchmark.active.mode]: { elapsedMs, errors } }); setErrors(0);
  }
  const difference = benchmark.manual && benchmark.studio ? (benchmark.manual.elapsedMs - benchmark.studio.elapsedMs) / 1000 : undefined;
  function exportResults() {
    const rows = [["Scenario", "Method", "Seconds", "Declared errors"], ...(["manual", "studio"] as const).flatMap(mode => benchmark[mode] ? [[benchmark.scenario, mode, (benchmark[mode]!.elapsedMs / 1000).toFixed(2), benchmark[mode]!.errors]] : [])];
    const url = URL.createObjectURL(new Blob([rows.map(row => row.map(escapeCsvCell).join(",")).join("\r\n")], { type: "text/csv" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "PRODUCTIVITE.csv"; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="settings-card"><h3>{tr("Mesurer la productivité", "Measure productivity")}</h3><p className="muted">{tr("Chronométrez la même tâche manuellement puis dans Studio. Le chronomètre reste actif quand vous fermez cette fenêtre. Indiquez les erreurs observées à la fin de chaque essai.", "Time the same task manually and in Studio. The timer continues when you close this window. Record observed errors at the end of each run.")}</p><label>{tr("Scénario", "Scenario")}<select disabled={!!benchmark.active} value={benchmark.scenario} onChange={event => save({ scenario: event.target.value })}>{scenarios.map(item => <option key={item}>{item}</option>)}</select></label>{benchmark.active ? <><p role="status">{tr("Mesure en cours", "Timing in progress")} · {label(benchmark.active.mode)} · {new Date(benchmark.active.started).toLocaleTimeString()}</p><label>{tr("Erreurs observées", "Observed errors")}<input type="number" min={0} max={1000} value={errors} onChange={event => setErrors(Number(event.target.value))}/></label><div className="modal-actions"><button className="secondary" onClick={() => save({ ...benchmark, active: undefined })}>{tr("Annuler la mesure", "Cancel timing")}</button><button className="primary" onClick={stop}>{tr("Terminer la mesure", "Finish timing")}</button></div></> : <div className="modal-actions">{(["manual", "studio"] as const).map(mode => <button key={mode} className="secondary" onClick={() => save({ ...benchmark, active: { mode, started: Date.now() } })}>{tr("Chronométrer", "Time")} {label(mode)}</button>)}</div>}{(["manual", "studio"] as const).map(mode => benchmark[mode] && <p key={mode}>{label(mode)} · {(benchmark[mode]!.elapsedMs / 1000).toFixed(1)} s · {benchmark[mode]!.errors} {tr("erreurs déclarées", "declared errors")}</p>)}{difference !== undefined && <p><strong>{tr("Différence mesurée", "Measured difference")} {difference.toFixed(1)} s</strong></p>}<button className="secondary" disabled={!benchmark.manual && !benchmark.studio} onClick={exportResults}>{tr("Exporter les mesures", "Export measurements")}</button>{error && <p className="error" role="alert">{error}</p>}</section>;
}
