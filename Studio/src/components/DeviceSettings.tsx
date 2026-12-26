import { useLanguage } from "../i18n/Language";
import { useState } from "react";
import { Plus, X } from "lucide-react";
import type { AccessList, Address, Device, Port } from "../network/model";
import { ipv4ToNumber, numberToIpv4 } from "../network/model";
import type { PlannedSubnet } from "../network/projects";
import { poolForNetwork } from "../network/simulation";
import { ServerSettings } from "./ServerSettings";
import { FortiGateSettings } from "./FortiGateSettings";
import { NetworkServicesSettings } from "./NetworkServicesSettings";
import { vendors } from "../vendors";

function Text({
  label,
  value,
  change,
  placeholder,
}: {
  label: string;
  value: string;
  change: (value: string) => void;
  placeholder?: string;
}) {
  const { t } = useLanguage();
  return (
    <label>
      {t(label)}
      <input
        value={value}
        onChange={(event) => change(event.target.value)}
        placeholder={placeholder ? t(placeholder) : undefined}
      />
    </label>
  );
}
function Num({
  label,
  value,
  change,
  min = 0,
  max = 32,
}: {
  label: string;
  value: number;
  change: (value: number) => void;
  min?: number;
  max?: number;
}) {
  const { t } = useLanguage();
  return (
    <label>
      {t(label)}
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isInteger(n) && n >= min && n <= max) change(n);
        }}
      />
    </label>
  );
}
function Check({
  label,
  value,
  change,
}: {
  label: string;
  value: boolean;
  change: (value: boolean) => void;
}) {
  const { t } = useLanguage();
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => change(e.target.checked)}
      />
      {t(label)}
    </label>
  );
}
function Add({ label, action }: { label: string; action: () => void }) {
  const { t } = useLanguage();
  return (
    <button className="secondary full" onClick={action}>
      <Plus size={15} />
      {t(label)}
    </button>
  );
}
function Remove({ label, action }: { label: string; action: () => void }) {
  const { t } = useLanguage();
  return (
    <button className="icon-button" onClick={action} aria-label={t(label)}>
      <X size={15} />
    </button>
  );
}
function replace<T>(items: T[], index: number, value: T) {
  return items.map((item, i) => (i === index ? value : item));
}
function remove<T>(items: T[], index: number) {
  return items.filter((_, i) => i !== index);
}
function AddressFields({
  label,
  value,
  change,
}: {
  label: string;
  value: Address;
  change: (value: Address) => void;
}) {
  return (
    <div className="field-pair">
      <Text
        label={label}
        value={value.address}
        change={(address) => change({ ...value, address })}
      />
      <Num
        label="CIDR"
        value={value.prefix}
        change={(prefix) => change({ ...value, prefix })}
      />
    </div>
  );
}
export type DeviceSection = "general" | "interfaces" | "services" | "advanced" | "all";
export type DeviceTechnology = "ospf" | "nat" | "dhcp" | "acl" | "vlan" | "wifi" | "stp" | "etherchannel" | "ntp" | "snmp" | "bgp" | "vrrp";

