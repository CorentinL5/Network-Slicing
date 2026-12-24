import { useState } from "react";
import {
  ArrowRight,
  ArrowLeft,
  Building2,
  House,
  School,
  Network,
  WandSparkles,
} from "lucide-react";
import {
  defaultsFor,
  buildTemplate,
  type Scenario,
} from "../network/templates";
import type { Project } from "../network/projects";
const options = [
  {
    id: "home" as const,
    name: "Maison",
    description: "Wi-Fi, accès Internet et réseau invités.",
    icon: House,
  },
  {
    id: "office" as const,
    name: "Entreprise",
    description: "Pare-feu, serveur, utilisateurs et DMZ.",
    icon: Building2,
  },
  {
    id: "school" as const,
    name: "École",
    description: "Segmentation élèves et administration, Wi-Fi avec RADIUS.",
    icon: School,
  },
  {
    id: "multisite" as const,
    name: "Multisite",
    description: "Siège, agences et tunnels VPN.",
    icon: Network,
  },
];
export function ProjectWizard({
  create,
}: {
  create: (project: Project) => void;
}) {
  const [step, setStep] = useState(0),
    [choice, setChoice] = useState(defaultsFor("office")),
    [error, setError] = useState("");
  function choose(scenario: Scenario) {
    setChoice(defaultsFor(scenario));
    setStep(1);
  }
  function finish() {
    try {
      if (!choice.name.trim()) throw new Error("Donnez un nom au projet.");
      create({
        id: crypto.randomUUID(),
        name: choice.name.trim(),
        topology: buildTemplate(choice),
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="wizard">
      <div className="step-progress">
        {["Type de réseau", "Vos besoins", "Résumé"].map((stepName, i) => (
          <span className={i <= step ? "current" : ""} key={stepName}>
            {i + 1}. {stepName}
          </span>
        ))}
      </div>
      {step === 0 ? (
        <>
          <h3>Quel réseau souhaitez-vous créer ?</h3>
          <div className="scenario-grid">
            {options.map(({ id, name, description, icon: Icon }) => (
              <button
                className="scenario-option"
                key={id}
                onClick={() => choose(id)}
              >
                <Icon size={28} />
                <strong>{name}</strong>
                <small>{description}</small>
                <ArrowRight size={17} />
              </button>
            ))}
          </div>
        </>
      ) : step === 1 ? (
        <>
          <h3>Quels services voulez-vous ?</h3>
          <label>
            Nom du projet
            <input
              value={choice.name}
              onChange={(e) => setChoice({ ...choice, name: e.target.value })}
            />
          </label>
          {choice.scenario === "multisite" && (
            <label>
              Nombre de sites (siège compris)
              <input
                type="number"
                min={2}
                max={5}
                value={choice.siteCount}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (n >= 2 && n <= 5) setChoice({ ...choice, siteCount: n });
                }}
              />
            </label>
          )}
          {[
            {
              key: "guest",
              title: "Wi-Fi invités isolé",
              description:
                "Les visiteurs accèdent à Internet et restent séparés des utilisateurs.",
            },
            {
              key: "dmz",
              title: "Zone DMZ",
              description:
                "Isole un serveur exposé du réseau interne. La publication Internet se définit ensuite dans les règles du pare-feu.",
            },
            {
              key: "windows",
              title: "Serveur Windows",
              description:
                "Centralise les noms DNS, les comptes Active Directory et les adresses DHCP.",
            },
            {
              key: "radius",
              title: "Authentification Wi-Fi RADIUS",
              description:
                "Les utilisateurs se connectent avec des identifiants individuels. Exige Windows Server et des certificats adaptés.",
            },
          ].map((item) => (
            <label className="wizard-check" key={item.key}>
              <input
                type="checkbox"
                checked={
                  !!choice[item.key as "guest" | "dmz" | "windows" | "radius"]
                }
                disabled={item.key === "radius" && !choice.windows}
                onChange={(e) =>
                  setChoice({
                    ...choice,
                    [item.key]: e.target.checked,
                    ...(item.key === "windows" && !e.target.checked
                      ? { radius: false }
                      : {}),
                  })
                }
              />
              <span>
                <strong>{item.title}</strong>
                <small>{item.description}</small>
              </span>
            </label>
          ))}
          <div className="modal-actions">
            <button className="secondary" onClick={() => setStep(0)}>
              <ArrowLeft size={16} />
              Retour
            </button>
            <button className="primary" onClick={() => setStep(2)}>
              Continuer
              <ArrowRight size={16} />
            </button>
          </div>
        </>
      ) : (
        <>
          <h3>Votre infrastructure est prête à être créée</h3>
          <p>
            Le studio créera{" "}
            {choice.scenario === "multisite" ? choice.siteCount : 1} site(s), un
            FortiGate, des switches, des postes clients, des bornes Wi-Fi
            {choice.windows ? " et un serveur Windows" : ""}.{" "}
            {choice.guest ? "Les invités seront isolés. " : ""}
            {choice.dmz ? "Une DMZ dédiée sera créée. " : ""}
          </p>
          <div className="guide-note">
            <strong>Adresses d’exemple</strong>
            <p>
              Les réseaux privés sont attribués automatiquement. Les IP WAN
              192.0.2.x sont réservées à la documentation. Remplacez-les par
              celles communiquées par votre opérateur avant de générer une
              configuration de production.
            </p>
          </div>
          <div className="modal-actions">
            <button className="secondary" onClick={() => setStep(1)}>
              <ArrowLeft size={16} />
              Retour
            </button>
            <button className="primary" onClick={finish}>
              <WandSparkles size={16} />
              Créer le projet
            </button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  );
}
