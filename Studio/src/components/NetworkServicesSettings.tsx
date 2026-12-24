import type { Device, ServerServices } from "../network/model";
export function NetworkServicesSettings({
  device,
  change,
}: {
  device: Device;
  change: (patch: Partial<Device>) => void;
}) {
  const s = device.services ?? {},
    update = (patch: Partial<ServerServices>) =>
      change({ services: { ...s, ...patch } });
  const bgp = device.bgp,
    vrrp = device.vrrp ?? [];
  return (
    <section>
      <h3>Supervision et services</h3>
      <details>
        <summary>Horloge NTP</summary>
        <p>
          Synchronisez l’heure pour comparer les journaux de vos équipements.
        </p>
        <label className="check">
          <input
            type="checkbox"
            checked={!!s.ntp}
            onChange={(e) =>
              update({
                ntp: e.target.checked
                  ? { servers: ["192.168.10.5"] }
                  : undefined,
              })
            }
          />{" "}
          Activer NTP
        </label>
        {s.ntp && (
          <>
            <label>
              Serveurs NTP (IPv4)
              <input
                value={s.ntp.servers.join(",")}
                onChange={(e) =>
                  update({
                    ntp: {
                      servers: e.target.value.split(",").map((v) => v.trim()),
                    },
                  })
                }
              />
            </label>
            <small>
              Indiquez les adresses de serveurs de temps de confiance.
            </small>
          </>
        )}
      </details>
      <details>
        <summary>Syslog</summary>
        <p>Centralisez les événements du réseau sur un serveur de journaux.</p>
        <label className="check">
          <input
            type="checkbox"
            checked={!!s.syslog}
            onChange={(e) =>
              update({
                syslog: e.target.checked ? { destination: "" } : undefined,
              })
            }
          />{" "}
          Activer Syslog
        </label>
        {s.syslog && (
          <label>
            Collecteur IPv4
            <input
              value={s.syslog.destination}
              onChange={(e) =>
                update({ syslog: { destination: e.target.value } })
              }
            />
          </label>
        )}
      </details>
      <details>
        <summary>SNMPv3</summary>
        <p>
          Supervisez l’état et le trafic avec authentification et chiffrement.
          Les secrets sont saisis directement dans les équipements.
        </p>
        <label className="check">
          <input
            type="checkbox"
            checked={!!s.snmp}
            onChange={(e) =>
              update({
                snmp: e.target.checked
                  ? { manager: "", username: "monitor" }
                  : undefined,
              })
            }
          />{" "}
          Activer SNMPv3 (authPriv)
        </label>
        {s.snmp && (
          <>
            <label>
              Adresse du superviseur
              <input
                value={s.snmp.manager}
                onChange={(e) =>
                  update({ snmp: { ...s.snmp!, manager: e.target.value } })
                }
              />
            </label>
            <label>
              Utilisateur
              <input
                value={s.snmp.username}
                onChange={(e) =>
                  update({ snmp: { ...s.snmp!, username: e.target.value } })
                }
              />
            </label>
          </>
        )}
      </details>
      {device.vendor === "cisco" && device.kind === "router" && (
        <>
          <details>
            <summary>BGP — échange de routes externes</summary>
            <p>
              Utilisez BGP lorsque deux réseaux autonomes échangent des
              préfixes. Les AS et voisins doivent être fournis par les
              administrateurs des deux réseaux.
            </p>
            <label className="check">
              <input
                type="checkbox"
                checked={!!bgp}
                onChange={(e) =>
                  change({
                    bgp: e.target.checked
                      ? { asn: 64512, neighbors: [], networks: [] }
                      : undefined,
                  })
                }
              />{" "}
              Activer BGP
            </label>
            {bgp && (
              <>
                <label>
                  AS local
                  <input
                    type="number"
                    min={1}
                    max={4294967295}
                    value={bgp.asn}
                    onChange={(e) => {
                      const asn = Number(e.target.value);
                      if (asn >= 1 && asn <= 4294967295)
                        change({ bgp: { ...bgp, asn } });
                    }}
                  />
                </label>
                {bgp.neighbors.map((n, i) => (
                  <div className="settings-card" key={i}>
                    <label>
                      Adresse du voisin
                      <input
                        value={n.address}
                        onChange={(e) =>
                          change({
                            bgp: {
                              ...bgp,
                              neighbors: bgp.neighbors.map((peer, j) =>
                                j === i
                                  ? { ...peer, address: e.target.value }
                                  : peer,
                              ),
                            },
                          })
                        }
                      />
                    </label>
                    <label>
                      AS distant
                      <input
                        type="number"
                        min={1}
                        max={4294967295}
                        value={n.asn}
                        onChange={(e) => {
                          const asn = Number(e.target.value);
                          if (asn >= 1 && asn <= 4294967295)
                            change({
                              bgp: {
                                ...bgp,
                                neighbors: bgp.neighbors.map((peer, j) =>
                                  j === i ? { ...peer, asn } : peer,
                                ),
                              },
                            });
                        }}
                      />
                    </label>
                    <button
                      className="secondary"
                      onClick={() =>
                        change({
                          bgp: {
                            ...bgp,
                            neighbors: bgp.neighbors.filter((_, j) => j !== i),
                          },
                        })
                      }
                    >
                      Supprimer voisin
                    </button>
                  </div>
                ))}
                <button
                  className="secondary"
                  onClick={() =>
                    change({
                      bgp: {
                        ...bgp,
                        neighbors: [
                          ...bgp.neighbors,
                          { address: "", asn: 64513 },
                        ],
                      },
                    })
                  }
                >
                  Ajouter un voisin
                </button>
                {bgp.networks.map((n, i) => (
                  <div className="settings-card" key={i}>
                    <label>
                      Réseau à annoncer
                      <input
                        value={n.address}
                        onChange={(e) =>
                          change({
                            bgp: {
                              ...bgp,
                              networks: bgp.networks.map((network, j) =>
                                j === i
                                  ? { ...network, address: e.target.value }
                                  : network,
                              ),
                            },
                          })
                        }
                      />
                    </label>
                    <label>
                      CIDR
                      <input
                        type="number"
                        min={0}
                        max={32}
                        value={n.prefix}
                        onChange={(e) => {
                          const prefix = Number(e.target.value);
                          if (prefix >= 0 && prefix <= 32)
                            change({
                              bgp: {
                                ...bgp,
                                networks: bgp.networks.map((network, j) =>
                                  j === i ? { ...network, prefix } : network,
                                ),
                              },
                            });
                        }}
                      />
                    </label>
                    <button
                      className="secondary"
                      onClick={() =>
                        change({
                          bgp: {
                            ...bgp,
                            networks: bgp.networks.filter((_, j) => j !== i),
                          },
                        })
                      }
                    >
                      Supprimer réseau
                    </button>
                  </div>
                ))}
                <button
                  className="secondary"
                  onClick={() =>
                    change({
                      bgp: {
                        ...bgp,
                        networks: [
                          ...bgp.networks,
                          { address: "10.0.0.0", prefix: 24 },
                        ],
                      },
                    })
                  }
                >
                  Ajouter un préfixe
                </button>
              </>
            )}
          </details>
          <details>
            <summary>VRRP — passerelle de secours</summary>
            <p>
              Deux routeurs partagent une IP virtuelle. Configurez la même IP et
              le même groupe sur les deux routeurs.
            </p>
            {vrrp.map((v, i) => (
              <div className="settings-card" key={i}>
                <label>
                  Interface
                  <select
                    value={v.interface}
                    onChange={(e) =>
                      change({
                        vrrp: vrrp.map((g, j) =>
                          j === i ? { ...g, interface: e.target.value } : g,
                        ),
                      })
                    }
                  >
                    {device.ports.map((p) => (
                      <option key={p.name}>{p.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Groupe
                  <input
                    type="number"
                    min={1}
                    max={255}
                    value={v.group}
                    onChange={(e) => {
                      const group = Number(e.target.value);
                      if (group >= 1 && group <= 255)
                        change({
                          vrrp: vrrp.map((g, j) =>
                            j === i ? { ...g, group } : g,
                          ),
                        });
                    }}
                  />
                </label>
                <label>
                  IP virtuelle
                  <input
                    value={v.virtualIp}
                    onChange={(e) =>
                      change({
                        vrrp: vrrp.map((g, j) =>
                          j === i ? { ...g, virtualIp: e.target.value } : g,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  Priorité
                  <input
                    type="number"
                    min={1}
                    max={254}
                    value={v.priority}
                    onChange={(e) => {
                      const priority = Number(e.target.value);
                      if (priority >= 1 && priority <= 254)
                        change({
                          vrrp: vrrp.map((g, j) =>
                            j === i ? { ...g, priority } : g,
                          ),
                        });
                    }}
                  />
                </label>
                <button
                  className="secondary"
                  onClick={() =>
                    change({ vrrp: vrrp.filter((_, j) => j !== i) })
                  }
                >
                  Supprimer groupe
                </button>
              </div>
            ))}
            <button
              className="secondary"
              onClick={() =>
                change({
                  vrrp: [
                    ...vrrp,
                    {
                      interface: device.ports[0].name,
                      group: vrrp.length + 1,
                      virtualIp: "",
                      priority: 100,
                    },
                  ],
                })
              }
            >
              Ajouter VRRP
            </button>
          </details>
        </>
      )}
    </section>
  );
}
