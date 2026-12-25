import { guideEnglish } from "../i18n/guideEnglish";
import { useLanguage } from "../i18n/Language";
import { useState } from "react";
import type { Device } from "../network/model";
const glossary = [
  {
    name: "Adresse IPv4 et CIDR",
    meaning:
      "Une adresse IP identifie un équipement. Le préfixe CIDR détermine quelles adresses appartiennent au même sous-réseau.",
    example:
      "192.168.10.2/24 : les adresses 192.168.10.1 à 192.168.10.254 peuvent être utilisées par les hôtes.",
    steps:
      "Choisissez un réseau dans le plan VLSM, attribuez une adresse unique et une passerelle si vous devez atteindre d’autres réseaux.",
  },
  {
    name: "VLSM",
    meaning:
      "Découpe une plage d’adresses en sous-réseaux de tailles différentes.",
    example: "Un réseau pour 100 utilisateurs, un autre pour 20 imprimantes.",
    steps:
      "Indiquez le réseau de base et le nombre d’hôtes de chaque groupe. Enregistrez le plan et attribuez les sous-réseaux aux interfaces.",
  },
  {
    name: "VLAN / Access / Trunk",
    meaning:
      "Un VLAN sépare logiquement les équipements sur un même switch. Un port access transporte un VLAN sans étiquette. Un trunk transporte plusieurs VLAN.",
    example: "VLAN 10 utilisateurs, VLAN 20 invités.",
    steps:
      "Créez les VLAN, affectez chaque port client au bon VLAN, puis autorisez les mêmes VLAN sur les trunks aux deux extrémités. Vérifiez le VLAN natif.",
  },
  {
    name: "Passerelle et routage statique",
    meaning:
      "Un routeur transmet les paquets entre des réseaux différents. Une route indique le prochain équipement vers une destination.",
    example: "La passerelle d’un PC 10.1.10.2 est 10.1.10.1.",
    steps:
      "Configurez les interfaces du routeur, ajoutez les routes vers les réseaux distants et vérifiez le trajet retour.",
  },
  {
    name: "OSPF",
    meaning:
      "Les routeurs échangent automatiquement les réseaux qu’ils connaissent.",
    example:
      "Deux routeurs reliés en aire 0 apprennent les sous-réseaux de l’autre.",
    steps:
      "Activez OSPF, attribuez un Router ID unique, puis configurez une même aire sur les interfaces de transit. Vérifiez les voisins et les routes.",
  },
  {
    name: "BGP",
    meaning: "Protocole qui échange des routes entre systèmes autonomes (AS).",
    example:
      "Votre routeur et celui du fournisseur ont deux numéros AS différents.",
    steps:
      "Définissez votre AS, l’adresse et l’AS de chaque voisin, puis les préfixes à annoncer. Vérifiez les politiques de filtrage et les routes annoncées auprès du pair.",
  },
  {
    name: "NAT / PAT",
    meaning:
      "Traduit les adresses IP, souvent pour permettre aux machines privées de sortir sur Internet.",
    example: "Plusieurs PC internes partagent l’adresse publique du pare-feu.",
    steps:
      "Définissez les réseaux internes et l’interface de sortie. Autorisez seulement les flux nécessaires et activez le NAT sur la règle de sortie.",
  },
  {
    name: "Pare-feu, ACL et DMZ",
    meaning:
      "Un pare-feu filtre les flux entre des zones de confiance différentes. Une DMZ isole les serveurs qui doivent communiquer avec Internet.",
    example:
      "Un serveur web en DMZ peut recevoir HTTPS sans donner accès à votre LAN.",
    steps:
      "Créez une zone isolée, attribuez des adresses, puis autorisez explicitement la destination et le service. Le trafic non autorisé doit être refusé.",
  },
  {
    name: "DHCP et relais DHCP",
    meaning:
      "DHCP distribue automatiquement les adresses IP. Un relais transmet les requêtes vers un serveur situé dans un autre sous-réseau.",
    example: "Les PC reçoivent une IP, une passerelle et un DNS au démarrage.",
    steps:
      "Créez une plage réservée aux clients, excluez les adresses fixes, indiquez la passerelle et le DNS. Si le serveur est distant, configurez le relais sur la passerelle.",
  },
  {
    name: "DNS",
    meaning: "Associe les noms de services aux adresses IP.",
    example: "intranet.site.example.test → 10.1.10.5.",
    steps:
      "Créez une zone, ajoutez les enregistrements et les serveurs de transfert. Testez la résolution depuis un poste client.",
  },
  {
    name: "Active Directory",
    meaning:
      "Centralise les identités, groupes et ordinateurs dans un domaine Windows.",
    example: "Les employés utilisent un compte géré par le serveur.",
    steps:
      "Préparez une adresse statique, DNS et une sauvegarde. Installez AD DS, créez un domaine puis rejoignez les postes. Protégez le mot de passe de restauration.",
  },
  {
    name: "RADIUS / 802.1X",
    meaning:
      "Un serveur d’authentification vérifie les utilisateurs ou appareils avant leur accès au réseau.",
    example:
      "Les collaborateurs se connectent au Wi-Fi avec un compte individuel.",
    steps:
      "Installez NPS ou FreeRADIUS, ajoutez les clients autorisés, configurez les certificats adaptés et un secret partagé saisi localement.",
  },
  {
    name: "SSID / WPA2 / WPA3",
    meaning:
      "Le SSID est le nom d’un Wi-Fi. WPA2/WPA3 protègent l’accès au réseau sans fil.",
    example: "Entreprise et Invités sont deux SSID sur deux VLAN.",
    steps:
      "Définissez le SSID, son VLAN, son mode de sécurité et l’isolation des invités. Configurez la borne puis testez l’accès avec un terminal.",
  },
  {
    name: "SNMPv3",
    meaning:
      "Permet à un outil de supervision de lire l’état des équipements et de recevoir des alertes.",
    example: "Un superviseur reçoit les statistiques des ports.",
    steps:
      "Créez un utilisateur authPriv, utilisez des secrets distincts pour authentification et chiffrement et restreignez l’accès au collecteur.",
  },
  {
    name: "NTP / Syslog",
    meaning:
      "NTP synchronise les horloges. Syslog transmet les événements vers un serveur de journaux.",
    example:
      "Les journaux de vos switches et pare-feux utilisent la même heure.",
    steps:
      "Définissez une source de temps et un collecteur autorisé, vérifiez l’accessibilité et la réception des événements.",
  },
  {
    name: "VPN IPsec / WAN",
    meaning:
      "Un WAN relie des réseaux distants. IPsec protège les communications entre sites sur Internet.",
    example: "Le siège et une agence disposent de plages privées distinctes.",
    steps:
      "Définissez les plages locales et distantes, les passerelles, les paramètres IKE compatibles et le secret local. Ajoutez routes et règles des deux côtés.",
  },
  {
    name: "STP / LACP / VRRP",
    meaning:
      "STP évite les boucles entre switches. LACP regroupe des liens. VRRP permet aux routeurs de partager une passerelle virtuelle.",
    example:
      "Un routeur de secours reprend la passerelle si le principal tombe en panne.",
    steps:
      "Utilisez des ports et VLAN cohérents, configurez les deux extrémités et testez le basculement dans un environnement de laboratoire.",
  },
  {
    name: "IPv6",
    meaning:
      "Seconde famille d’adresses réseau, avec un espace d’adressage plus grand.",
    example: "2001:db8:10::1/64 est une adresse de documentation.",
    steps:
      "Définissez le préfixe, configurez les interfaces et vérifiez les routes et le filtrage IPv6.",
  },
  {
    name: "CVE / CVSS / KEV",
    meaning:
      "Une CVE identifie une faiblesse connue. CVSS estime sa gravité. KEV recense les vulnérabilités exploitées connues.",
    example:
      "Une version de firmware peut nécessiter un correctif de sécurité.",
    steps:
      "Identifiez la version exacte, consultez la correspondance NVD, l’avis officiel du constructeur et les correctifs. Un résultat vide ne garantit pas l’absence de faille.",
  },
];
export function TechnologyGuide({ device }: { device?: Device }) {
  const { t, language } = useLanguage();
  const [query, setQuery] = useState("");
  return (
    <div className="technology-guide">
      <div className="guide-note">
        <strong>
          {device
            ? language === "en" ? `Configure ${device.hostname} in a few steps` : `Configurer ${device.hostname} en quelques étapes`
            : t("Comprendre le réseau")}
        </strong>
        <p>
          {device
            ? t("Commencez par le rôle de l’équipement, son adresse et ses ports. Ajoutez uniquement les services nécessaires. Les paramètres détaillés se trouvent dans les onglets de configuration.")
            : t("Chaque fiche explique le rôle, une situation d’utilisation et les premières étapes de configuration.")}
        </p>
      </div>
      <label>{t("Rechercher une technologie")}<input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="NAT, OSPF, DHCP…"
        />
      </label>
      {glossary
        .filter((topic) =>
          `${topic.name} ${topic.meaning} ${guideEnglish[topic.name]?.[0] ?? ""}`.toLowerCase().includes(query.toLowerCase()),
        )
        .map((topic) => (
          <details className="guide-topic" key={topic.name}>
            <summary>{language === "en" ? t(topic.name) : topic.name}</summary>
            <p>{language === "en" ? guideEnglish[topic.name]?.[0] ?? topic.meaning : topic.meaning}</p>
            <p>
              <strong>{t("Exemple.")}</strong> {language === "en" ? guideEnglish[topic.name]?.[1] ?? topic.example : topic.example}
            </p>
            <p>
              <strong>{t("Comment faire.")}</strong> {language === "en" ? guideEnglish[topic.name]?.[2] ?? topic.steps : topic.steps}
            </p>
          </details>
        ))}
    </div>
  );
}
