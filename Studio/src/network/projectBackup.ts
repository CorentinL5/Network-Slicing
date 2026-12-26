import { exportProject, importProject, MAX_PROJECT_BYTES, type Project } from "./projects.ts";

const format = "network-studio-encrypted-project";
const iterations = 600_000;
const aad = new TextEncoder().encode(`${format}:1`);
export const MAX_ENCRYPTED_PROJECT_BYTES = Math.ceil((MAX_PROJECT_BYTES + 16) / 3) * 4 + 1024;

function encode(bytes: ArrayBuffer | Uint8Array) {
  const data = new Uint8Array(bytes instanceof ArrayBuffer ? bytes : bytes.buffer, bytes instanceof ArrayBuffer ? 0 : bytes.byteOffset, bytes.byteLength);
  let binary = "";
  for (let offset = 0; offset < data.length; offset += 16384) binary += String.fromCharCode(...data.subarray(offset, offset + 16384));
  return btoa(binary);
}
function decode(value: unknown) {
  if (typeof value !== "string" || value.length > MAX_ENCRYPTED_PROJECT_BYTES || !/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4) throw new Error("Sauvegarde chiffrée invalide.");
  const bytes = Uint8Array.from(atob(value), character => character.charCodeAt(0));
  if (encode(bytes) !== value) throw new Error("Sauvegarde chiffrée invalide.");
  return bytes;
}
async function key(password: string, salt: Uint8Array, usage: "encrypt" | "decrypt") {
  if (password.length < 1 || password.length > 1024) throw new Error("Mot de passe invalide.");
  const secret = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: Uint8Array.from(salt), iterations }, secret, { name: "AES-GCM", length: 256 }, false, [usage]);
}
export async function encryptProjectBackup(project: Project, password: string): Promise<string> {
  if (password.length < 12) throw new Error("Utilisez une phrase secrète de 12 caractères minimum.");
  const plain = new TextEncoder().encode(exportProject(project));
  if (plain.length > MAX_PROJECT_BYTES) throw new Error("Projet trop volumineux.");
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad, tagLength: 128 }, await key(password, salt, "encrypt"), plain);
  return JSON.stringify({ format, version: 1, kdf: "PBKDF2-SHA256", iterations, cipher: "AES-256-GCM", salt: encode(salt), iv: encode(iv), ciphertext: encode(ciphertext) });
}

export async function decryptProjectBackup(source: string, password: string): Promise<Project> {
  if (source.length > MAX_ENCRYPTED_PROJECT_BYTES) throw new Error("Sauvegarde trop volumineuse.");
  const value = JSON.parse(source);
  if (!value || Array.isArray(value) || value.format !== format || value.version !== 1 || value.kdf !== "PBKDF2-SHA256" || value.iterations !== iterations || value.cipher !== "AES-256-GCM" || Object.keys(value).length !== 8) throw new Error("Format de sauvegarde chiffrée inconnu.");
  const salt = decode(value.salt), iv = decode(value.iv), ciphertext = decode(value.ciphertext);
  if (salt.length !== 16 || iv.length !== 12 || ciphertext.length < 17 || ciphertext.length > MAX_PROJECT_BYTES + 16) throw new Error("Sauvegarde chiffrée invalide.");
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Uint8Array.from(iv), additionalData: aad, tagLength: 128 }, await key(password, salt, "decrypt"), Uint8Array.from(ciphertext));
    return importProject(new TextDecoder("utf-8", { fatal: true }).decode(plain));
  } catch { throw new Error("Impossible de déchiffrer la sauvegarde. Vérifiez le mot de passe et l’intégrité du fichier."); }
}
