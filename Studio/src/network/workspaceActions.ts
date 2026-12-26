export type Stage = "design" | "verify" | "prepare";
type Text = { fr: string; en: string };
export const stages: Record<Stage, Text> = {
  design: { fr: "Concevoir", en: "Design" },
  verify: { fr: "Vérifier", en: "Verify" },
  prepare: { fr: "Préparer", en: "Prepare" },
};
export type ActionGroup = "build" | "address" | "infrastructure" | "learn" | "checks" | "existing" | "delivery" | "documents" | "project";
export const actionGroups: Record<ActionGroup, Text> = {
  build: { fr: "Créer et relier", en: "Create and connect" },
  address: { fr: "Adressage et flux", en: "Addressing and flows" },
  infrastructure: { fr: "Infrastructure", en: "Infrastructure" },
  learn: { fr: "Apprendre", en: "Learn" },
  checks: { fr: "Contrôler le réseau", en: "Check the network" },
  existing: { fr: "Réseau existant et laboratoire", en: "Existing network and lab" },
  delivery: { fr: "Préparer la mise en service", en: "Prepare commissioning" },
  documents: { fr: "Documents et coûts", en: "Documents and costs" },
  project: { fr: "Projet", en: "Project" },
};
export const actions = [
  { id: "catalog", stage: "design", group: "build", icon: "plus", fr: "Ajouter un équipement", en: "Add a device", keywords: "switch routeur firewall router pare-feu catalogue port access point serveur" },
  { id: "connect", stage: "design", group: "build", icon: "cable", fr: "Relier les équipements", en: "Connect devices", keywords: "câble lien port liaison cable link" },
  { id: "quick", stage: "design", group: "build", icon: "code", fr: "Configuration rapide", en: "Quick configuration", keywords: "script modèle preset switch vlan trunk access expert" },
  { id: "productivity", stage: "design", group: "build", icon: "folder", fr: "Modèles et modifications groupées", en: "Templates and batch changes", keywords: "bibliothèque configuration switches ports vlan template batch preset" },
  { id: "wizard", stage: "design", group: "build", icon: "wand", fr: "Assistant de création", en: "Creation wizard", keywords: "template modèle maison école campus entreprise hôtel réseau" },
  { id: "device", stage: "design", group: "build", icon: "settings", fr: "Configurer l’équipement sélectionné", en: "Configure selected device", keywords: "port vlan dhcp ospf nat dns ntp ssid radius vpn interface" },
  { id: "plan", stage: "design", group: "address", icon: "layers", fr: "Plan d’adressage (VLSM)", en: "Address plan (VLSM)", keywords: "ipv4 subnet sous-réseau masque cidr" },
  { id: "ipv6", stage: "design", group: "address", icon: "layers", fr: "Planification IPv6", en: "IPv6 planning", keywords: "prefix préfixe 64 dual stack" },
  { id: "ipam", stage: "design", group: "address", icon: "layers", fr: "Inventaire IP (IPAM)", en: "IP inventory (IPAM)", keywords: "adresse ip sous-réseau" },
  { id: "flow-policies", stage: "design", group: "address", icon: "shield", fr: "Règles et matrice des flux", en: "Policies and traffic matrix", keywords: "acl firewall fortigate dmz nat flux security" },
  { id: "sites", stage: "design", group: "infrastructure", icon: "map", fr: "Sites et liaisons WAN", en: "Sites and WAN links", keywords: "multisite vpn agence site to site" },
  { id: "physical", stage: "design", group: "infrastructure", icon: "server", fr: "Baies et câblage", en: "Racks and cabling", keywords: "rack poe fibre cuivre dac transceiver alimentation" },
  { id: "organize", stage: "design", group: "infrastructure", icon: "layout", fr: "Organiser la topologie", en: "Organize topology", keywords: "layout arranger ranger schéma" },
  { id: "guide", stage: "design", group: "learn", icon: "book", fr: "Guide réseau", en: "Network guide", keywords: "comprendre explication débutant ospf dhcp dns nat vlan vpn" },
  { id: "learning", stage: "design", group: "learn", icon: "wand", fr: "Exercices pratiques", en: "Practice exercises", keywords: "étudiant formation laboratoire cours correction" },
  { id: "security", stage: "verify", group: "checks", icon: "shield", fr: "Sécurité et CVE", en: "Security and CVEs", keywords: "audit vulnérabilité erreur cve diagnostic" },
  { id: "simulation", stage: "verify", group: "checks", icon: "activity", fr: "Simulation de connectivité", en: "Connectivity simulation", keywords: "ping trajet dhcp reachability simulate" },
  { id: "acceptance", stage: "verify", group: "checks", icon: "shield", fr: "Plan de recette et dépendances", en: "Acceptance plan and dependencies", keywords: "matrix test scénario recette flux dns ntp radius snmp dhcp panne policy" },
  { id: "change", stage: "verify", group: "existing", icon: "file", fr: "Comparer une configuration existante", en: "Compare existing configuration", keywords: "modifier rollback retour arrière baseline diff Cisco Fortigate" },
  { id: "monitor", stage: "verify", group: "existing", icon: "activity", fr: "Supervision réseau", en: "Network monitoring", keywords: "snmp monitoring agent" },
  { id: "lab", stage: "verify", group: "existing", icon: "network", fr: "Laboratoires et validation externe", en: "Labs and external validation", keywords: "batfish containerlab lab export" },
  { id: "prepare", stage: "prepare", group: "delivery", icon: "code", fr: "Générer scripts et guides", en: "Generate scripts and guides", keywords: "zip déploiement qualification recette production" },
  { id: "report", stage: "prepare", group: "documents", icon: "file", fr: "Dossier technique PDF", en: "Technical PDF dossier", keywords: "client rapport référence technicien" },
  { id: "diagrams", stage: "prepare", group: "documents", icon: "network", fr: "Schémas L1 / L2 / L3", en: "L1 / L2 / L3 diagrams", keywords: "svg png pdf diagramme topologie" },
  { id: "inventory-export", stage: "prepare", group: "documents", icon: "download", fr: "Inventaire et exports CSV", en: "Inventory and CSV export", keywords: "ports adresses équipements vlan csv inventaire" },
  { id: "materials", stage: "prepare", group: "documents", icon: "layers", fr: "Nomenclature et budget", en: "Bill of materials and budget", keywords: "prix coûts matériel bom" },
  { id: "export", stage: "prepare", group: "documents", icon: "download", fr: "Exporter le projet JSON", en: "Export project JSON", keywords: "sauvegarde backup json" },
  { id: "encrypted-backup", stage: "prepare", group: "documents", icon: "shield", fr: "Sauvegarde chiffrée", en: "Encrypted backup", keywords: "backup cryptographie restaurer AES archive sauvegarde" },
  { id: "new", stage: "design", group: "project", icon: "folder", fr: "Nouveau projet vide", en: "New blank project", keywords: "créer projet" },
  { id: "import", stage: "design", group: "project", icon: "upload", fr: "Importer un projet JSON", en: "Import project JSON", keywords: "ouvrir fichier sauvegarde restore" },
  { id: "manage", stage: "design", group: "project", icon: "folder", fr: "Bibliothèque de projets", en: "Project library", keywords: "dossiers clients archives corbeille restauration versions historique folder archive trash restore history projects" },
  { id: "rename", stage: "design", group: "project", icon: "edit", fr: "Renommer le projet", en: "Rename project", keywords: "nom name title titre" },
  { id: "duplicate", stage: "design", group: "project", icon: "copy", fr: "Dupliquer le projet", en: "Duplicate project", keywords: "copie clone copy version" },
  { id: "delete", stage: "design", group: "project", icon: "trash", fr: "Supprimer le projet", en: "Delete project", keywords: "effacer remove delete supprimer" },
  { id: "netbox", stage: "design", group: "project", icon: "network", fr: "Échange NetBox", en: "NetBox exchange", keywords: "import export netbox dcim api" },
  { id: "cloud", stage: "design", group: "project", icon: "cloud", fr: "Projets cloud", en: "Cloud projects", keywords: "compte sauvegarde synchronisation pro" },
] as const satisfies readonly ({ id: string; stage: Stage; group: ActionGroup; icon: string; fr: string; en: string; keywords: string })[];