export function DeviceSettings({
  device,
  plan,
  occupied,
  change,
  section = "all",
  initialPort,
}: {
  device: Device;
  plan: PlannedSubnet[];
  occupied: string[];
  change: (patch: Partial<Device>) => void;
  section?: DeviceSection;
  initialPort?: string;
}) {
  const { t } = useLanguage();
  const [portName, setPortName] = useState(() => initialPort ?? device.ports[0]?.name ?? "");
  const portIndex = Math.max(0, device.ports.findIndex(item => item.name === portName));
  const [assignmentError, setAssignmentError] = useState("");
  const port = device.ports[portIndex];
  const l2 = device.vendor !== "generic-unmanaged" && (device.kind === "switch" || device.kind === "ap"),
    cisco = device.vendor === "cisco",
    router = cisco && device.kind === "router";
  const server = device.kind === "server" || device.kind === "nas";
  const forti = device.vendor === "fortinet";
  const mikrotik = device.vendor === "mikrotik" && device.kind === "router";
  const routedServices = router || forti;
  const staticRouting = routedServices || device.vendor === "mikrotik" && device.kind === "router";
  const ipv6Routes = device.ipv6Routes ?? [];
  const advanced = cisco && device.kind !== "pc";
  const updatePort = (patch: Partial<Port>) =>
    change({ ports: replace(device.ports, portIndex, { ...port, ...patch }) });
  const vlans = device.vlans,
    routes = device.routes ?? [],
    pools = device.dhcpPools ?? [],
    acls = device.acls ?? [],
    bundles = device.bundles ?? [],
    subs = port?.subinterfaces ?? [];
  const updateAcl = (index: number, acl: AccessList) =>
    change({ acls: replace(acls, index, acl) });
  function assignSubnet(subnet: PlannedSubnet) {
    try {
      let candidate =
        ipv4ToNumber(subnet.first) + (device.kind === "pc" || server ? 1 : 0);
      const last = ipv4ToNumber(subnet.last);
      const used = new Set(occupied);
      while (
        candidate <= last &&
        used.has(numberToIpv4(candidate)) &&
        numberToIpv4(candidate) !== port.address
      )
        candidate++;
      if (candidate > last)
        throw new Error("Le sous-réseau ne dispose plus d’adresse libre.");
      updatePort({
        address: numberToIpv4(candidate),
        prefix: subnet.prefix,
        dhcp: false,
        ...(device.kind === "pc" || server ? { gateway: subnet.first } : {}),
      });
      setAssignmentError("");
    } catch (e) {
      setAssignmentError((e as Error).message);
    }
  }
  return (
    <div className="inspector-content">
      {(section === "general" || section === "all") && <>
      <div className="selected-device">
        <div>
          <strong>{device.hostname}</strong>
          <small>{vendors[device.vendor]?.name ?? device.vendor}</small>
          <small>{device.model ?? device.kind}</small>
        </div>
      </div>
      <Text
        label="Nom d’équipement"
        value={device.hostname}
        change={(hostname) => change({ hostname })}
      />
      </>}
      {(section === "interfaces" || section === "all") && <>
      {l2 && (
        <section data-technology="vlan">
          <h3>{t("VLAN")}</h3>
          <p className="field-help">{t("Séparez les utilisateurs, invités et services en réseaux distincts. Attribuez ensuite les VLAN aux ports.")}</p>
          {vlans.map((v, i) => (
            <div className="vlan-row" key={i}>
              <input
                aria-label={t("Identifiant VLAN")}
                type="number"
                min={2}
                max={4094}
                value={v.id}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  if (
                    id >= 2 &&
                    id <= 4094 &&
                    Number.isInteger(id) &&
                    !vlans.some((x, j) => j !== i && x.id === id)
                  )
                    change({ vlans: replace(vlans, i, { ...v, id }) });
                }}
              />
              <input
                aria-label={t("Nom VLAN")}
                value={v.name}
                onChange={(e) =>
                  change({
                    vlans: replace(vlans, i, { ...v, name: e.target.value }),
                  })
                }
              />
              <Remove
                label="Supprimer VLAN"
                action={() => change({ vlans: remove(vlans, i) })}
              />
            </div>
          ))}
          <Add
            label="Ajouter un VLAN"
            action={() => {
              let id = 10;
              while (vlans.some((v) => v.id === id)) id++;
              if (id <= 4094)
                change({ vlans: [...vlans, { id, name: `VLAN${id}` }] });
            }}
          />
        </section>
      )}
      {device.kind === "ap" && (
        <section data-technology="wifi">
          <h3>{t("Réseaux Wi-Fi")}</h3>
          <p className="field-help">{t("Un SSID est le nom du Wi-Fi. Choisissez un VLAN, une authentification, et isolez les invités.")}</p>
          <Check
            label="Adresse de gestion fixe"
            value={!!device.management}
            change={(enabled) =>
              change({
                management: enabled
                  ? { address: "", prefix: 24, gateway: "" }
                  : undefined,
              })
            }
          />
          {device.management && (
            <>
              <AddressFields
                label="IP de gestion"
                value={device.management}
                change={(value) =>
                  change({ management: { ...device.management!, ...value } })
                }
              />
              <Text
                label="Passerelle de gestion"
                value={device.management.gateway}
                change={(gateway) =>
                  change({ management: { ...device.management!, gateway } })
                }
              />
            </>
          )}
          {(device.ssids ?? []).map((ssid, index) => (
            <div key={index} className="settings-card">
              <div className="card-title">
                SSID {index + 1}
                <Remove
                  label="Supprimer SSID"
                  action={() =>
                    change({ ssids: remove(device.ssids ?? [], index) })
                  }
                />
              </div>
              <Text
                label="Nom SSID"
                value={ssid.name}
                change={(name) =>
                  change({
                    ssids: replace(device.ssids ?? [], index, {
                      ...ssid,
                      name,
                    }),
                  })
                }
              />
              <label>{t("VLAN")}<select
                  value={ssid.vlan}
                  onChange={(e) =>
                    change({
                      ssids: replace(device.ssids ?? [], index, {
                        ...ssid,
                        vlan: Number(e.target.value),
                      }),
                    })
                  }
                >
                  <option value={1}>1 — Default</option>
                  {vlans.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.id} — {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>{t("Sécurité Wi-Fi")}<select
                  value={ssid.security ?? "wpa2-personal"}
                  onChange={(e) =>
                    change({
                      ssids: replace(device.ssids ?? [], index, {
                        ...ssid,
                        security: e.target.value as typeof ssid.security,
                      }),
                    })
                  }
                >
                  <option value="wpa2-personal">{t("WPA2 personnel")}</option>
                  <option value="wpa3-personal">{t("WPA3 personnel")}</option>
                  <option value="wpa2-enterprise">{t("WPA2 entreprise (RADIUS)")}</option>
                  <option value="wpa3-enterprise">{t("WPA3 entreprise (RADIUS)")}</option>
                </select>
              </label>
              {ssid.security?.endsWith("enterprise") && (
                <Text
                  label="Adresse du serveur RADIUS"
                  value={ssid.radius ?? ""}
                  change={(radius) =>
                    change({
                      ssids: replace(device.ssids ?? [], index, {
                        ...ssid,
                        radius,
                      }),
                    })
                  }
                />
              )}
              <Check
                label="Wi-Fi invité isolé"
                value={!!ssid.guest}
                change={(guest) =>
                  change({
                    ssids: replace(device.ssids ?? [], index, {
                      ...ssid,
                      guest,
                    }),
                  })
                }
              />
            </div>
          ))}
          <Add
            label="Ajouter un SSID"
            action={() =>
              change({
                ssids: [
                  ...(device.ssids ?? []),
                  {
                    name: `WiFi${(device.ssids?.length ?? 0) + 1}`,
                    vlan: 1,
                    security: "wpa2-personal",
                  },
                ],
              })
            }
          />
        </section>
      )}
      {port && device.vendor !== "generic-unmanaged" && (
        <section>
          <h3>{t("Interfaces")}</h3>
          <p className="field-help">{t("Chaque port relie un équipement. Configurez son adresse ou son VLAN selon son rôle.")}</p>
          <label>{t("Port")}<select
              data-port-picker
              value={device.ports[portIndex]?.name ?? ""}
              onChange={(e) => setPortName(e.target.value)}
            >
              {device.ports.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {l2 ? (
            <>
              <label>{t("Mode")}<select
                  disabled={device.kind === "ap"}
                  value={port.mode}
                  onChange={(e) =>
                    updatePort({ mode: e.target.value as Port["mode"] })
                  }
                >
                  <option value="access">{t("Access")}</option>
                  <option value="trunk">{t("Trunk")}</option>
                </select>
              </label>
              {port.mode === "access" ? (
                <label>{t("VLAN access")}<select
                    value={port.vlan}
                    onChange={(e) =>
                      updatePort({ vlan: Number(e.target.value) })
                    }
                  >
                    <option value={1}>1 — Default</option>
                    {vlans.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.id} — {v.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <Text
                  label="VLAN autorisés"
                  value={port.allowedVlans}
                  change={(allowedVlans) => updatePort({ allowedVlans })}
                  placeholder="1,10,20"
                />
              )}
              {port.mode === "trunk" &&
                ["cisco", "unifi", "omada", "aruba", "alcatel"].includes(device.vendor) && (
                  <label>{t("VLAN natif (trafic non marqué)")}<select
                      value={port.nativeVlan ?? 1}
                      onChange={(e) =>
                        updatePort({ nativeVlan: Number(e.target.value) })
                      }
                    >
                      <option value={1}>1 — Default</option>
                      {vlans.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.id} — {v.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              {advanced && (
                <Check
                  label="PortFast"
                  value={!!port.portfast}
                  change={(portfast) => updatePort({ portfast })}
                />
              )}
            </>
          ) : (
            <>
              {(router || device.kind === "pc") && (
                <Check
                  label="Adresse automatique (DHCP)"
                  value={!!port.dhcp}
                  change={(dhcp) =>
                    updatePort({ dhcp, address: dhcp ? "" : port.address })
                  }
                />
              )}
              {router && <>
                <Text label="VRF IPv4 (facultative)" value={port.vrf ?? ""} change={vrf => updatePort({ vrf })} placeholder="CLIENT_A" />
                <p className="field-help">{t("Une VRF isole la table de routage. Ce profil accepte les interfaces IPv4 physiques et les routes statiques.")}</p>
                <details>
                  <summary>{t("Annonces IPv6 et DHCPv6")}</summary>
                  <p className="field-help">{t("Les annonces du routeur fournissent la passerelle IPv6. SLAAC configure les adresses. DHCPv6 peut fournir le DNS ou attribuer les adresses.")}</p>
                  <label>{t("Mode IPv6")}<select value={port.ipv6Advertisement?.mode ?? "off"} onChange={event => {
                    const mode = event.target.value;
                    updatePort({ ipv6Advertisement: mode === "off" ? undefined : { mode: mode as "slaac" | "stateless" | "stateful", dns: mode === "slaac" ? undefined : port.ipv6Advertisement?.dns } });
                  }}>
                    <option value="off">{t("Configuration existante")}</option>
                    <option value="slaac">SLAAC</option>
                    <option value="stateless">{t("DHCPv6 sans état")}</option>
                    <option value="stateful">{t("DHCPv6 avec état")}</option>
                  </select></label>
                  {port.ipv6Advertisement && port.ipv6Advertisement.mode !== "slaac" && <Text label="Serveur DNS IPv6" value={port.ipv6Advertisement.dns ?? ""} change={dns => updatePort({ ipv6Advertisement: { ...port.ipv6Advertisement!, dns } })} placeholder="2001:db8::53"/>}
                </details>
              </>}
              {!port.dhcp && (
                <AddressFields
                  label="Adresse IPv4"
                  value={port}
                  change={(value) => updatePort(value)}
                />
              )}
              {plan.length > 0 && !port.dhcp && (
                <label>
                  Attribuer depuis le plan
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value)
                        assignSubnet(plan[Number(e.target.value) - 1]);
                    }}
                  >
                    <option value="">Sélectionner un sous-réseau</option>
                    {plan.map((subnet, index) => (
                      <option key={subnet.network} value={index + 1}>
                        {subnet.name} · {subnet.network}/{subnet.prefix}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {assignmentError && (
                <p className="error" role="alert">
                  {assignmentError}
                </p>
              )}
              {(device.kind === "pc" || server) && (
                <Text
                  label="Passerelle IPv4"
                  value={port.gateway ?? ""}
                  change={(gateway) => updatePort({ gateway })}
                />
              )}
              {(router || device.kind === "pc") && (
                <Text
                  label="Adresse IPv6 (CIDR)"
                  value={port.ipv6 ?? ""}
                  change={(ipv6) => updatePort({ ipv6 })}
                  placeholder="2001:db8::1/64"
                />
              )}
              {device.kind === "pc" && <Text label="Passerelle IPv6" value={port.ipv6Gateway ?? ""} change={ipv6Gateway => updatePort({ ipv6Gateway })} placeholder="2001:db8::1"/>}
              {router && (
                <Text
                  label="Relais DHCP vers le serveur (facultatif)"
                  value={port.dhcpRelay ?? ""}
                  change={(dhcpRelay) => updatePort({ dhcpRelay })}
                  placeholder="10.1.10.5"
                />
              )}
            </>
          )}
          <Check
            label="Interface activée"
            value={port.enabled}
            change={(enabled) => updatePort({ enabled })}
          />
          {forti && (
            <>
              <Check
                label="Participer à OSPF sur cette interface"
                value={port.ospfArea !== undefined}
                change={(enabled) =>
                  updatePort({ ospfArea: enabled ? 0 : undefined })
                }
              />
              {port.ospfArea !== undefined && (
                <Num
                  label="Aire OSPF"
                  value={port.ospfArea}
                  change={(ospfArea) => updatePort({ ospfArea })}
                  max={4294967295}
                />
              )}
            </>
          )}
          {(router || mikrotik) && (
            <>
              <details>
                <summary>Sous-interfaces 802.1Q</summary>
                {subs.map((sub, i) => (
                  <div className="settings-card" key={i}>
                    <div className="card-title">
                      Sous-interface {sub.vlan}
                      <Remove
                        label="Supprimer sous-interface"
                        action={() =>
                          updatePort({ subinterfaces: remove(subs, i) })
                        }
                      />
                    </div>
                    <Num
                      label="VLAN"
                      value={sub.vlan}
                      change={(vlan) =>
                        updatePort({
                          subinterfaces: replace(subs, i, { ...sub, vlan }),
                        })
                      }
                      min={1}
                      max={4094}
                    />
                    <AddressFields
                      label="Adresse IPv4"
                      value={sub}
                      change={(v) =>
                        updatePort({
                          subinterfaces: replace(subs, i, { ...sub, ...v }),
                        })
                      }
                    />
                    <Check
                      label="Active"
                      value={sub.enabled}
                      change={(enabled) =>
                        updatePort({
                          subinterfaces: replace(subs, i, { ...sub, enabled }),
                        })
                      }
                    />
                  </div>
                ))}
                <Add
                  label="Ajouter sous-interface"
                  action={() => {
                    let vlan = 10;
                    while (subs.some((s) => s.vlan === vlan)) vlan++;
                    updatePort({
                      subinterfaces: [
                        ...subs,
                        { vlan, address: "", prefix: 24, enabled: true },
                      ],
                      address: "",
                      dhcp: false,
                    });
                  }}
                />
              </details>
              {router && <details>
                <summary>{t("Options de routage")}</summary>
                <Check
                  label="Participer à OSPF"
                  value={port.ospfArea !== undefined}
                  change={(enabled) =>
                    updatePort({ ospfArea: enabled ? 0 : undefined })
                  }
                />
                {port.ospfArea !== undefined && (
                  <Num
                    label="Aire OSPF"
                    value={port.ospfArea}
                    change={(ospfArea) => updatePort({ ospfArea })}
                    max={4294967295}
                  />
                )}
                <label>{t("ACL entrante")}<select
                    value={port.aclIn ?? ""}
                    onChange={(e) =>
                      updatePort({ aclIn: e.target.value || undefined })
                    }
                  >
                    <option value="">{t("Aucune")}</option>
                    {acls.map((acl, i) => (
                      <option key={i}>{acl.name}</option>
                    ))}
                  </select>
                </label>
                <label>{t("Rôle NAT")}<select
                    value={port.natRole ?? ""}
                    onChange={(e) =>
                      updatePort({
                        natRole: (e.target.value ||
                          undefined) as Port["natRole"],
                      })
                    }
                  >
                    <option value="">{t("Aucun")}</option>
                    <option value="inside">{t("Inside")}</option>
                    <option value="outside">{t("Outside")}</option>
                  </select>
                </label>
              </details>}
            </>
          )}
        </section>
      )}
      </>}
      {(section === "services" || section === "all") && <>
      {(staticRouting || server) && (
        <section>
          <h3>{t("Services réseau")}</h3>
          {staticRouting && (
            <details>
              <summary>Routes statiques ({routes.length})</summary>
              <p className="field-help">{t("Indiquez le réseau distant et l'adresse IP de la passerelle suivante. 0.0.0.0/0 est la route par défaut.")}</p>
              {routes.map((route, i) => (
                <div className="settings-card" key={i}>
                  <div className="card-title">
                    Route {i + 1}
                    <Remove
                      label="Supprimer route"
                      action={() => change({ routes: remove(routes, i) })}
                    />
                  </div>
                  <AddressFields
                    label="Réseau destination"
                    value={{ address: route.network, prefix: route.prefix }}
                    change={(v) =>
                      change({
                        routes: replace(routes, i, {
                          ...route,
                          network: v.address,
                          prefix: v.prefix,
                        }),
                      })
                    }
                  />
                  <Text
                    label="Prochain saut"
                    value={route.nextHop}
                    change={(nextHop) =>
                      change({
                        routes: replace(routes, i, { ...route, nextHop }),
                      })
                    }
                  />
                  {router && <Text label="VRF IPv4 (facultative)" value={route.vrf ?? ""} change={vrf => change({ routes: replace(routes, i, { ...route, vrf }) })} placeholder="CLIENT_A"/>}
                  <label>{t("Distance administrative (facultative)")}<input type="number" min={1} max={254} value={route.distance ?? ""} placeholder={device.vendor === "fortinet" ? "10" : "1"} onChange={event => change({ routes: replace(routes, i, { ...route, distance: event.target.value ? Number(event.target.value) : undefined }) })}/></label>
                </div>
              ))}
              <Add
                label="Ajouter une route"
                action={() =>
                  change({
                    routes: [
                      ...routes,
                      { network: "0.0.0.0", prefix: 0, nextHop: "" },
                    ],
                  })
                }
              />
            </details>
          )}
          {router && <details data-technology="ipv6-routes">
            <summary>{t("Routes statiques IPv6")} ({ipv6Routes.length})</summary>
            <p className="field-help">{t("Le prochain saut IPv6 doit être directement joignable. Utilisez ::/0 pour la route par défaut. Une distance supérieure permet de préparer une route de secours.")}</p>
            {ipv6Routes.map((route, i) => <div className="settings-card" key={i}>
              <div className="card-title">IPv6 {i+1}<Remove label="Supprimer route" action={() => change({ ipv6Routes: remove(ipv6Routes, i) })}/></div>
              <Text label="Préfixe IPv6 destination" value={route.destination} change={destination => change({ ipv6Routes: replace(ipv6Routes, i, { ...route, destination }) })}/>
              <Text label="Prochain saut IPv6" value={route.nextHop} change={nextHop => change({ ipv6Routes: replace(ipv6Routes, i, { ...route, nextHop }) })}/>
              <label>{t("Distance administrative (facultative)")}<input type="number" min={1} max={254} value={route.distance ?? ""} placeholder="1" onChange={event => change({ ipv6Routes: replace(ipv6Routes, i, { ...route, distance: event.target.value ? Number(event.target.value) : undefined }) })}/></label>
            </div>)}
            <Add label="Ajouter une route IPv6" action={() => change({ ipv6Routes: [...ipv6Routes, { destination: "::/0", nextHop: "" }] })}/>
          </details>}
          {(routedServices || mikrotik || server) && <details>
            <summary>DHCP ({pools.length} pools)</summary>
            <p className="field-help">{t("Distribuez automatiquement les adresses. Réservez les adresses fixes des serveurs, de la passerelle et des équipements de gestion hors de la plage.")}</p>
            {pools.map((pool, i) => (
              <div className="settings-card" key={i}>
                <div className="card-title">
                  Pool {i + 1}
                  <Remove
                    label="Supprimer pool"
                    action={() => change({ dhcpPools: remove(pools, i) })}
                  />
                </div>
                <Text
                  label="Nom du pool"
                  value={pool.name}
                  change={(name) =>
                    change({ dhcpPools: replace(pools, i, { ...pool, name }) })
                  }
                />
                <AddressFields
                  label="Réseau"
                  value={pool}
                  change={(v) =>
                    change({ dhcpPools: replace(pools, i, { ...pool, ...v }) })
                  }
                />
                {(["gateway", "first", "last", "dns"] as const).map((field) => (
                  <Text
                    key={field}
                    label={
                      {
                        gateway: "Passerelle",
                        first: "Première IP",
                        last: "Dernière IP",
                        dns: "DNS",
                      }[field]
                    }
                    value={pool[field]}
                    change={(value) =>
                      change({
                        dhcpPools: replace(pools, i, {
                          ...pool,
                          [field]: value,
                        }),
                      })
                    }
                  />
                ))}
              </div>
            ))}
            <Add
              label="Ajouter un pool DHCP"
              action={() =>
                change({
                  dhcpPools: [
                    ...pools,
                    {
                      name: `POOL${pools.length + 1}`,
                      address: "192.168.10.0",
                      prefix: 24,
                      gateway: "192.168.10.1",
                      first: "192.168.10.10",
                      last: "192.168.10.254",
                      dns: "",
                    },
                  ],
                })
              }
            />
            {plan.length > 0 && (
              <label>{t("Créer un pool depuis le plan")}<select
                  value=""
                  onChange={(e) => {
                    if (!e.target.value) return;
                    try {
                      const subnet = plan[Number(e.target.value) - 1];
                      let index = pools.length + 1;
                      while (pools.some((p) => p.name === `POOL${index}`))
                        index++;
                      change({
                        dhcpPools: [
                          ...pools,
                          poolForNetwork(
                            `POOL${index}`,
                            subnet.network,
                            subnet.prefix,
                          ),
                        ],
                      });
                      setAssignmentError("");
                    } catch (error) {
                      setAssignmentError((error as Error).message);
                    }
                  }}
                >
                  <option value="">Sélectionner un sous-réseau</option>
                  {plan.map((subnet, index) => (
                    <option key={subnet.network} value={index + 1}>
                      {subnet.name} · {subnet.network}/{subnet.prefix}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </details>}
          {routedServices && (
            <details data-technology="ospf">
              <summary>{t("OSPF")}</summary>
              <p className="field-help">{t("Les routeurs apprennent automatiquement les réseaux. Activez OSPF et choisissez ensuite les interfaces participantes.")}</p>
              <Check
                label="Activer OSPF"
                value={!!device.ospf}
                change={(enabled) =>
                  change({
                    ospf: enabled
                      ? { process: 1, routerId: "1.1.1.1" }
                      : undefined,
                  })
                }
              />
              {device.ospf && (
                <>
                  <Num
                    label="Processus"
                    value={device.ospf.process}
                    change={(process) =>
                      change({ ospf: { ...device.ospf!, process } })
                    }
                    min={1}
                    max={65535}
                  />
                  <Text
                    label="Router ID"
                    value={device.ospf.routerId}
                    change={(routerId) =>
                      change({ ospf: { ...device.ospf!, routerId } })
                    }
                  />
                </>
              )}
            </details>
          )}
          {router && (
            <>
              <details data-technology="acl">
                <summary>ACL ({acls.length})</summary>
                <p className="field-help">{t("Une ACL autorise ou refuse les paquets en fonction des règles, dans l’ordre défini.")}</p>
                {acls.map((acl, i) => (
                  <div className="settings-card" key={i}>
                    <div className="card-title">
                      ACL {i + 1}
                      <Remove
                        label="Supprimer ACL"
                        action={() => change({ acls: remove(acls, i) })}
                      />
                    </div>
                    <Text
                      label="Nom ACL"
                      value={acl.name}
                      change={(name) => updateAcl(i, { ...acl, name })}
                    />
                    {acl.rules.map((rule, j) => (
                      <div className="settings-card" key={j}>
                        <div className="card-title">
                          Règle {j + 1}
                          <Remove
                            label="Supprimer règle"
                            action={() =>
                              updateAcl(i, {
                                ...acl,
                                rules: remove(acl.rules, j),
                              })
                            }
                          />
                        </div>
                        <label>{t("Action")}<select
                            value={rule.action}
                            onChange={(e) =>
                              updateAcl(i, {
                                ...acl,
                                rules: replace(acl.rules, j, {
                                  ...rule,
                                  action: e.target.value as typeof rule.action,
                                }),
                              })
                            }
                          >
                            <option value="permit">{t("Permit")}</option>
                            <option value="deny">{t("Deny")}</option>
                          </select>
                        </label>
                        <label>{t("Protocole")}<select
                            value={rule.protocol}
                            onChange={(e) =>
                              updateAcl(i, {
                                ...acl,
                                rules: replace(acl.rules, j, {
                                  ...rule,
                                  protocol: e.target
                                    .value as typeof rule.protocol,
                                  destinationPort: ["tcp", "udp"].includes(e.target.value) ? rule.destinationPort : undefined,
                                }),
                              })
                            }
                          >
                            <option value="ip">IP</option>
                            <option value="icmp">ICMP</option>
                            <option value="tcp">TCP</option>
                            <option value="udp">UDP</option>
                          </select>
                        </label>
                        <AddressFields
                          label="Source"
                          value={rule.source}
                          change={(source) =>
                            updateAcl(i, {
                              ...acl,
                              rules: replace(acl.rules, j, { ...rule, source }),
                            })
                          }
                        />
                        <AddressFields
                          label="Destination"
                          value={rule.destination}
                          change={(destination) =>
                            updateAcl(i, {
                              ...acl,
                              rules: replace(acl.rules, j, {
                                ...rule,
                                destination,
                              }),
                            })
                          }
                        />
                        {(["tcp", "udp"].includes(rule.protocol)) && <label>{t("Port destination (facultatif)")}<input type="number" min={1} max={65535} value={rule.destinationPort ?? ""} placeholder={t("Tous les ports")} onChange={event => updateAcl(i, { ...acl, rules: replace(acl.rules, j, { ...rule, destinationPort: event.target.value ? Number(event.target.value) : undefined }) })}/></label>}
                      </div>
                    ))}
                    <Add
                      label="Ajouter une règle"
                      action={() =>
                        updateAcl(i, {
                          ...acl,
                          rules: [
                            ...acl.rules,
                            {
                              action: "permit",
                              protocol: "ip",
                              source: { address: "0.0.0.0", prefix: 0 },
                              destination: { address: "0.0.0.0", prefix: 0 },
                            },
                          ],
                        })
                      }
                    />
                  </div>
                ))}
                <Add
                  label="Ajouter une ACL"
                  action={() =>
                    change({
                      acls: [
                        ...acls,
                        { name: `ACL${acls.length + 1}`, rules: [] },
                      ],
                    })
                  }
                />
              </details>
              <details data-technology="nat">
                <summary>{t("NAT overload")}</summary>
                <p className="field-help">{t("Permet à plusieurs adresses privées de partager l’adresse IP de sortie. Définissez les rôles inside et outside des ports.")}</p>
                <Check
                  label="Activer NAT"
                  value={!!device.nat}
                  change={(enabled) =>
                    change({
                      nat: enabled
                        ? {
                            network: "192.168.10.0",
                            prefix: 24,
                            outside:
                              device.ports[1]?.name ?? device.ports[0].name,
                          }
                        : undefined,
                    })
                  }
                />
                {device.nat && (
                  <>
                    <AddressFields
                      label="Réseau interne"
                      value={{
                        address: device.nat.network,
                        prefix: device.nat.prefix,
                      }}
                      change={(v) =>
                        change({
                          nat: {
                            ...device.nat!,
                            network: v.address,
                            prefix: v.prefix,
                          },
                        })
                      }
                    />
                    <label>{t("Interface externe")}<select
                        value={device.nat.outside}
                        onChange={(e) =>
                          change({
                            nat: { ...device.nat!, outside: e.target.value },
                          })
                        }
                      >
                        {device.ports.map((p) => (
                          <option key={p.name}>{p.name}</option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
              </details>
            </>
          )}
        </section>
      )}
      {forti && <FortiGateSettings device={device} change={change} />}
      {server && <ServerSettings device={device} change={change} />}
      {advanced && <NetworkServicesSettings device={device} change={change} />}
      </>}
      {(section === "advanced" || section === "all") && cisco && l2 && (
        <section>
          <h3>{t("Commutation avancée")}</h3>
          <label data-technology="stp">{t("Spanning Tree")}<select
              value={device.stp ?? ""}
              onChange={(e) =>
                change({ stp: (e.target.value || undefined) as Device["stp"] })
              }
            >
              <option value="">{t("Par défaut")}</option>
              <option value="rapid-pvst">{t("Rapid PVST+")}</option>
              <option value="pvst">{t("PVST+")}</option>
            </select>
          </label>
          <details data-technology="etherchannel">
            <summary>EtherChannel ({bundles.length})</summary>
            {bundles.map((bundle, i) => (
              <div className="settings-card" key={i}>
                <div className="card-title">{t("Groupe LACP")}<Remove
                    label="Supprimer groupe"
                    action={() => change({ bundles: remove(bundles, i) })}
                  />
                </div>
                <Num
                  label="Identifiant"
                  value={bundle.id}
                  change={(id) =>
                    change({ bundles: replace(bundles, i, { ...bundle, id }) })
                  }
                  min={1}
                  max={48}
                />
                {device.ports.map((p) => (
                  <Check
                    key={p.name}
                    label={p.name}
                    value={bundle.ports.includes(p.name)}
                    change={(enabled) =>
                      change({
                        bundles: replace(bundles, i, {
                          ...bundle,
                          ports: enabled
                            ? [...bundle.ports, p.name]
                            : bundle.ports.filter((name) => name !== p.name),
                        }),
                      })
                    }
                  />
                ))}
              </div>
            ))}
            <Add
              label="Ajouter EtherChannel"
              action={() =>
                change({
                  bundles: [...bundles, { id: bundles.length + 1, ports: [] }],
                })
              }
            />
          </details>
        </section>
      )}
    </div>
  );
}
