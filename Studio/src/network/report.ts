import { readDossierDetails } from "./dossierDetails.ts";
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import { auditTopology, sitesOf, siteFor } from "./audit.ts";
import { buildIpamInventory } from "./ipam.ts";
import { summarizePhysical } from "./physical.ts";
import { prepareDeployment } from "./configurations.ts";
import { assessDeviceCompatibility } from "../vendors/capabilities.ts";
import { vendors } from "../vendors/index.ts";
import type { Project } from "./projects.ts";
import { projectRevision } from "./revision.ts";
import { coverageLabels, versionLabels, type DossierQualification } from "./qualification.ts";

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 46;
const ink = rgb(0.14, 0.17, 0.18);
const muted = rgb(0.36, 0.43, 0.5);
const blue = rgb(0.66, 0.27, 0.16);

function printable(value: string, font: PDFFont) {
  return [...value.replace(/\s+/g, " ")]
    .map((character) => {
      try {
        font.encodeText(character);
        return character;
      } catch {
        return "?";
      }
    })
    .join("");
}

function wrap(value: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of printable(value, font).split(" ")) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= width) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const character of word) {
      if (font.widthOfTextAtSize(line + character, size) > width) {
        lines.push(line);
        line = "";
      }
      line += character;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Local report based on the saved design. No live checks or credentials are included. */
export async function generateProjectReport(
  project: Project,
  generatedAt = new Date(),
  modifiedFiles: string[] = [],
  qualification?: DossierQualification,
): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const regular = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  document.setTitle(printable(`Network Studio — ${project.name}`, bold));
  document.setCreator("Network Studio");
  document.setCreationDate(generatedAt);
  const pages: PDFPage[] = [];
  let page: PDFPage;
  let cursor = 0;
  function newPage() {
    page = document.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pages.push(page);
    page.drawRectangle({
      x: 0,
      y: PAGE_HEIGHT - 8,
      width: PAGE_WIDTH,
      height: 8,
      color: blue,
    });
    page.drawText("NETWORK STUDIO / DOSSIER TECHNIQUE", {
      x: MARGIN,
      y: PAGE_HEIGHT - 37,
      size: 9,
      font: bold,
      color: blue,
    });
    cursor = PAGE_HEIGHT - 66;
  }
  function text(
    value: string,
    options: {
      size?: number;
      font?: PDFFont;
      color?: typeof ink;
      spacing?: number;
    } = {},
  ) {
    const size = options.size ?? 10,
      font = options.font ?? regular;
    for (const line of wrap(value, font, size, PAGE_WIDTH - MARGIN * 2)) {
      if (cursor < MARGIN + size + 8) newPage();
      page.drawText(line, {
        x: MARGIN,
        y: cursor,
        size,
        font,
        color: options.color ?? ink,
      });
      cursor -= size + 4;
    }
    cursor -= options.spacing ?? 3;
  }
  function section(title: string) {
    if (cursor < 120) newPage();
    cursor -= 9;
    text(title, { size: 14, font: bold, color: blue, spacing: 7 });
  }
  function limited<T>(items: T[], max: number, render: (item: T) => void) {
    items.slice(0, max).forEach(render);
    if (items.length > max)
      text(
        `${items.length - max} éléments supplémentaires. Consultez l'export JSON ou CSV du projet.`,
        { color: muted },
      );
  }
  newPage();
  text(project.name, { size: 25, font: bold });
  text(
    `Généré le ${generatedAt.toISOString().slice(0, 10)} (UTC) · État souhaité du réseau`,
    { color: muted, spacing: 10 },
  );
  text(`Révision SHA-256 du projet : ${await projectRevision(project)}`, { color: muted });
  const dossier = readDossierDetails(project.dossier);
  if (dossier) {
    section("Informations du client");
    if (dossier.client) text(`Client : ${dossier.client}`);
    if (dossier.reference) text(`Référence : ${dossier.reference}`);
    if (dossier.technician) text(`Technicien : ${dossier.technician}`);
    if (dossier.dueDate) text(`Échéance : ${dossier.dueDate}`);
    if (dossier.stage) text(`État déclaré : ${{ planned: "Planifié", design: "Conception", review: "En revue", intervention: "Intervention", completed: "Terminé" }[dossier.stage] ?? dossier.stage}`);
    if (dossier.scope) {
      text("Périmètre et notes", { font: bold });
      for (const line of dossier.scope.split(/\r?\n/)) text(line);
    }
    text("Informations déclarées dans le projet par son auteur.", { color: muted });
  }
  if (qualification)
    text(qualification.mode === "intervention" ? "Dossier d’intervention — essais déclarés par le technicien." : "Dossier de laboratoire — essais à consigner.", { font: bold });
  if (modifiedFiles.length)
    text(`Fichiers modifiés manuellement, à revalider en laboratoire : ${modifiedFiles.join(", ")}`, { font: bold });
  const { topology } = project;
  const count = (number: number, singular: string, plural: string) =>
    `${number} ${number === 1 ? singular : plural}`;
  text(
    `${count(topology.nodes.length, "équipement", "équipements")}  /  ${count(topology.edges.length, "liaison physique", "liaisons physiques")}  /  ${count(sitesOf(topology).length, "site", "sites")}`,
    { size: 12, font: bold },
  );
  text(
    "Ce document décrit les données du projet. Les configurations et les risques doivent être vérifiés sur les appareils réels. Les éventuels essais matériels sont des déclarations du technicien et doivent être confirmés lors de la recette.",
    { color: muted },
  );
  section("1. Sites et équipements");
  limited(sitesOf(topology), 100, (site) =>
    text(
      `${site.name} — ${site.network ? `${site.network}/${site.prefix}` : "réseau non défini"}`,
      { font: bold },
    ),
  );
  limited(topology.nodes, 500, ({ data }) => {
    const assessment = assessDeviceCompatibility(data, vendors);
    text(
      `${data.hostname} · ${siteFor(topology, data).name} · ${data.model ?? data.vendor} · ${data.firmware || "version inconnue"}`,
      { font: bold },
    );
    text(
      `${count(data.ports.length, "interface", "interfaces")} · Profil ${{ declared: "déclaré", generic: "générique", unknown: "non identifié", unsupported: "hors périmètre" }[assessment.status]}.`,
    );
  });
  section("2. Liaisons physiques");
  const names = new Map(
    topology.nodes.map((node) => [node.id, node.data.hostname]),
  );
  limited(topology.edges, 1000, (edge) =>
    text(
      `${names.get(edge.source) ?? edge.source} (${edge.sourceHandle ?? "interface inconnue"}) — ${names.get(edge.target) ?? edge.target} (${edge.targetHandle ?? "interface inconnue"})`,
    ),
  );
  if (!topology.edges.length) text("Aucune liaison dans le projet.");
  section("3. Inventaire IPv4 et DHCP");
  const ipam = buildIpamInventory(topology);
  limited(ipam.subnets, 500, (subnet) =>
    text(
      `${subnet.site} · ${subnet.network}/${subnet.prefix} · ${subnet.source === "planned" ? `Planifié · ${subnet.name}` : "Interfaces"}`,
    ),
  );
  limited(ipam.addresses, 1000, (address) =>
    text(
      `${address.device} / ${address.interface} — ${address.address}/${address.prefix} (${address.site}, ${address.enabled ? "actif" : "désactivé"})`,
    ),
  );
  limited(ipam.pools, 200, (pool) =>
    text(
      `${pool.device} / ${pool.name} — ${pool.first} à ${pool.last}, ${pool.capacity} adresses`,
    ),
  );
  section("4. Points à vérifier");
  const findings = auditTopology(topology);
  if (!findings.length && !ipam.issues.length)
    text("Aucune anomalie identifiée par les contrôles exécutés.");
  limited(findings, 250, (finding) =>
    text(
      `${finding.severity.toUpperCase()} · ${finding.device ? `${finding.device} · ` : ""}${finding.title} — ${finding.explanation}`,
    ),
  );
  limited(ipam.issues, 250, (issue) =>
    text(
      `${issue.severity === "error" ? "ERREUR" : "AVERTISSEMENT"} · ${issue.site} — ${issue.message}`,
    ),
  );
  section("5. Préparation et ordre de mise en service");
  const preparation = prepareDeployment(topology);
  const blockers = preparation.findings.filter((issue) => issue.severity === "error");
  text(blockers.length ? `Génération bloquée : ${blockers.length} erreurs à corriger.` : "Configurations générables, à qualifier sur le matériel réel.", { font: bold });
  limited(blockers, 250, (issue) => text(issue.message));
  limited(preparation.devices, 100, (entry) => {
    text(`Phase ${entry.stage ?? "à arbitrer"} · ${entry.device.hostname} — ${entry.site} · ${entry.configuration?.filename ?? "Génération impossible"}`, { font: bold });
    entry.dependencies.forEach((dependency) =>
      text(`${dependency.phase === "configuration" ? "Avant configuration" : "Avant validation"} : ${dependency.reason} — ${dependency.target}${dependency.provider ? "" : " (externe ou à identifier)"}`),
    );
    entry.prerequisites.forEach((step) => text(step));
    text(entry.configuration?.instructions ?? "Corriger les anomalies avant la génération.");
    entry.checks.forEach((check) => text(check));
    text("En cas d’échec, interrompre les changements et restaurer la sauvegarde selon la procédure du constructeur.");
  });
  text(
    "Avant application : sauvegarder la configuration existante, tester sur un laboratoire et prévoir un accès console. Contrôler la connectivité et les droits d'accès après chaque modification.",
    { font: bold },
  );
  section("6. Qualification par modèle et version");
  limited(preparation.matrix, 500, (entry) => {
    text(`${entry.hostname} · ${entry.model} · ${entry.version || "Version à renseigner"} · ${versionLabels[entry.versionStatus]}`, { font: bold });
    entry.features.forEach((feature) => text(`${feature.label} — ${coverageLabels[feature.mode]}`));
    const proof = qualification?.mode === "intervention" && qualification.evidence &&
      Object.hasOwn(qualification.evidence, entry.id) ? qualification.evidence[entry.id] : undefined;
    text(proof ? `Essai déclaré réussi : ${proof.model} · ${proof.version} · ${proof.reference}` : "Essai matériel à réaliser.");
  });
  if (topology.physical) {
    section("7. Infrastructure physique et PoE");
    const physical = summarizePhysical(topology);
    limited(physical.racks, 100, (rack) =>
      text(`${rack.name} · ${rack.usedU}/${rack.sizeU} U occupées`, {
        font: bold,
      }),
    );
    limited(topology.physical.assets ?? [], 500, (asset) =>
      text(
        `${asset.name} · ${topology.physical!.racks.find((rack) => rack.id === asset.rackId)?.name ?? asset.rackId} · U${asset.bottomU}–${asset.bottomU + asset.heightU - 1}`,
      ),
    );
    limited(physical.power, 500, (power) =>
      text(
        `${names.get(power.nodeId) ?? power.nodeId} · ${power.knownDraw} W déclarés / ${power.budget ?? "budget inconnu"} W${power.complete ? "" : " · bilan incomplet"}`,
      ),
    );
    text(`${physical.uncabledEdges} liaisons sans câble renseigné.`);
    limited(physical.issues, 250, (issue) => text(issue.message));
  }
  pages.forEach((current, index) => {
    current.drawLine({
      start: { x: MARGIN, y: 38 },
      end: { x: PAGE_WIDTH - MARGIN, y: 38 },
      color: rgb(0.82, 0.87, 0.92),
      thickness: 0.6,
    });
    current.drawText(
      `Document de conception · ${index + 1} / ${pages.length}`,
      { x: MARGIN, y: 24, size: 9, font: regular, color: muted },
    );
  });
  return document.save();
}
