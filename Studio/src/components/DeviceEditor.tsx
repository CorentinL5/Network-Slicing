import { useState } from "react";
import { BookOpen, Settings2, ClipboardCheck } from "lucide-react";
import type { Device } from "../network/model";
import type { PlannedSubnet, Site } from "../network/projects";
import { DeviceSettings } from "./DeviceSettings";
import { TechnologyGuide } from "./TechnologyGuide";
import { verificationCommands } from "../network/verification";
export function DeviceEditor({
  device,
  sites,
  siteId,
  plan,
  occupied,
  change,
  onRemove,
}: {
  device: Device;
  sites: Site[];
  siteId: string;
  plan: PlannedSubnet[];
  occupied: string[];
  change: (patch: Partial<Device>) => void;
  onRemove: () => void;
}) {
  const [tab, setTab] = useState<"settings" | "guide" | "verify">("settings"),
    [mode, setMode] = useState<"guided" | "advanced">("guided");
  return (
    <div className={`device-editor mode-${mode}`}>
      <div className="tab-bar">
        <button
          className={tab === "settings" ? "active" : ""}
          onClick={() => setTab("settings")}
        >
          <Settings2 size={16} />
          Configuration
        </button>
        <button
          className={tab === "guide" ? "active" : ""}
          onClick={() => setTab("guide")}
        >
          <BookOpen size={16} />
          Comprendre
        </button>
        <button
          className={tab === "verify" ? "active" : ""}
          onClick={() => setTab("verify")}
        >
          <ClipboardCheck size={16} />
          Vérifier
        </button>
      </div>
      {tab === "settings" && (
        <>
          <div className="tab-bar mode-bar">
            <button
              className={mode === "guided" ? "active" : ""}
              onClick={() => setMode("guided")}
            >
              Mode guidé
            </button>
            <button
              className={mode === "advanced" ? "active" : ""}
              onClick={() => setMode("advanced")}
            >
              Mode avancé
            </button>
          </div>
          <div className="guide-note">
            <strong>Commencez ici</strong>
            <p>
              Choisissez le site, renseignez la version du système, puis
              configurez les interfaces et services utiles. Vous pouvez
              consulter les explications à tout moment. Les modifications sont
              sauvegardées dans le projet.
            </p>
          </div>
          <div className="settings-grid">
            <label>
              Site
              <select
                value={siteId}
                onChange={(e) => change({ siteId: e.target.value })}
              >
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Version / firmware
              <input
                value={device.firmware ?? ""}
                onChange={(e) =>
                  change({ firmware: e.target.value, cpe: undefined })
                }
                placeholder="Version exacte, ex. 17.9.4"
              />
            </label>
          </div>
          <DeviceSettings
            device={device}
            plan={plan}
            occupied={occupied}
            change={change}
            onRemove={onRemove}
          />
        </>
      )}
      {tab === "guide" && <TechnologyGuide device={device} />}
      {tab === "verify" && (
        <>
          <p>
            Après installation, vérifiez l’état de l’équipement avec ces
            commandes de lecture seule. La fenêtre Sécurité permet d’analyser
            les résultats localement.
          </p>
          <pre className="verification-output">
            {verificationCommands(device).join("\n")}
          </pre>
        </>
      )}
    </div>
  );
}
