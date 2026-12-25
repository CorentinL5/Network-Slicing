import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { useLanguage } from "../i18n/Language";
import { inventoryFiles, inventoryZip } from "../network/inventoryExport";
import type { Topology } from "../network/projects";

export function InventoryExport({ topology }: { topology: Topology }) {
  const { language } = useLanguage();
  const t = (fr: string, en: string) => language === "en" ? en : fr;
  const files = useMemo(() => inventoryFiles(topology), [topology]);
  const [selected, setSelected] = useState("devices.csv");
  function downloadFile(contents: Blob, filename: string) {
    const objectUrl = URL.createObjectURL(contents);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
  function downloadZip() {
    const bytes = inventoryZip(topology);
    downloadFile(new Blob([Uint8Array.from(bytes).buffer], { type: "application/zip" }), "network-inventory.zip");
  }
  const names: Record<string, string> = {
    "devices.csv": t("Équipements", "Devices"),
    "ports.csv": t("Ports", "Ports"),
    "addresses.csv": t("Adresses IPv4 et IPv6", "IPv4 and IPv6 addresses"),
    "vlans.csv": "VLAN",
    "links.csv": t("Liaisons physiques et logiques", "Physical and logical links"),
    "sites.csv": "Sites",
    "subnets.csv": t("Sous-réseaux planifiés", "Planned subnets"),
    "racks.csv": t("Baies", "Racks"),
    "assets.csv": t("Accessoires de baie", "Rack accessories"),
  };
  return <section className="settings-card inventory-export">
    <h3>{t("Inventaire du projet", "Project inventory")}</h3>
    <p>{t("Exportez les données déclarées dans la conception. Les fichiers utilisent des colonnes stables en anglais pour les outils d’inventaire.", "Export the data declared in the design. Files use stable English column names for inventory tools.")}</p>
    <label>{t("Fichier CSV", "CSV file")}
      <select value={selected} onChange={event => setSelected(event.target.value)}>
        {Object.keys(files).map(name => <option key={name} value={name}>{names[name] ?? name} · {name}</option>)}
      </select>
    </label>
    <div className="modal-actions">
      <button className="secondary" onClick={() => downloadFile(new Blob([files[selected]], { type: "text/csv;charset=utf-8" }), selected)}><Download size={16}/> CSV</button>
      <button className="primary" onClick={downloadZip}><Download size={16}/> {t("Télécharger tous les CSV", "Download all CSV files")}</button>
    </div>
  </section>;
}
