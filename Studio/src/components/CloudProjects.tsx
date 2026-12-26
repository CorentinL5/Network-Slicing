import { useEffect, useState } from "react";
import { CloudCollaboration } from "./CloudCollaboration";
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
import { useLanguage } from "../i18n/Language";

export function CloudProjects({
  project,
  onImport,
  close,
}: {
  project: Project;
  onImport: (project: Project) => void;
  close: () => void;
}) {
  const { language } = useLanguage();
  const tr = (fr: string, en: string) => language === "fr" ? fr : en;
  const [signedIn, setSignedIn] = useState(false);
  const [busy, setBusy] = useState(cloudConfigured);
  const [projects, setProjects] = useState<CloudSummary[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [monitorId, setMonitorId] = useState("");
  const [sharingId, setSharingId] = useState("");
  const [inviteToken, setInviteToken] = useState("");
  const [identity, setIdentity] = useState("");
  const [entitlements, setEntitlements] = useState<Awaited<ReturnType<ReturnType<typeof cloudClient>["entitlements"]>> | null>(null);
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
    setSharingId("");
    setInviteToken("");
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
                  setSharingId("");
                  setInviteToken("");
                  setIdentity("");
                  setConfirmed(false);
                  setBilling(null);
                  setEntitlements(null);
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
                  setEntitlements(await cloudClient().entitlements());
                })
              }
            >
              Vérifier mon abonnement de test
            </button>
            {entitlements && <p className="guide-note">{entitlements.beta ? tr("Bêta : collaboration et supervision ouvertes.", "Beta: collaboration and monitoring are open.") : entitlements.collaboration ? tr("Droits Pro actifs (test).", "Pro entitlements active (test).") : tr("Les nouvelles invitations et la supervision nécessitent Pro en mode test.", "New invitations and monitoring require Pro in test mode.")}</p>}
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
          <button className="secondary" disabled={busy} onClick={() => void run(async () => setIdentity(await cloudClient().identity()))}>{tr("Mon identifiant de collaboration", "My collaboration ID")}</button>
          {identity && <p className="guide-note">{tr("Communiquez cet identifiant exact au propriétaire du projet.", "Give this exact identifier to the project owner.")}<br/><code>{identity}</code></p>}
          <div className="settings-grid"><label>{tr("Code d’invitation", "Invitation code")}<input type="password" autoComplete="off" value={inviteToken} maxLength={64} onChange={e => setInviteToken(e.target.value)}/></label><button className="secondary" disabled={busy || !/^[a-f0-9]{64}$/.test(inviteToken)} onClick={() => void run(async () => { const token = inviteToken; setInviteToken(""); await cloudClient().acceptInvitation(token); await refresh(); setMessage(tr("Invitation acceptée", "Invitation accepted")); })}>{tr("Accepter", "Accept")}</button></div>
          {projects.length === 0 && <p>Aucun projet distant.</p>}
          <div className="cloud-project-list">
            {projects.map((item) => (
              <article key={item.id}>
                <strong>{item.name}</strong> · révision {item.revision} {item.role && `· ${item.role === "owner" ? tr("Propriétaire", "Owner") : item.role === "editor" ? tr("Éditeur", "Editor") : tr("Lecteur", "Viewer")}`}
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
                    disabled={busy || item.role === "viewer"}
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
                    disabled={busy || Boolean(item.role && item.role !== "owner")}
                    onClick={() => setMonitorId(item.id)}
                  >
                    Supervision
                  </button>
                  <button className="secondary" disabled={busy} onClick={() => setSharingId(item.id)}>{tr("Historique et accès", "History and access")}</button>
                </div>
              </article>
            ))}
          </div>
          {sharingId && projects.some(item => item.id === sharingId) && <CloudCollaboration key={sharingId} projectId={sharingId} owner={projects.find(item => item.id === sharingId)?.role === "owner"} editor={projects.find(item => item.id === sharingId)?.role === "editor"} onImport={onImport}/>}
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
