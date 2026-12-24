import { useState } from "react";
import { Plus, Cable, MapPin, X } from "lucide-react";
import { sitesOf, siteFor } from "../network/audit";
import { type Topology, type SiteLink } from "../network/projects";
export function SiteManager({
  topology,
  change,
}: {
  topology: Topology;
  change: (next: Topology) => void;
}) {
  const sites = sitesOf(topology),
    links = topology.siteLinks ?? [],
    gateways = topology.nodes.filter((n) =>
      ["router", "firewall"].includes(n.data.kind),
    ),
    [source, setSource] = useState(""),
    [target, setTarget] = useState(""),
    [transport, setTransport] = useState<SiteLink["transport"]>("vpn"),
    [error, setError] = useState("");
  function addSite() {
    let index = sites.length + 1;
    while (sites.some((s) => s.id === `site-${index}`)) index++;
    change({
      ...topology,
      sites: [
        ...sites,
        {
          id: `site-${index}`,
          name: `Site ${index}`,
          network: `10.${index}.0.0`,
          prefix: 16,
        },
      ],
      siteLinks: links,
    });
  }
  function addLink() {
    const a = gateways.find((n) => n.id === source),
      b = gateways.find((n) => n.id === target);
    if (
      !a ||
      !b ||
      siteFor(topology, a.data).id === siteFor(topology, b.data).id
    ) {
      setError(
        "Choisissez deux passerelles appartenant à des sites différents.",
      );
      return;
    }
    if (
      links.some(
        (l) =>
          (l.source === a.id && l.target === b.id) ||
          (l.source === b.id && l.target === a.id),
      )
    ) {
      setError("Une liaison logique existe déjà.");
      return;
    }
    change({
      ...topology,
      sites,
      siteLinks: [
        ...links,
        { id: crypto.randomUUID(), source: a.id, target: b.id, transport },
      ],
    });
    setError("");
  }
  return (
    <div className="site-manager">
      <div className="guide-note">
        <strong>Qu’est-ce qu’un site ?</strong>
        <p>
          Un site représente un bâtiment, une agence ou un réseau local. Chaque
          site reçoit sa propre plage d’adresses. Les passerelles peuvent être
          reliées par un réseau WAN, Internet ou un VPN. Les liens logiques ne
          remplacent pas le câblage physique et ne simulent pas le tunnel
          chiffré.
        </p>
      </div>
      <div className="site-cards">
        {sites.map((s) => (
          <article className="settings-card" key={s.id}>
            <div className="card-title">
              <MapPin size={16} /> <strong>{s.name}</strong>
              <small>
                {
                  topology.nodes.filter(
                    (n) => siteFor(topology, n.data).id === s.id,
                  ).length
                }{" "}
                équipements
              </small>
            </div>
            <label>
              Nom du site
              <input
                value={s.name}
                onChange={(e) => {
                  if (e.target.value.trim())
                    change({
                      ...topology,
                      sites: sites.map((site) =>
                        site.id === s.id
                          ? { ...site, name: e.target.value }
                          : site,
                      ),
                      siteLinks: links,
                    });
                }}
              />
            </label>
            <div className="field-pair">
              <label>
                Réseau prévu
                <input
                  value={s.network}
                  onChange={(e) =>
                    change({
                      ...topology,
                      sites: sites.map((site) =>
                        site.id === s.id
                          ? { ...site, network: e.target.value }
                          : site,
                      ),
                      siteLinks: links,
                    })
                  }
                  placeholder="10.2.0.0"
                />
              </label>
              <label>
                CIDR
                <input
                  type="number"
                  min={0}
                  max={32}
                  value={s.prefix}
                  onChange={(e) => {
                    const prefix = Number(e.target.value);
                    if (prefix >= 0 && prefix <= 32)
                      change({
                        ...topology,
                        sites: sites.map((site) =>
                          site.id === s.id ? { ...site, prefix } : site,
                        ),
                        siteLinks: links,
                      });
                  }}
                />
              </label>
            </div>
          </article>
        ))}
      </div>
      <button className="secondary" onClick={addSite}>
        <Plus size={16} />
        Ajouter un site
      </button>
      <h3 className="section-title">Liaisons intersites</h3>
      {links.map((l) => (
        <div className="site-link" key={l.id}>
          <Cable size={17} />
          <span>
            {topology.nodes.find((n) => n.id === l.source)?.data.hostname} ↔{" "}
            {topology.nodes.find((n) => n.id === l.target)?.data.hostname} ·{" "}
            {l.transport.toUpperCase()}
          </span>
          <button
            className="icon-button"
            aria-label="Supprimer liaison intersite"
            onClick={() =>
              change({
                ...topology,
                sites,
                siteLinks: links.filter((x) => x.id !== l.id),
              })
            }
          >
            <X size={16} />
          </button>
        </div>
      ))}
      <div className="settings-grid">
        <label>
          Passerelle source
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">Sélectionner</option>
            {gateways.map((n) => (
              <option key={n.id} value={n.id}>
                {n.data.hostname} ({siteFor(topology, n.data).name})
              </option>
            ))}
          </select>
        </label>
        <label>
          Passerelle distante
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Sélectionner</option>
            {gateways.map((n) => (
              <option key={n.id} value={n.id}>
                {n.data.hostname} ({siteFor(topology, n.data).name})
              </option>
            ))}
          </select>
        </label>
        <label>
          Type de liaison
          <select
            value={transport}
            onChange={(e) =>
              setTransport(e.target.value as SiteLink["transport"])
            }
          >
            <option value="vpn">VPN site à site</option>
            <option value="wan">WAN privé</option>
            <option value="internet">Internet</option>
          </select>
        </label>
      </div>
      <button className="primary" onClick={addLink}>
        <Cable size={16} />
        Relier les sites
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
