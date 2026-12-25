import { useEffect, useState } from "react";
import { Modal } from "./Modal";
import { CloudMonitorPanel } from "./MonitorPanel";
import type { Project } from "../network/projects";
import {
  cloudClient,
  cloudConfigured,
  initializeCloud,
  localCopy,
  signInCloud,
  signOutCloud,
  type CloudSummary,
  type CloudBillingStatus,
} from "../network/cloud";

export function CloudProjects({
  project,
  onImport,
  close,
}: {
  project: Project;
  onImport: (project: Project) => void;
  close: () => void;
}) {
  const [signedIn, setSignedIn] = useState(false);
  const [busy, setBusy] = useState(cloudConfigured);
  const [projects, setProjects] = useState<CloudSummary[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [monitorId, setMonitorId] = useState("");
  const [billing, setBilling] = useState<CloudBillingStatus | null>(null);
  const [checkoutUrl, setCheckoutUrl] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const selected = projects.find((item) => item.id === selectedId);

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const session = await initializeCloud();
        if (!active) return;
        setSignedIn(session.signedIn);
        if (session.error) setError(session.error);
        if (session.signedIn) {
          const items = await cloudClient().list();
          if (active) setProjects(items);
        }
      } catch (e) {
        if (active)
          setError(e instanceof Error ? e.message : "Cloud indisponible.");
      } finally {
        if (active) setBusy(false);
      }
    }
    if (cloudConfigured) void initialize();
    return () => {
      active = false;
    };
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "La requête cloud a échoué.");
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    const items = await cloudClient().list();
    setProjects(items);
    setSelectedId("");
    setConfirmed(false);
  }
  return (
    <Modal title="Projets cloud" close={close}>
      {!cloudConfigured ? (
        <p>Le service cloud n’est pas configuré pour ce site.</p>
      ) : !signedIn ? (
        <>
          <p>
            Connectez-vous pour accéder à vos projets distants. Vos projets
            locaux restent disponibles.
          </p>
          <div className="modal-actions">
            <button
              className="primary"
              disabled={busy}
              onClick={() => void run(signInCloud)}
            >
              Se connecter
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            Les données du projet sont envoyées uniquement lorsque vous lancez
            un envoi ou une mise à jour.
          </p>
          <div className="modal-actions">
            <button
              className="secondary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await signOutCloud();
                  setSignedIn(false);
                  setProjects([]);
                  setSelectedId("");
                  setConfirmed(false);
                  setBilling(null);
                  setCheckoutUrl("");
                })
              }
            >
              Déconnexion locale
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => void run(refresh)}
            >
              Actualiser
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const saved = await cloudClient().create(project);
                  setMessage(
                    `Projet créé dans le cloud · révision ${saved.revision}.`,
                  );
                  await refresh();
                })
              }
            >
              Envoyer comme nouveau projet
            </button>
          </div>
          <section>
            <h3>Abonnement Pro</h3>
            <button
              className="secondary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  setCheckoutUrl("");
                  setBilling(await cloudClient().billingStatus());
                })
              }
            >
              Vérifier mon abonnement de test
            </button>
            {billing && (
              <div className="guide-note">
                <p>
                  {billing.enabled
                    ? `Sandbox Paddle · ${{ free: "Aucun abonnement", pending: "Paiement en attente", pro: "Abonnement de test actif", restricted: "Abonnement de test restreint" }[billing.state]}`
                    : "Facturation de test désactivée sur ce serveur."}
                </p>
                {billing.enabled &&
                  ["free", "pending"].includes(billing.state) && (
                    <div className="modal-actions">
                      {(["monthly", "yearly"] as const).map((term) => (
                        <button
                          key={term}
                          className="secondary"
                          disabled={busy}
                          onClick={() =>
                            void run(async () =>
                              setCheckoutUrl(
                                await cloudClient().sandboxCheckout(term),
                              ),
                            )
                          }
                        >
                          {term === "monthly"
                            ? "Mensuel (test)"
                            : "Annuel (test)"}
                        </button>
                      ))}
                    </div>
                  )}
                {checkoutUrl && (
                  <a
                    href={checkoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Ouvrir le paiement de test
                  </a>
                )}
              </div>
            )}
          </section>
          <h3>Projets distants</h3>
          {projects.length === 0 && <p>Aucun projet distant.</p>}
          <div className="cloud-project-list">
            {projects.map((item) => (
              <article key={item.id}>
                <strong>{item.name}</strong> · révision {item.revision}
                <div className="modal-actions">
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const remote = await cloudClient().get(item.id);
                        onImport(localCopy(remote, crypto.randomUUID()));
                        setMessage("Copie importée dans les projets locaux.");
                      })
                    }
                  >
                    Importer une copie
                  </button>
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => {
                      setSelectedId(item.id);
                      setConfirmed(false);
                      setError("");
                      setMessage("");
                    }}
                  >
                    Choisir pour mise à jour
                  </button>
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => setMonitorId(item.id)}
                  >
                    Supervision
                  </button>
                </div>
              </article>
            ))}
          </div>
          {monitorId && projects.some((item) => item.id === monitorId) && (
            <CloudMonitorPanel key={monitorId} projectId={monitorId} />
          )}
          {selected && (
            <section>
              <p>
                Remplacer « {selected.name} » (révision {selected.revision}) par
                « {project.name} ».
              </p>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                Je confirme cette mise à jour
              </label>
              <button
                className="primary"
                disabled={busy || !confirmed}
                onClick={() =>
                  void run(async () => {
                    try {
                      const saved = await cloudClient().update(
                        selected.id,
                        selected.revision,
                        project,
                      );
                      setMessage(
                        `Projet mis à jour · révision ${saved.revision}.`,
                      );
                      await refresh();
                    } catch (e) {
                      setSelectedId("");
                      setConfirmed(false);
                      throw e;
                    }
                  })
                }
              >
                Mettre à jour la révision choisie
              </button>
            </section>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}
