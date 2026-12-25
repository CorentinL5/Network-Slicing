import { scenarioMessages } from "./scenarioMessages";
/* The provider and its context hook are intentionally colocated. */
/* eslint-disable react/only-export-components */
import { settingsMessages } from "./settingsMessages";
import { v7Messages } from "./v7Messages";
import { budgetMessages } from "./budgetMessages";
import "./language.css";
import { shellMessages } from "./shellMessages";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export const languages = { fr: "Français", en: "English" } as const;
export type Language = keyof typeof languages;

// The source language is French. Unknown messages remain readable in French.
const messages: Record<string, readonly [string]> = {
  ...shellMessages,
  ...settingsMessages,
  ...v7Messages,
  ...budgetMessages,
  ...scenarioMessages,
  "Langue": ["Language"],
  "Maison": ["Home"],
  "Wi-Fi, accès Internet et réseau invités.": ["Wi-Fi, Internet access and guest network."],
  "Entreprise": ["Business"],
  "Pare-feu, serveur, utilisateurs et DMZ.": ["Firewall, server, users and DMZ."],
  "École": ["School"],
  "Segmentation élèves et administration, Wi-Fi avec RADIUS.": ["Separate student and administration networks, with RADIUS Wi-Fi."],
  "Multisite": ["Multiple sites"],
  "Siège, agences et tunnels VPN.": ["Headquarters, branches and VPN tunnels."],
  "Type de réseau": ["Network type"],
  "Vos besoins": ["Your requirements"],
  "Résumé": ["Summary"],
  "Quel réseau souhaitez-vous créer ?": ["Which network do you want to create?"],
  "Quels services voulez-vous ?": ["Which services do you need?"],
  "Nom du projet": ["Project name"],
  "Nombre de sites (siège compris)": ["Number of sites (including headquarters)"],
  "Dimensionnement et adresses": ["Capacity and addresses"],
  "Utilisateurs par site": ["Users per site"],
  "Nombre maximal d’adresses attribuables par DHCP dans le réseau utilisateurs.": ["Maximum number of DHCP addresses in the user network."],
  "Adresse privée de départ": ["Starting private address"],
  "Chaque site reçoit un bloc /16 distinct. Exemple 10.1.0.0 puis 10.2.0.0.": ["Each site receives a separate /16 block. For example, 10.1.0.0 then 10.2.0.0."],
  "Nom du site": ["Site name"],
  "Services à inclure": ["Services to include"],
  "Wi-Fi invités isolé": ["Isolated guest Wi-Fi"],
  "Les visiteurs accèdent à Internet et restent séparés des utilisateurs.": ["Visitors can access the Internet and remain separate from users."],
  "Zone DMZ": ["DMZ zone"],
  "Isole un serveur exposé du réseau interne. La publication Internet se définit ensuite dans les règles du pare-feu.": ["Isolates an exposed server from the internal network. Set Internet publishing in firewall rules later."],
  "Serveur Windows": ["Windows Server"],
  "Centralise les noms DNS, les comptes Active Directory et les adresses DHCP.": ["Centralizes DNS names, Active Directory accounts and DHCP addresses."],
  "Authentification Wi-Fi RADIUS": ["RADIUS Wi-Fi authentication"],
  "Les utilisateurs se connectent avec des identifiants individuels. Exige Windows Server et des certificats adaptés.": ["Users sign in with individual credentials. Requires Windows Server and suitable certificates."],
  "Retour": ["Back"],
  "Continuer": ["Continue"],
  "Votre infrastructure est prête à être créée": ["Your infrastructure is ready to create"],
  "Points à compléter": ["Items to complete"],
  "Les IP WAN 192.0.2.x sont réservées à la documentation. Remplacez-les par celles de votre opérateur. Les mots de passe, certificats et secrets VPN doivent être renseignés sur les équipements.": ["WAN addresses 192.0.2.x are reserved for documentation. Replace them with your provider's addresses. Set passwords, certificates and VPN secrets on the devices."],
  "Créer le projet": ["Create project"],
  "Donnez un nom au projet.": ["Enter a project name."],
  "Choisissez le type de dossier et vérifiez votre conception avant de générer les scripts et guides de configuration.": ["Choose the dossier type and check the design before generating configuration scripts and guides."],
  "Objectif du dossier": ["Dossier purpose"],
  "Laboratoire": ["Lab"],
  "Créer, apprendre, simuler et essayer les configurations.": ["Create, learn, simulate and test configurations."],
  "Intervention sur matériel réel": ["Work on physical equipment"],
  "Préparer le dossier technique avec des références d’essais réussis.": ["Prepare the technical dossier with references to successful tests."],
  "Contrôles de conception": ["Design checks"],
  "Ordre de mise en service proposé": ["Suggested commissioning order"],
  "Les phases suivent les liaisons et dépendances identifiées. Les services externes, les tunnels et les dépendances circulaires nécessitent une vérification complémentaire.": ["Phases follow identified links and dependencies. External services, tunnels and circular dependencies need additional checks."],
  "Capacités et dépendances": ["Capabilities and dependencies"],
  "Essai sur le matériel cible": ["Test on target equipment"],
  "Modèle réel": ["Actual model"],
  "Version testée": ["Tested version"],
  "Référence de l’essai (sans secret)": ["Test reference (no secrets)"],
  "Je confirme avoir testé cette configuration sur ce modèle et cette version.": ["I confirm that I tested this configuration on this model and version."],
  "Préconditions manquantes pour l’intervention": ["Missing prerequisites for intervention"],
  "Testez les configurations dans un environnement isolé. Le dossier contient les contrôles à consigner.": ["Test configurations in an isolated environment. The dossier lists checks to record."],
  "Les références d’essais sont déclarées par le technicien. Le studio ne vérifie pas les preuves physiques. Vérifiez aussi les CVE et les dépendances externes avant intervention.": ["The technician declares test references. Studio does not verify physical evidence. Check CVEs and external dependencies before work."],
  "Retour au projet": ["Back to project"],
  "Générer scripts et guides": ["Generate scripts and guides"],
};

type LanguageContextValue = { language: Language; setLanguage: (language: Language) => void; t: (source: string) => string };
const LanguageContext = createContext<LanguageContextValue>({ language: "fr", setLanguage: () => {}, t: (s) => s });
function initialLanguage(): Language {
  try {
    const saved = localStorage.getItem("network-studio-language");
    if (saved && Object.hasOwn(languages, saved)) return saved as Language;
  } catch { /* Storage can be unavailable. */ }
  return "fr";
}
export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(initialLanguage);
  useEffect(() => {
    document.documentElement.lang = language;
    try { localStorage.setItem("network-studio-language", language); } catch { /* Storage can be unavailable. */ }
  }, [language]);
  const t = (source: string) => language === "fr" ? source : messages[source]?.[0] ?? source;
  return <LanguageContext.Provider value={{ language, setLanguage, t }}>{children}</LanguageContext.Provider>;
}
export function useLanguage() { return useContext(LanguageContext); }
export function LanguageSelector() {
  const { language, setLanguage, t } = useLanguage();
  return <label className="language-selector"><span>{t("Langue")}</span>{" "}
    <select value={language} onChange={(event) => setLanguage(event.target.value as Language)}>
      {Object.entries(languages).map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}
    </select>
  </label>;
}
