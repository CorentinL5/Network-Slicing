import { useMemo, useState } from "react";
import { buildIpamInventory, ipamCsv } from "./network/ipam";
import { sitesOf } from "./network/audit";
import type { Topology } from "./network/projects";
import "./IpamInventory.css";

type View = "addresses" | "subnets" | "pools" | "issues";

const views: { id: View; label: string }[] = [
  { id: "addresses", label: "Adresses" },
  { id: "subnets", label: "Sous-réseaux" },
  { id: "pools", label: "DHCP" },
  { id: "issues", label: "Anomalies" },
];

function downloadCsv(csv: string) {
  const url = URL.createObjectURL(
    new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "inventaire-ipv4.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function IpamInventoryPanel({ topology }: { topology: Topology }) {
  const inventory = useMemo(() => buildIpamInventory(topology), [topology]);
  const [view, setView] = useState<View>("addresses");
  const [siteId, setSiteId] = useState("");
  const sites = sitesOf(topology);
  const visibleSite = sites.some((site) => site.id === siteId) ? siteId : "";
  const includesSite = (entry: { siteId: string | null }) =>
    !visibleSite || entry.siteId === visibleSite;
  const counts: Record<View, number> = {
    addresses: inventory.addresses.filter(includesSite).length,
    subnets: inventory.subnets.filter(includesSite).length,
    pools: inventory.pools.filter(includesSite).length,
    issues: inventory.issues.filter(includesSite).length,
  };
  const headings: Record<View, string[]> = {
    addresses: ["Site", "Équipement", "Interface", "Adresse", "Réseau", "État"],
    subnets: ["Site", "Sous-réseau", "Source", "Nom"],
    pools: ["Site", "Équipement", "Pool", "Réseau", "Plage", "Capacité"],
    issues: ["Site", "Gravité", "Description"],
  };
  const rows: (string | number)[][] =
    view === "addresses"
      ? inventory.addresses
          .filter(includesSite)
          .map((a) => [
            a.site,
            a.device,
            `${a.interface} · ${a.source}`,
            `${a.address}/${a.prefix}`,
            `${a.network}/${a.prefix}`,
            a.enabled ? "Activé" : "Désactivé",
          ])
      : view === "subnets"
        ? inventory.subnets
            .filter(includesSite)
            .map((s) => [
              s.site,
              `${s.network}/${s.prefix}`,
              s.source === "planned" ? "Planifié" : "Interfaces",
              s.name,
            ])
        : view === "pools"
          ? inventory.pools
              .filter(includesSite)
              .map((p) => [
                p.site,
                p.device,
                p.name,
                `${p.network}/${p.prefix}`,
                `${p.first} – ${p.last}`,
                p.capacity,
              ])
          : inventory.issues
              .filter(includesSite)
              .map((i) => [
                i.site,
                i.severity === "error" ? "Erreur" : "Avertissement",
                i.message,
              ]);

  return (
    <section className="ipam-inventory" aria-label="Inventaire IPv4">
      <div className="ipam-toolbar">
        <label>
          Site
          <select
            value={visibleSite}
            onChange={(event) => setSiteId(event.target.value)}
          >
            <option value="">Tous les sites</option>
            {sites.map((site) => (
              <option value={site.id} key={site.id}>
                {site.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => downloadCsv(ipamCsv(inventory))}>
          Exporter tout en CSV
        </button>
      </div>
      <div className="ipam-tabs" aria-label="Vues de l’inventaire">
        {views.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={view === item.id}
            onClick={() => setView(item.id)}
          >
            {item.label} ({counts[item.id]})
          </button>
        ))}
      </div>
      {rows.length ? (
        <div className="ipam-scroll">
          <table>
            <thead>
              <tr>
                {headings[view].map((heading) => (
                  <th key={heading} scope="col">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, column) => (
                    <td key={column}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="ipam-note">Aucun élément dans cette vue.</p>
      )}
      <p className="ipam-note">
        Inventaire calculé depuis le projet. Les baux DHCP actifs, les adresses
        découvertes et les réservations externes restent inconnus. Les doublons
        sont comparés par site. Les chevauchements peuvent être intentionnels.
        Le plan global reçoit un site lorsque son réseau appartient à un seul
        site.
      </p>
    </section>
  );
}

export default IpamInventoryPanel;
