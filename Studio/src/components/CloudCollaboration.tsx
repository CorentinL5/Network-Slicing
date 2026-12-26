import { useState } from "react";
import { cloudClient, localCopy, type CloudMember } from "../network/cloud";
import type { Project } from "../network/projects";
import { useLanguage } from "../i18n/Language";

type Client = ReturnType<typeof cloudClient>;

export function CloudCollaboration({ projectId, owner, onImport }: { projectId: string; owner: boolean; onImport: (project: Project) => void }) {
  const { language } = useLanguage();
  const tr = (fr: string, en: string) => language === "fr" ? fr : en;
  const [members, setMembers] = useState<CloudMember[]>([]);
  const [invites, setInvites] = useState<Awaited<ReturnType<Client["invitations"]>>>([]);
  const [history, setHistory] = useState<Awaited<ReturnType<Client["history"]>>>([]);
  const [activity, setActivity] = useState<Awaited<ReturnType<Client["activity"]>>>([]);
  const [subject, setSubject] = useState("");
  const [role, setRole] = useState<CloudMember["role"]>("viewer");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  async function refresh() {
    const client = cloudClient();
    const [revisions, events, collaborators, invitations] = await Promise.all([
      client.history(projectId), client.activity(projectId),
      owner ? client.members(projectId) : Promise.resolve([]),
      owner ? client.invitations(projectId) : Promise.resolve([]),
    ]);
    setHistory(revisions); setActivity(events); setMembers(collaborators); setInvites(invitations); setLoaded(true);
  }
  async function run(action: () => Promise<void>) {
    setBusy(true); setError("");
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : tr("Requête impossible", "Request failed")); }
    finally { setBusy(false); }
  }
  return <section className="settings-card">
    <h3>{tr("Historique et collaboration", "History and collaboration")}</h3>
    <button className="secondary" disabled={busy} onClick={() => void run(refresh)}>{tr("Charger / actualiser", "Load / refresh")}</button>
    {owner && <>
      <h4>{tr("Inviter un collaborateur", "Invite a collaborator")}</h4>
      <p>{tr("Le destinataire doit fournir son identifiant de collaboration exact. Le code expire après 24 h et ne fonctionne que pour ce compte.", "The recipient must provide their exact collaboration ID. The code expires after 24 hours and only works for that account.")}</p>
      <div className="settings-grid"><label>{tr("Identifiant", "ID")}<input value={subject} maxLength={255} onChange={e => setSubject(e.target.value)} disabled={busy}/></label>
      <label>{tr("Rôle", "Role")}<select value={role} onChange={e => setRole(e.target.value as CloudMember["role"])} disabled={busy}><option value="viewer">{tr("Lecteur", "Viewer")}</option><option value="editor">{tr("Éditeur", "Editor")}</option></select></label></div>
      <button className="primary" disabled={busy || !subject.trim()} onClick={() => void run(async () => { setToken(""); const invite = await cloudClient().invite(projectId, { subject: subject.trim(), role }); setToken(invite.token); setSubject(""); await refresh(); })}>{tr("Créer une invitation", "Create invitation")}</button>
      {token && <label>{tr("Code à transmettre au destinataire en privé (affiché une seule fois)", "Code to share privately with recipient (shown once)")}<input readOnly value={token} onFocus={e => e.target.select()}/><button className="secondary" onClick={() => setToken("")}>{tr("Masquer", "Hide")}</button></label>}
      {invites.map(invite => <div className="site-link" key={invite.id}><span>{invite.subject} · {invite.status} · {new Date(invite.expiresAt).toLocaleString(language)}</span>{invite.status === "pending" && <button className="danger" disabled={busy} onClick={() => void run(async () => { await cloudClient().revokeInvitation(projectId, invite.id); await refresh(); })}>{tr("Révoquer", "Revoke")}</button>}</div>)}
      <h4>{tr("Membres", "Members")}</h4>
      {members.map(member => <div className="site-link" key={member.subject}><span>{member.subject}</span><select aria-label={tr("Rôle", "Role")} value={member.role} disabled={busy} onChange={e => { const nextRole = e.target.value as CloudMember["role"]; void run(async () => { await cloudClient().setMember(projectId, { subject: member.subject, role: nextRole }); await refresh(); }); }}><option value="viewer">{tr("Lecteur", "Viewer")}</option><option value="editor">{tr("Éditeur", "Editor")}</option></select><button className="danger" disabled={busy} onClick={() => void run(async () => { await cloudClient().removeMember(projectId, member.subject); await refresh(); })}>{tr("Retirer", "Remove")}</button></div>)}
    </>}
    {loaded && <><h4>{tr("Révisions", "Revisions")}</h4>{history.map(revision => <div className="site-link" key={revision.revision}><span>#{revision.revision} · {revision.name} · {new Date(revision.createdAt).toLocaleString(language)}</span><button className="secondary" disabled={busy} onClick={() => void run(async () => { const snapshot = await cloudClient().snapshot(projectId, revision.revision); onImport(localCopy(snapshot, crypto.randomUUID())); })}>{tr("Copie locale", "Local copy")}</button></div>)}
    <h4>{tr("Activité récente", "Recent activity")}</h4>{activity.map(event => <p key={event.id}>{new Date(event.createdAt).toLocaleString(language)} · {event.action}{event.revision ? ` · #${event.revision}` : ""}</p>)}</>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
}
