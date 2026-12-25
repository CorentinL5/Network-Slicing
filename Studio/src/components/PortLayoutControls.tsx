import { useState } from "react";
import type { Device } from "../network/model";
import type { Medium, PortProfile } from "../network/physical";
import { canResizePorts, getGenericPortLayout, MAX_GENERIC_PORTS } from "../network/portLayouts";
import { useLanguage } from "../i18n/Language";

export function PortLayoutControls({ device, onResize, mediaProfiles, onMedia }: {
  device: Device;
  onResize: (count: number, uplinks: number, uplinkType: "Gi" | "Te") => void;
  mediaProfiles: PortProfile[];
  onMedia: (port: string, media: Medium[]) => void;
}) {
  const { language } = useLanguage();
  const t = (fr: string, en: string) => language === "en" ? en : fr;
  const layout = getGenericPortLayout(device);
  const [count, setCount] = useState(String(layout?.count ?? device.ports.length));
  const [uplinks, setUplinks] = useState(String(layout?.uplinkCount ?? 0));
  const [uplinkType, setUplinkType] = useState<"Gi" | "Te">(layout?.uplinkType ?? "Gi");
  const [port, setPort] = useState(device.ports[0]?.name ?? "");
  const selectedPort = device.ports.find(item => item.name === port)?.name ?? device.ports[0]?.name ?? "";
  const profile = mediaProfiles.find(item => item.port === selectedPort);
  const [error, setError] = useState("");
  const canResize = canResizePorts(device);
  const ciscoSwitch = device.vendor === "cisco" && device.kind === "switch" && canResize;
  const targetCount = Number(count), targetUplinks = ciscoSwitch ? Number(uplinks) : 0;
  const valid = Number.isInteger(targetCount) && targetCount >= 1 && Number.isInteger(targetUplinks) &&
    targetUplinks >= 0 && targetUplinks <= 8 && targetCount + targetUplinks <= MAX_GENERIC_PORTS;
  const options: { value: string; label: string }[] = [
    { value: "", label: t("Non renseigné", "Unspecified") },
    { value: "copper", label: t("Cuivre (RJ45)", "Copper (RJ45)") },
    { value: "fiber", label: t("Fibre (SFP / SFP+)", "Fiber (SFP / SFP+)") },
    { value: "dac", label: "DAC" },
    { value: "copper,fiber", label: t("Cuivre / fibre", "Copper / fiber") },
    { value: "copper,dac", label: t("Cuivre / DAC", "Copper / DAC") },
    { value: "fiber,dac", label: t("Fibre / DAC", "Fiber / DAC") },
    { value: "copper,fiber,dac", label: t("Cuivre / fibre / DAC", "Copper / fiber / DAC") },
  ];
  const declared = ["copper", "fiber", "dac"].filter(medium => profile?.media.includes(medium as Medium)).join(",");
  return <section className="settings-card port-layout-panel">
    <h3>{t("Matériel et ports", "Hardware and ports")}</h3>
    <p>{device.ports.length} {t("ports physiques déclarés", "declared physical ports")}</p>
    {canResize ? <>
      <p className="muted">{t("Dimensionnez ce profil générique. Les ports conservés gardent leurs réglages. Vérifiez les noms d’interfaces sur le matériel réel.", "Size this generic profile. Retained ports keep their settings. Check interface names on actual hardware.")}</p>
      <div className="settings-grid">
        <label>{ciscoSwitch ? t("Nombre de ports principaux", "Main port count") : t("Nombre de ports", "Port count")}
          <input type="number" min={1} max={MAX_GENERIC_PORTS} value={count} onChange={event => { setCount(event.target.value); setError(""); }}/>
        </label>
        {ciscoSwitch && <>
          <label>{t("Ports montants supplémentaires", "Additional uplink ports")}
            <input type="number" min={0} max={8} value={uplinks} onChange={event => { setUplinks(event.target.value); setError(""); }}/>
          </label>
          <label>{t("Type d’interface des ports montants", "Uplink interface type")}
            <select value={uplinkType} onChange={event => { setUplinkType(event.target.value as "Gi" | "Te"); setError(""); }}>
              <option value="Gi">GigabitEthernet</option><option value="Te">TenGigabitEthernet</option>
            </select>
          </label>
        </>}
      </div>
      <button className="secondary" disabled={!valid} onClick={() => {
        try { onResize(targetCount, targetUplinks, uplinkType); setError(""); }
        catch (err) { setError((err as Error).message); }
      }}>{t("Appliquer le nombre de ports", "Apply port count")}</button>
    </> : <p className="muted">{t("Le profil sélectionné utilise une disposition de ports fixe. Choisissez un équipement générique pour définir librement sa capacité.", "The selected profile uses a fixed port layout. Choose a generic device to customize capacity.")}</p>}
    {selectedPort && <div className="settings-grid">
      <label>{t("Interface", "Interface")}
        <select value={selectedPort} onChange={event => { setPort(event.target.value); setError(""); }}>
          {device.ports.map(item => <option key={item.name}>{item.name}</option>)}
        </select>
      </label>
      <label>{t("Support physique déclaré", "Declared physical medium")}
        <select value={declared} onChange={event => {
          try { onMedia(selectedPort, event.target.value ? event.target.value.split(",") as Medium[] : []); setError(""); }
          catch (err) { setError((err as Error).message); }
        }}>{options.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select>
      </label>
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
}
