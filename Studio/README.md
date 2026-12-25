# Network Studio v5 (0.5.0)

Studio web de conception, de configuration et d’audit réseau multiconstructeur, utilisable sur ordinateur et téléphone.

## Démarrage

[Ouvrir Network Studio](https://corentinl5.github.io/Network-Studio/Studio/)

Pour le développement local :

```sh
npm ci
npm run dev
```

Node.js 24 est recommandé.

## Guide pour débutants

1. Cliquez sur **Assistant** pour créer une maison, une entreprise, une école ou une infrastructure multisite. Choisissez les services nécessaires. L’assistant construit un exemple complet avec des plages d’adresses privées et des adresses WAN réservées à la documentation. Remplacez les valeurs WAN par celles de votre opérateur.
2. Ajoutez ou glissez des équipements depuis le catalogue. Reliez deux ports physiques libres sur les représentations de façade. Les couleurs indiquent les VLAN, les liaisons intersites logiques utilisent des traits pointillés.
3. Cliquez sur un équipement. La configuration s’ouvre dans une fenêtre contextuelle avec un mode guidé, un mode avancé, un onglet Comprendre et un onglet Vérifier.
4. Cliquez sur **Sites** pour nommer vos sites, définir leurs réseaux et leurs liaisons WAN, Internet ou VPN. Sélectionnez un site pour filtrer la topologie. Les réseaux ne doivent pas se chevaucher.
5. Cliquez sur **VLSM** pour calculer des plages, enregistrer le plan et attribuer des adresses aux interfaces ou aux pools DHCP.
6. Ouvrez **Sécurité** pour diagnostiquer les configurations, rechercher une CVE par produit et version et analyser une configuration ou des sorties de commandes. Le texte importé dans l’analyse locale reste temporaire.
7. Ouvrez **Simuler** pour vérifier logiquement un ping et consulter les baux DHCP. Le diagnostic indique ce qui bloque.
8. Cliquez sur **Vérifier et préparer**. Corrigez les erreurs bloquantes, examinez les avertissements et l’ordre proposé. Cliquez sur **Générer scripts et guides**. Prévisualisez les fichiers et téléchargez le dossier ZIP. Le fichier DEPLOIEMENT.md décrit les étapes propres à chaque équipement, VERIFICATION.md contient les contrôles à consigner, INVENTAIRE.md recense les équipements et les réseaux, DOSSIER.pdf regroupe la documentation et topologie.json permet de réimporter le projet. MANIFESTE.json associe les fichiers à une empreinte SHA-256 du projet et signale les configurations modifiées manuellement.

Les projets v1/v2 restent importables. Le stockage navigateur conserve les projets v3. Les secrets ne font pas partie des champs de configuration et les clés de secrets connues sont retirées des topologies importées. Après génération, saisissez les secrets directement sur l’équipement ou le serveur. Conservez une copie JSON avant de changer de navigateur.

## Fonctionnalités et profils de départ

| Constructeur / système | Capacités disponibles |
|---|---|
| Cisco IOS / IOS XE | VLAN access/trunk, VLAN natif, sous-interfaces 802.1Q, DHCP et relais, statique, OSPF, BGP, ACL, NAT, IPv6 statique, VRRPv3, STP, LACP, NTP, Syslog, SNMPv3 guidé |
| FortiGate FortiOS 7.4 | Ports IPv4 et rôles LAN/WAN/DMZ/gestion, objets, règles ordonnées avec refus final, NAT source, VIP, DHCP/relais DHCP, routes statiques, OSPF, NTP, Syslog, VPN IPsec et SNMPv3 guidés |
| Windows Server 2022/2025 | Adresses IPv4, DHCP, DNS, forêt AD DS, installation NPS, clients et politique RADIUS guidés, NTP, instructions pour agent SNMPv3 et collecte de journaux |
| Debian Linux / NAS générique | Fragments d’interfaces, DHCP, BIND DNS, FreeRADIUS, Chrony NTP, Net-SNMPv3, rsyslog et partage Samba NAS |
| UniFi et Omada | Switch L2, AP, VLAN natif et marqués, SSID, WPA2/WPA3 personnel ou entreprise, RADIUS et isolation des invités. Instructions pour le contrôleur |
| Aruba, Alcatel-Lucent, Juniper | Profils L2 et CLI VLAN access/trunk |
| MikroTik RouterOS 7 | Profil routeur IPv4 |
| Poste client | IPv4 statique ou DHCP, instructions de configuration |

Chaque profil représente un équipement générique ou un modèle documenté (Cisco C9200L-24T-4G et ISR 4331). Les façades sont des illustrations fonctionnelles génériques. Vérifiez le matériel, le nombre et le nom des interfaces et la version du système avant application. Le catalogue ne constitue pas un inventaire exhaustif de tous les modèles et versions.

## Sécurité et CVE

Le centre de sécurité analyse les conflits IPv4, les plages de sites, les services, les liaisons intersites, les règles de pare-feu, la DMZ et les paramètres Wi-Fi. Il identifie également certains réglages à risque dans une configuration collée (Telnet, HTTP administratif, SNMP non protégé, règles trop larges). Ce contrôle local est un ensemble de règles de diagnostic, et non une certification de conformité ou un scan de vulnérabilités de l’équipement.

La recherche CVE utilise l’API **NVD 2.0** en direct, sans clé API, et le dictionnaire CPE. Indiquez une version exacte, sélectionnez le CPE, puis vérifiez les CVE applicables. Les scores CVSS disponibles, références, date de consultation, résultats paginés et indicateurs CISA KEV fournis par NVD sont affichés. L’absence de résultat ne garantit pas la sécurité du matériel. Consultez les avis officiels du constructeur. Les limites de requêtes et pannes du service sont signalées. Les rapports CVE JSON et rapports d’audit Markdown sont exportables.

## Simulation et déploiement

Simulation logique IPv4 : VLAN, sous-réseaux, routes statiques, DHCP directement joignable, ACL ICMP, OSPF intra-aire approximatif et règles ICMP FortiGate avec retour stateful. La simulation ne reproduit pas l’intégralité des protocoles réels. NAT, VIP, tunnels VPN, routage BGP, convergence multi-aire, IPv6, redondance STP/LACP/VRRP, Wi-Fi et trafic applicatif ne sont pas simulés. Le relais DHCP peut être configuré mais son trafic n’est pas simulé.

Aucune connexion directe aux appareils n’est effectuée. Les configurations sont destinées au laboratoire. Les fonctions qui exigent des secrets, un certificat, une décision de sécurité ou un modèle particulier sont guidées dans le document de déploiement. Les scripts Linux contiennent des fragments nommés à appliquer séparément. La qualification sur matériel physique reste à effectuer. Le parcours de mise en service repose sur l’application manuelle des scripts et des guides.

## Architecture

### V6 en développement — Conception et mise en service

- Contrôle avant génération des incohérences de topologie, de l’adressage, des profils et des contraintes des adaptateurs. Les erreurs bloquent les exports de configuration. Les avertissements décrivent les vérifications restantes.
- Dossier de mise en service par équipement, avec ports à relier, prérequis, ordre proposé, contrôles et récupération. L’ordre par type d’équipement doit être adapté aux dépendances réelles.
- Archive ZIP et PDF liés par l’empreinte SHA-256 de la topologie exportée. Le manifeste permet de contrôler l’intégrité des fichiers du dossier. Les empreintes ne constituent pas une signature ni une qualification du matériel.
- À poursuivre : dépendances explicites, procédures de modification de réseaux existants, parcours de qualification laboratoire/production et critères de couverture constructeur.

### V5 — Exploitation et infrastructure physique

- **Baies** : élévations par site de 6 à 48U, équipements du projet, panneaux de brassage, onduleurs, étagères et guide-câbles. Les supports cuivre, fibre ou DAC et les budgets PoE sont déclarés manuellement. Les conflits et informations inconnues sont signalés et inclus dans le dossier PDF.
- **Supervision** : import de plusieurs instantanés JSON SNMPv3 du collecteur Go, état des cibles, débits, compteurs d'erreurs et alertes. Les indicateurs ne sont pas assimilés à une preuve de panne électrique. Les rapports locaux restent en mémoire.
- **Sécurité > Collecte locale** : les observations LLDP/CDP des commandes Cisco réussies et complètes proposent des liaisons entre ports identifiés. Chaque liaison doit être approuvée. Les correspondances ambiguës et ports occupés restent à vérifier.
- **Sécurité > Sauvegardes** : historique des manifestes d'archives locales chiffrées. La comparaison Cisco permet d'exporter un plan de modification et de récupération à valider en laboratoire.
- **Cloud** : supervision facultative des projets distants via les agents mTLS enregistrés par l'administrateur. La bêta reste soumise à une inscription et aux droits de projet. La facturation réelle et les commandes d'écriture sur les équipements nécessitent une qualification séparée.

### Socle professionnel V4

- **IPAM** : inventaire IPv4 calculé à partir du projet, par site, avec adresses d’interfaces, sous-réseaux, pools DHCP, anomalies et export CSV. Les baux réels et réservations externes doivent être vérifiés sur le réseau.
- **Sécurité > Vérifications** : import local de texte Cisco IOS/IOS XE et comparaison des paramètres explicites (nom, VLAN, mode, état administratif, IPv4). Les lignes hors périmètre et valeurs indéterminées sont signalées. Le texte brut reste temporaire et ne figure pas dans le rapport de comparaison.
- **Équipement > Vérifier** : catalogue de capacités déclarées, distinction entre commande générée et procédure guidée, et compatibilité du profil. La qualification physique reste à effectuer par modèle et version.
- **Simuler** : choix d’une coupure de liaison et comparaison avant/après, sans modification du projet. Les fonctionnalités non couvertes conduisent à un résultat indéterminé lorsque leur effet empêche la simulation.
- **Import/export JSON** : champs autorisés explicitement, validation des structures, limites de taille et de profondeur. Les clés inconnues ne font plus partie du projet sauvegardé. Les formats précédents restent importables.
- **Cisco** : les scripts modifient la configuration courante. L’enregistrement dans la configuration de démarrage est une étape manuelle après les vérifications.
- **Cloud facultatif** : le bouton Cloud apparaît uniquement sur un déploiement HTTPS explicitement configuré avec `VITE_OIDC_AUTHORITY`, `VITE_OIDC_CLIENT_ID` et `VITE_API_BASE_URL=/api`. La connexion OIDC utilise le flux code avec PKCE. Les jetons restent en mémoire. L’import distant crée une copie locale et l’envoi ou la mise à jour nécessite une action explicite. Le serveur refuse les révisions périmées. Voir [Platform](../Platform/README.md).
- **Dossier PDF** : document technique A4 généré localement à partir des sites, équipements, liaisons, adresses, anomalies et vérifications du projet. Les données réelles non collectées restent inconnues.
- **Sécurité > Collecte locale** : lecture du rapport JSON du [collecteur Go](../Agent/README.md), avec statut de chaque commande et sorties SSH. Le rapport est temporaire, non signé et sans synchronisation automatique.

### Feuille de route

Le studio communautaire conserve son fonctionnement local. La plateforme Pro est destinée à des techniciens, administrateurs réseau et prestataires, avec comptes, synchronisation facultative, suivi des révisions, dossiers de mise en service avancés, supervision et sauvegarde. Les services commerciaux seront hébergés sur un VPS distinct. L’offre Pro est prévue à 9,90 €/mois ou 99 €/an, à valider avec les premiers clients. Le prestataire envisagé est [Paddle](https://www.paddle.com/pricing), avec souscriptions et droits vérifiés côté serveur. Les paiements et accès aux équipements réels restent soumis à une qualification séparée.

- `src/network/` : modèle, VLSM, validation, simulation, projets multisites, modèles de création, diagnostic, recherche CVE et archives.
- `src/vendors/` : adaptateurs indépendants et profils matériels, générateurs Cisco/FortiGate/serveurs et autres constructeurs.
- `src/components/` : assistants, formulaires, fenêtres de configuration, glossaire, gestion de sites et centre de sécurité.

## Vérification

```sh
npm test
npm run lint
npm run build
```

GitHub Actions exécute les trois vérifications avant de publier le site sous `/Network-Studio/Studio/`. La version JavaScript historique reste disponible sous `/Network-Studio/JavaScript/`.

## Références officielles

- [Cisco IOS XE VLAN](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9200/software/release/17-9/configuration_guide/vlan/b_179_vlan_9200_cg.pdf), [BGP](https://www.cisco.com/c/en/us/td/docs/routers/ios-xe/ip-routing/b-ip-routing/m_irg-basic-net-0.html), [VRRPv3](https://www.cisco.com/c/en/us/td/docs/routers/ios-xe/network-services/network-services/m_fhrp-vrrpv3-xe.html), [SNMPv3](https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/snmp/configuration/xe-17-x/snmp-xe-17-book.pdf)
- [FortiOS 7.4 DHCP](https://docs.fortinet.com/document/fortigate/7.4.0/cli-reference/59620/config-system-dhcp-server), [SNMPv3](https://docs.fortinet.com/document/fortigate/7.4.0/cli-reference/55620/config-system-snmp-user), [VPN](https://docs.fortinet.com/document/fortigate/7.4.11/administration-guide/806643/vpn-security-policies)
- [Microsoft DHCP](https://learn.microsoft.com/en-us/windows-server/networking/technologies/dhcp/quickstart-install-configure-dhcp-server), [DNS](https://learn.microsoft.com/en-us/powershell/module/dnsserver/add-dnsserverprimaryzone), [AD DS](https://learn.microsoft.com/en-us/powershell/module/addsdeployment/install-addsforest), [NPS/RADIUS](https://learn.microsoft.com/en-us/windows-server/networking/technologies/nps/nps-radius-clients-configure)
- [FreeRADIUS](https://wiki.freeradius.org/config/Clients), [UniFi VLAN](https://help.ui.com/hc/en-us/articles/9761080275607-Creating-Virtual-Networks-VLANs), [Omada Controller](https://www.tp-link.com/us/user-guides/omada-sdn-software-controller/chapter-6-configure-and-monitor-omada-managed-devices.html)
- [NVD CVE API](https://nvd.nist.gov/developers/vulnerabilities), [NVD CPE API](https://nvd.nist.gov/developers/products), [CISA KEV](https://www.cisa.gov/known-exploited-vulnerabilities-catalog)