export type ActionId = typeof actions[number]["id"];
export type WorkspaceAction = typeof actions[number];
export type ActionAvailability = { disabled?: boolean; hidden?: boolean; reason?: Text };
export type Availability = Partial<Record<ActionId, ActionAvailability>>;

export function actionsForStage(stage: Stage, availability: Availability = {}) {
  return actions.filter(action => action.stage === stage && !availability[action.id]?.hidden && action.group !== "project");
}

function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
}
export function searchActions(query: string, availability: Availability = {}) {
  const tokens = normalize(query).split(/\s+/).filter(Boolean);
  return actions.filter(action => !availability[action.id]?.hidden).map(action => {
    const labels = normalize(action.fr + " " + action.en);
    const haystack = normalize(labels + " " + action.keywords);
    const score = tokens.every(token => haystack.includes(token))
      ? tokens.reduce((sum, token) => sum + (labels.includes(token) ? 2 : 1), 0) : -1;
    return { action, score };
  }).filter(item => item.score >= 0).sort((a, b) => b.score - a.score).map(item => item.action);
}

export const projectActionIds = ["quick", "wizard", "report", "export", "encrypted-backup", "new", "import", "netbox", "cloud", "rename", "duplicate", "delete", "manage"] as const;
export type ProjectActionId = typeof projectActionIds[number];
export function isProjectAction(id: ActionId): id is ProjectActionId {
  return (projectActionIds as readonly ActionId[]).includes(id);
}
export const projectMenuIds: readonly ProjectActionId[] = ["manage", "new", "rename", "duplicate", "import", "export", "encrypted-backup", "netbox", "cloud", "delete"];
