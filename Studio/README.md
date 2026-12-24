# Network Studio 0.2

Studio web de conception de réseaux IPv4/IPv6 et de génération de configurations multiconstructeur.

## Démarrage local

Node.js 24 est recommandé.

```sh
npm ci
npm run dev
```

Version publique : [Network Studio](https://corentinl5.github.io/Network-Slicing/Studio/).

## Utilisation

- Créez et nommez plusieurs projets. Importez ou exportez une topologie JSON. Les projets sont sauvegardés dans le navigateur, et les anciens exports restent compatibles.
- Sélectionnez un constructeur et ajoutez un équipement par clic ou glisser-déposer. Reliez deux ports physiques libres. Le bouton Organiser dispose automatiquement les équipements.
- Sélectionnez un équipement et configurez les interfaces, VLAN et services disponibles. Les couleurs des câbles correspondent aux VLAN access. Annulez et rétablissez les modifications de topologie.
- Calculez les sous-réseaux VLSM nommés, enregistrez le plan d’adressage, exportez-le en CSV et attribuez une adresse disponible à une interface IPv4.
- Simulez un ping, inspectez le diagnostic, affichez le chemin et consultez les baux DHCP simulés.
- Générez les configurations, modifiez-les si nécessaire, téléchargez chaque fichier ou l’archive ZIP complète contenant les instructions et le projet JSON.

## Profils et capacités

| Constructeur | Profil de départ | Sortie |
|---|---|---|
| Cisco | Catalyst L2 générique, C9200L-24T-4G, ISR générique, ISR 4331 | CLI IOS / IOS XE |
| Ubiquiti | UniFi Network, switch L2 et AP | Instructions contrôleur |
| Alcatel-Lucent | OmniSwitch AOS 8, switch L2 | CLI |
| TP-Link | Omada, switch L2 et AP | Instructions contrôleur |
| MikroTik | RouterOS 7, routeur IPv4 | CLI |
| Fortinet | FortiOS 7, interfaces de pare-feu IPv4 | CLI |
| Aruba | AOS-CX, switch L2 | CLI |
| Juniper | Junos EX ELS, switch L2 | CLI |
| Poste client | IPv4 statique ou DHCP | Instructions système |

Cisco prend en charge les VLAN access/trunk, les sous-interfaces 802.1Q, les routes statiques, DHCP, OSPF, ACL IPv4 entrantes, NAT overload, IPv6 statique, Rapid PVST+/PVST+ et EtherChannel LACP. Les autres profils prennent en charge leurs opérations de base explicitement documentées. Les profils L2 acceptent VLAN et ports access/trunk. Les AP UniFi et Omada produisent des instructions SSID et VLAN, sans simuler les clients Wi-Fi. Les générateurs rejettent les options non prises en charge.

Les scripts sont destinés aux équipements neufs ou de laboratoire. Vérifiez le matériel, le nombre et le nom des interfaces et la version du système avant application. Aucun accès aux équipements réels n’est effectué depuis le studio. Les profils génériques doivent être adaptés au matériel exact. Les commandes et instructions ont des tests logiciels et des références documentaires, mais n’ont pas été validées sur du matériel physique.

## Simulation

Le moteur simule logiquement la connectivité IPv4, les VLAN access/trunk avec VLAN natif 1, l’adressage, les routes statiques, le DHCP directement connecté, les ACL ICMP et une approximation OSPF intra-aire. Le test vérifie l’aller et le retour. Le moteur ne simule pas les trames réelles, STP, LACP, NAT, les connexions Wi-Fi, les règles de pare-feu propriétaires, IPv6 ou la convergence OSPF multi-aire. Les fonctions de configuration non simulées peuvent tout de même être générées pour Cisco. Un déploiement SSH/API reste une évolution future.

## Architecture

- `src/network/` contient le modèle indépendant du constructeur, VLSM, validation, simulation, gestion des projets et archive de configurations.
- `src/vendors/` contient les profils et les adaptateurs. Chaque adaptateur implémente `VendorAdapter`, déclare ses types d’équipements, peut optionnellement déclarer ses modèles et fournit les méthodes de création et de génération.
- `src/components/DeviceSettings.tsx` contient le panneau de configuration. `src/App.tsx` intègre React Flow, projets, catalogue et dialogues.

## Vérification

```sh
npm test
npm run lint
npm run build
```

GitHub Actions exécute ces trois vérifications avant de publier le site sous `/Network-Slicing/Studio/`. La version JavaScript reste disponible sous `/Network-Slicing/JavaScript/`.

## Références techniques

- [Cisco VLAN IOS XE](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9200/software/release/17-9/configuration_guide/vlan/b_179_vlan_9200_cg.pdf)
- [Cisco DHCP IOS XE](https://www.cisco.com/c/en/us/td/docs/routers/ios/config/17-x/ip-addressing/b-ip-addressing/m_config-dhcp-server-xe.html)
- [Cisco 802.1Q](https://www.cisco.com/c/en/us/td/docs/routers/ios-xe/lan-wan/lan-wan/m_lnsw-conf-vlan-ieee.html)
- [Cisco Catalyst 9200](https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9200-series-switches/nb-06-cat9200-architecture-cte-en.html)
- [UniFi VLAN](https://help.ui.com/hc/en-us/articles/9761080275607-Creating-Virtual-Networks-VLANs)
- [TP-Link Omada Controller](https://www.tp-link.com/us/user-guides/omada-sdn-software-controller/chapter-6-configure-and-monitor-omada-managed-devices.html)
- [OmniSwitch AOS 8](https://www.al-enterprise.com/api/media/file/omniswitch-aos-release-810r4-network-configuration-user-guide-rev-a-en.pdf)
- [MikroTik IP Addressing](https://help.mikrotik.com/docs/spaces/ROS/pages/328247/IP%20Addressing)
- [FortiOS Basic Configuration](https://docs.fortinet.com/document/fortigate/7.4.0/administration-guide/777334/basic-configuration)
- [Aruba AOS-CX L2](https://www.arubanetworks.com/techdocs/AOS-CX/10.10/PDF/l2_bridging_83xx-9300-10000.pdf)
- [Junos ELS bridging](https://www.juniper.net/documentation/us/en/software/junos/multicast-l2/topics/topic-map/bridging-and-vlans.html)
