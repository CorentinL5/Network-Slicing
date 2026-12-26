import { useState } from "react";
import { useLanguage } from "../i18n/Language";
import { encryptProjectBackup, decryptProjectBackup, MAX_ENCRYPTED_PROJECT_BYTES } from "../network/projectBackup";
import type { Project } from "../network/projects";

export function EncryptedBackup({ project, download, restore }: { project: Project; download: (name: string, value: string) => void; restore: (project: Project) => void }) {
  const { language } = useLanguage();
  const tr = (fr: string, en: string) => language === "fr" ? fr : en;
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [file, setFile] = useState<File>();
  const [mode, setMode] = useState<"export" | "restore">("export");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function submit() {
    setBusy(true); setError(""); setMessage("");
    try {
      if (mode === "export") {
        if (password !== confirm) throw new Error(tr("Les phrases secrètes diffèrent.", "The passphrases differ."));
        const content = await encryptProjectBackup(project, password);
        download(`network-studio-${new Date().toISOString().slice(0, 10)}.nsbackup`, content);
        setMessage(tr("Sauvegarde chiffrée préparée.", "Encrypted backup prepared."));
      } else {
        if (!file || file.size > MAX_ENCRYPTED_PROJECT_BYTES) throw new Error(tr("Sélectionnez une sauvegarde valide.", "Choose a valid backup."));
        restore(await decryptProjectBackup(await file.text(), password));
      }
    } catch (e) { setError((e as Error).message); }
    finally { setPassword(""); setConfirm(""); setBusy(false); }
  }
  return <section className="project-management-form"><p>{tr("Chiffrement local de la sauvegarde du projet. Conservez une phrase secrète forte séparément du fichier. Studio ne peut pas récupérer une phrase secrète perdue.", "Project backup is encrypted locally. Keep a strong passphrase separately from the file. Studio cannot recover a lost passphrase.")}</p>
    <label>{tr("Action", "Action")}<select disabled={busy} value={mode} onChange={event => { setMode(event.target.value as typeof mode); setPassword(""); setConfirm(""); setFile(undefined); setError(""); }}><option value="export">{tr("Exporter le projet actif", "Export active project")}</option><option value="restore">{tr("Restaurer une copie", "Restore a copy")}</option></select></label>
    {mode === "restore" && <label>{tr("Fichier de sauvegarde", "Backup file")}<input type="file" accept=".nsbackup" disabled={busy} onChange={event => setFile(event.target.files?.[0])}/></label>}
    <label>{tr("Phrase secrète", "Passphrase")}<input type="password" autoComplete="off" maxLength={1024} disabled={busy} value={password} onChange={event => setPassword(event.target.value)}/></label>
    {mode === "export" && <label>{tr("Confirmer la phrase secrète", "Confirm passphrase")}<input type="password" autoComplete="off" maxLength={1024} disabled={busy} value={confirm} onChange={event => setConfirm(event.target.value)}/></label>}
    <button className="primary" disabled={busy || !password || (mode === "export" ? password.length < 12 || password !== confirm : !file)} onClick={() => void submit()}>{mode === "export" ? tr("Chiffrer et télécharger", "Encrypt and download") : tr("Déchiffrer et restaurer", "Decrypt and restore")}</button>
    {busy && <p role="status">{tr("Traitement local…", "Processing locally…")}</p>}{error && <p className="error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}</section>;
}
