# Network Studio 0.8.0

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

Sur ordinateur et téléphone, ouvrez le menu Projet en haut à droite pour créer, sélectionner, renommer, dupliquer, supprimer, importer ou exporter un réseau. Les trois étapes Concevoir, Vérifier et Préparer regroupent les actions. Ctrl+K ouvre la recherche des outils et des fonctions réseau. Sur ordinateur, le catalogue peut rester ouvert et permet le glisser-déposer. Les outils sont regroupés par usage, et les paramètres des équipements restent dans des fenêtres contextuelles. Le schéma reste visible pendant la conception.

1. Cliquez sur **Assistant** pour créer une maison, une entreprise, une école, une petite entreprise, un hôtel, un commerce, un campus, un laboratoire ou une infrastructure multisite. Choisissez les services, le nombre d’utilisateurs, le bloc IPv4 privé de départ et les noms de sites. Examinez l’aperçu des sous-réseaux et des équipements. L’assistant construit un exemple complet avec des adresses WAN réservées à la documentation. Remplacez les valeurs WAN par celles de votre opérateur.
2. Ajoutez ou glissez des équipements depuis le catalogue. Reliez deux ports physiques libres sur les représentations de façade. Les couleurs indiquent les VLAN, les liaisons intersites logiques utilisent des traits pointillés.
3. Cliquez sur un équipement. La configuration s’ouvre dans une fenêtre contextuelle avec un mode guidé, un mode compact, un onglet Comprendre et un onglet Vérifier.
4. Cliquez sur **Sites** pour nommer vos sites, définir leurs réseaux et leurs liaisons WAN, Internet ou VPN. Sélectionnez un site pour filtrer la topologie. Les réseaux ne doivent pas se chevaucher.
5. Cliquez sur **VLSM** pour calculer des plages, enregistrer le plan et attribuer des adresses aux interfaces ou aux pools DHCP.
6. Ouvrez **Sécurité** pour diagnostiquer les configurations, rechercher une CVE par produit et version et analyser une configuration ou des sorties de commandes. Le texte importé dans l’analyse locale reste temporaire.
7. Ouvrez **Simuler** pour vérifier logiquement un ping et consulter les baux DHCP. Le diagnostic indique ce qui bloque.
8. Cliquez sur **Vérifier et préparer**. Choisissez **Laboratoire** pour concevoir et tester. Corrigez les erreurs bloquantes, examinez les avertissements et les dépendances. Pour une intervention, renseignez les versions exactes des équipements dans le projet et les références d’essais réussis par modèle.
9. Cliquez sur **Générer scripts et guides**, puis **Préparer le ZIP** et **Télécharger le ZIP**. Le dossier contient les configurations, les guides, l’inventaire, la topologie, le PDF, les contrôles de recette, le plan de câblage, les dépendances, la qualification et le manifeste SHA-256.
10. Pour un réseau déjà installé, ouvrez **Modifier l’existant**, sélectionnez un équipement Cisco IOS/IOS XE et collez sa configuration. Comparez au projet, examinez les écarts et exportez les changements réversibles proposés. Le texte brut reste dans la fenêtre.

Les projets v1/v2 restent importables. Le stockage navigateur conserve les projets v3. Les secrets ne font pas partie des champs de configuration et les clés de secrets connues sont retirées des topologies importées. Après génération, saisissez les secrets directement sur l’équipement ou le serveur. Conservez une copie JSON avant de changer de navigateur.

## Fonctionnalités et profils de départ

| Constructeur / système | Capacités disponibles |
|---|---|
| Cisco IOS / IOS XE | VLAN access/trunk, VLAN natif, sous-interfaces 802.1Q, DHCP et relais, statique, OSPF, BGP, ACL, NAT, IPv6 statique, VRRPv3, STP, LACP, NTP, Syslog, SNMPv3 guidé |
| FortiGate FortiOS 7.4 | Ports IPv4 et rôles LAN/WAN/DMZ/gestion, objets, règles ordonnées avec refus final, NAT source, VIP, DHCP/relais DHCP, routes statiques, OSPF, NTP, Syslog, VPN IPsec et SNMPv3 guidés |
| Windows Server 2022/2025 | Adresses IPv4, DHCP, DNS, forêt AD DS, installation NPS, clients et politique RADIUS guidés, NTP, instructions pour agent SNMPv3 et collecte de journaux |
| Debian Linux / NAS générique | Fragments d’interfaces, DHCP, BIND DNS, FreeRADIUS, Chrony NTP, Net-SNMPv3, rsyslog et partage Samba NAS |
| UniFi et Omada | Switch L2, AP, VLAN natif et marqués, SSID, WPA2/WPA3 personnel ou entreprise, RADIUS et isolation des invités. Instructions pour le contrôleur |
| Aruba, Alcatel-Lucent, Juniper, Huawei VRP, H3C Comware | Profils L2 et CLI VLAN access/trunk |
| MikroTik RouterOS 7 | Adressage et routes IPv4 statiques avec distance administrative |
| Poste client | IPv4 statique ou DHCP, instructions de configuration |

Chaque profil représente un équipement générique ou un modèle documenté (Cisco C9200L-24T-4G et ISR 4331). Les façades sont des illustrations fonctionnelles génériques. Vérifiez le matériel, le nombre et le nom des interfaces et la version du système avant application. Le catalogue ne constitue pas un inventaire exhaustif de tous les modèles et versions.

## Sécurité et CVE

Le centre de sécurité analyse les conflits IPv4, les plages de sites, les services, les liaisons intersites, les règles de pare-feu, la DMZ et les paramètres Wi-Fi. Il identifie également certains réglages à risque dans une configuration collée (Telnet, HTTP administratif, SNMP non protégé, règles trop larges). Ce contrôle local est un ensemble de règles de diagnostic, et non une certification de conformité ou un scan de vulnérabilités de l’équipement.

La recherche CVE utilise l’API **NVD 2.0** en direct, sans clé API, et le dictionnaire CPE. Indiquez une version exacte, sélectionnez le CPE, puis vérifiez les CVE applicables. Les scores CVSS disponibles, références, date de consultation, résultats paginés et indicateurs CISA KEV fournis par NVD sont affichés. L’absence de résultat ne garantit pas la sécurité du matériel. Consultez les avis officiels du constructeur. Les limites de requêtes et pannes du service sont signalées. Les rapports CVE JSON et rapports d’audit Markdown sont exportables.

## Simulation et déploiement

Simulation logique IPv4 : VLAN, sous-réseaux, routes statiques avec distance et basculement de liaison modélisé, DHCP directement joignable, filtrage ICMP/TCP/UDP, OSPF logique intra-aire et inter-aires via le backbone 0, règles FortiGate avec retour stateful. Le planificateur IPv6 vérifie les chemins locaux et le routage statique Cisco avec passerelles de postes. Ce contrôle ne modélise pas les temporisations, métriques OSPF réelles, sessions TCP, écoute des services, NAT, VIP, VPN, BGP, STP/LACP/VRRP, annonces IPv6, DHCPv6 ou relais DHCP. Les résultats restent des vérifications du modèle.

Aucune connexion directe aux appareils n’est effectuée. Les configurations peuvent être exportées pour le laboratoire ou pour une intervention préparée avec des essais déclarés. Les fonctions qui exigent des secrets, un certificat, une décision de sécurité ou un modèle particulier sont guidées dans le document de déploiement. Les scripts Linux contiennent des fragments nommés à appliquer séparément. La qualification sur matériel physique reste à effectuer. Le parcours de mise en service repose sur l’application manuelle des scripts et des guides.

## Architecture

### V7.10 — Fonctions réseau et interopérabilité

- Cisco IOS XE : ACL TCP/UDP avec port destination, routes IPv4 de secours et routes statiques IPv6, vérification de la table IPv6. Les passerelles IPv6 statiques sont configurables sur les postes clients (adresses du même préfixe, sans adresse link-local en passerelle).
- MikroTik RouterOS 7 et FortiGate : routes IPv4 statiques avec distance facultative. Le modèle permet de tester une panne de lien et une route alternative directement joignable.
- Contrôles multiconstructeurs des ports access/trunk, VLAN natif et asymétrie, sous-réseau de liaison, adjacence OSPF, ASN BGP, VRRP, liens parallèles et sélecteurs VPN réciproques. Les diagnostics sont des avertissements lorsque l'état réel ne peut pas être déduit du projet.
- FortiGate : guide IPsec bilatéral, validation des paramètres, procédure SD-WAN guidée pour deux WAN actifs. Les secrets, politiques de tunnel et migration SD-WAN sont réglés par le technicien selon le firmware.
- Simulation logique de flux ICMP/TCP/UDP avec ports et chemin retour, OSPF inter-aires par backbone et routes IPv6 statiques. Les tests de laboratoire et la qualification modèle/firmware restent nécessaires.
- Références officielles : [Cisco IPv6 static routing IOS XE 17](https://www.cisco.com/c/en/us/td/docs/routers/ios-xe/ip-routing/b-ip-routing/m_ip6-route-static-xe.html), [Cisco IPv4 ACL](https://www.cisco.com/c/en/us/td/docs/switches/lan/c9000/security/acls/acls-configuration-guide/access-control-lists.html), [MikroTik IP routing](https://help.mikrotik.com/docs/spaces/ROS/pages/328084/IP%2BRouting), [FortiGate VPN site-à-site](https://docs.fortinet.com/document/fortigate/7.4.10/administration-guide/913287/basic-site-to-site-vpn-with-pre-shared-key), [FortiGate link monitoring and failover](https://docs.fortinet.com/document/fortigate/7.4.3/administration-guide/723056/link-monitoring-and-failover).

### V7.8 — Atelier d’ingénierie

- Thèmes clair et sombre, commandes du plan et sélection contextuelle. Clic pour sélectionner, double-clic pour configurer, clic sur un numéro de port pour accéder directement à ses réglages.
- Sélection multiple, duplication, alignement, espacement, grille et suppression annulable. Les copies conservent les adresses et nécessitent une vérification des conflits.
- Recherche par équipement ou action, configuration en brouillon avec enregistrement explicite et accès rapide aux fonctions compatibles.

### V7.7 — Bibliothèque de projets

- Menu Projet puis Bibliothèque de projets : rechercher, classer par dossier client, archiver et restaurer.
- La suppression place le projet dans la corbeille. La suppression définitive est confirmée depuis la corbeille.
- Les versions locales nommées conservent la topologie et le dossier technique. Restaurer une version ouvre une copie indépendante. L'export JSON inclut le dossier et les versions.
- Les données restent dans le stockage navigateur. Exportez régulièrement vos projets. La gestion cloud de ces fonctions reste à développer.
- [Analyse professionnelle et trajectoire de mise en production](docs/pro-readiness.md).

### V7.4 — Matériel et capacité des équipements

- Nombre de ports personnalisable (jusqu’à 64) dans les profils génériques compatibles, dont les switches L2, les switches non manageables, les routeurs Cisco et les FortiGate génériques. Les noms d’interfaces suivent les conventions du profil et restent à confirmer sur le matériel cible.
- Uplinks Gi ou Te supplémentaires sur Cisco générique (jusqu’à 8, dans la limite de 64 interfaces au total). Les profils de modèles matériels déclarés gardent leur disposition fixe.
- Les câbles et les paramètres des ports conservés restent attachés aux noms d’interface. Les ports reliés, configurés, référencés ou possédant un profil physique ne peuvent pas être supprimés sans préparation.
- Déclaration du support physique RJ45, fibre ou DAC par interface depuis l’éditeur. Les grands switches affichent leurs ports sur plusieurs rangées. La configuration rapide et les modèles personnels prennent en charge ces capacités.

### V7.3 — Productivité pour les interventions courantes

- Configuration rapide d’un switch neuf ou réinitialisé (Cisco, Huawei, H3C, Aruba, Juniper et Alcatel). VLAN, plages de ports access/trunk, aperçu en direct, copie, export, commandes de vérification et création facultative d’un projet.
- Modèles de configuration structurés réutilisables et enregistrés localement. Validation des conflits de ports et des références VLAN.
- Aperçu des configurations et contrôles par équipement, avec blocage des erreurs de conception locales et accès au dossier complet pour les contrôles du réseau.
- Switch générique non manageable 5 ou 8 ports : guide d’installation et pont L2 transparent logique. Vérifier les trames marquées et protections sur le matériel cible.
- [Plan de productivité et critères d’acceptation](docs/productivity-roadmap.md).

### V7.2 — Espace de travail, formation et dossiers clients

- Interface ordinateur et mobile centrée sur la topologie, catalogue repliable sur PC, menus projet et outils classés par usage, sélecteur de câblage et cadrage par site.
- Neuf modèles guidés, dont cinq nouveaux modèles avec réseau spécialisé et segmentation propre : petite entreprise (NAS), hôtel (exploitation), commerce (vente), campus (recherche et VPN multisite) et laboratoire (zone d’essai). Le quatrième port FortiGate est réservé à la zone sectorielle sur ces profils. Une DMZ distincte impose un équipement adapté.
- Exercices VLAN/connectivité, DHCP et filtrage DMZ avec projets distincts, objectifs, contrôles logiques automatiques et corrections.
- Personnalisation des dossiers PDF/ZIP par client, référence, technicien et notes. Les données déclarées sont enregistrées dans le projet et liées à sa révision.
- Inventaires CSV d’équipements, ports, adresses, VLAN, liens, sites, sous-réseaux, baies et accessoires. Téléchargement par fichier ou ZIP et inclusion dans le dossier technique.

### V0.8.0 — Consolidation

Le périmètre fonctionnel reste celui de la V0.7.17. Les changements portent sur la fiabilité et l'usage quotidien.

- Espace de travail centré sur le schéma, navigation Concevoir / Vérifier / Préparer, catalogue compact et menus groupés. Liaisons orthogonales et étiquettes dégagées.
- Interface graphite et cuivre, fenêtres communes, éditeur d'équipement et projet harmonisés sur ordinateur et mobile. Thèmes clair et sombre et contraste des états sémantiques conservés.
- Préparation : sélection du fichier de configuration dans un espace dédié, commandes, guides, candidats et export ZIP existants. Fenêtre native accessible au clavier.
- Persistance : distinction d'une sauvegarde illisible et préservation de ses données brutes ; vérification de la sérialisation avant écriture. Validation du graphe avant envoi cloud.
- Qualification : détails d'essai obligatoires pour toute intervention, y compris les résultats positifs et négatifs et la référence de récupération.

Les essais réels sur matériel et les opérations de préproduction restent des étapes de validation à réaliser dans un environnement autorisé.

### V0.7.17 — Préparation des interventions et lisibilité

- Thème sombre : encadrés d'aide, étapes de l'assistant, résultats, tableaux et formulaires utilisent une palette sémantique cohérente. Les couleurs de statut sont testées pour le contraste du texte.
- Recette : scénario temporaire de 1 à 8 liaisons en panne, résultat de base et résultat du scénario, matrice CSV avec chaque panne isolée et combinée. Les délais de convergence, sessions en cours et tunnels redondants à sélecteurs identiques restent hors modèle.
- Cisco : remplacement réversible d'un relais DHCP unique observé et changement de zone OSPF sur interface routée explicitement configurée. Les cas ambigus restent à traiter manuellement.
- Dossiers clients : échéance, état de suivi, recherche et regroupement, export CSV, PDF et ZIP. Le suivi déclaré ne vaut pas décision de revue.
- Cloud : soumission d'une révision par un propriétaire ou éditeur, décision du propriétaire, historique et export de la demande et décision. La migration 007 est requise.
- Les comptes rendus d'essais v2 lient la révision aux scripts et candidats générés par empreinte SHA-256. Les anciens rapports nécessitent une nouvelle confirmation. La matrice de qualification est intégrée au ZIP.
- Préproduction : contrôles d'échec du fournisseur de facturation et procédure de récupération de comptes. Les essais matériels, audits indépendants et paiements réels restent à réaliser dans un environnement autorisé.

### V0.7.16 — Qualification et revues professionnelles

- Qualification CSV par matériel, firmware et capacités, avec résultats de laboratoire importés et références déclarées par le technicien pour la révision exacte.
- VPN IPsec logique : ACL IPv4 ingress prises en compte sur le WAN routé, IKE, NAT-T et ESP dans les deux sens. Conditions de négociation et délais à tester sur matériel.
- PAT logique TCP/UDP : allocation déterministe de ports pour un groupe de flux de recette dans le même scénario de panne, collisions et épuisement de la plage modélisée. Les algorithmes réels des constructeurs et la traduction des paquets restent à qualifier.
- Cisco : changements ciblés de VLAN natif sur trunk explicitement configuré et d'adresse IPv4 sur port routé, avec retour arrière à partir d'une référence analysée.
- Bibliothèque : regroupement par client et recherche par référence ou technicien. Cloud : décision propriétaire immuable et liée à la révision, visible aux collaborateurs autorisés, export de révision et décision.
- Préproduction : contrôles DNS/TLS/HTTPS/OIDC et Compose explicites, fraîcheur et intégrité des sauvegardes. Overlay Paddle Sandbox optionnel avec clé en secret. La migration 006 est nécessaire pour les approbations.
- Chargement différé OIDC, améliorations de focus clavier et des contrôles mobiles, métriques locales de chargement dans le retour de bêta.

### V0.7.15 — Qualification et bêta professionnelle

- VPN IPv4 logique via réseaux WAN intermédiaires connectés ou statiques, avec contrôle du chemin retour et des pannes. Les chemins ambigus, NAT ou filtrage WAN intermédiaire non modélisés restent inconnus.
- Aruba AOS-CX 10.13 et OmniSwitch AOS 8 : VLAN natifs et tagués, vérification de firmware. UniFi et Omada : guides enrichis de vérification, retour arrière et RADIUS.
- Aperçu d'un équipement : recherche par commande, comparaison ordonnée avant/après, export complet. La comparaison est informative.
- Comptes rendus technicien importables/exportables par révision, date, résultats positifs et négatifs, retour arrière. Le dossier contient les essais déclarés.
- Bêta : formulaire de retour local et mesure du temps. En mode Paddle Sandbox, les nouvelles invitations et la supervision nécessitent un droit Pro vérifié côté serveur. Les installations bêta sans facturation gardent ces outils accessibles.
- Chargement différé des éditeurs et outils avancés. Les ressources restent disponibles hors ligne après installation du cache.
- Préproduction : contrôle des sauvegardes chiffrées et exercice de restauration dans un conteneur PostgreSQL jetable. Le matériel, le VPS et un audit indépendant restent à qualifier.

### V0.7.14 — Réseaux réutilisables, VPN et collaboration

- Bibliothèque locale de topologies et modèles d'agence MikroTik VLAN/DHCP et WAN redondant Cisco avec recette logique de panne.
- FortiGate : intention de trafic IPsec (route, rejet, services et sens), simulation des tunnels à pairs directement reliés et choix du WAN modélisé. Candidat CLI séparé pour routes et règles IPsec, après création vérifiée du tunnel. IKE, temporisations SLA et convergence exigent un laboratoire réel.
- Historique NVD par CPE exact, comparaison de résultats complets et export CSV. Les résultats partiels restent identifiés.
- Cloud : dossier client synchronisé, historique de révisions et journal, invitations à usage unique liées au compte. Préproduction uniquement ; comptes et paiement ne sont pas activés sur GitHub Pages.
- RouterOS 7 : VLAN routés et DHCP local. [Documentation DHCP](https://help.mikrotik.com/docs/spaces/ROS/pages/24805500/DHCP), [documentation VLAN](https://help.mikrotik.com/docs/spaces/ROS/pages/88014957/VLAN).

### V0.7.13 — Qualification, sécurité et collaboration

- Laboratoire : exports Batfish et Containerlab avec manifeste SHA-256, collecteur Python local, import des résultats liés à la révision, intégration des rapports au dossier ZIP. Batfish rapporte l’analyse des fichiers et ses problèmes d’initialisation. Containerlab rapporte l’état des conteneurs. Les essais réels de routage, filtrage et matériel restent nécessaires. Voir [Batfish](https://batfish.readthedocs.io/en/latest/notebooks/linked/getting-started-with-batfish.html) et [Containerlab inspect](https://containerlab.dev/cmd/inspect/).
- WAN : vérification des accès SD-WAN, des sélecteurs VPN réciproques et des chemins IPv4 directs avant/après panne. La simulation conserve les résultats des composants indépendants lorsque les technologies hors périmètre se trouvent ailleurs. La négociation et le plan de données des tunnels restent à qualifier.
- Audit : masquage de règles ACL/FortiGate, accès aux zones sensibles, contrôle logique des ports d’administration usuels, export de couverture CVE par équipement avec distinction entre recherche complète, partielle et non effectuée.
- Sauvegardes de projets chiffrées localement avec AES-256-GCM et une clé dérivée de la phrase secrète (PBKDF2-SHA256, 600 000 itérations). Restauration en copie. Les sauvegardes locales ordinaires restent disponibles et les phrases secrètes ne sont pas conservées.
- Collaboration cloud : rôles propriétaire, éditeur et lecteur, révisions et révocation, migration PostgreSQL 004 avec RLS. Le site public statique fonctionne localement. Un serveur authentifié configuré est requis pour activer le cloud. Les dossiers clients et les résultats de laboratoire restent locaux. Facturation de test inchangée.
- Comparaison de productivité : chronomètre local pour reproduire une tâche manuellement puis dans Studio, erreurs déclarées et export CSV. Aucun gain n’est annoncé sans mesure.

### V0.7.12 — Recette réseau et productivité multisite

- FortiGate : assistant de VPN bilatéral avec sélecteurs réciproques et contrôle de sous-couche directe avant/après panne. La négociation, les routes et politiques du tunnel restent à qualifier. Candidat CLI SD-WAN 7.4 séparé dans le dossier, avec membres et SLA. La migration des règles et routes existantes reste contrôlée manuellement.
- Simulation IPv4 : eBGP entre routeurs Cisco directement interconnectés (maximum 12, annonces de réseaux connectés), VRRP IPv4 à deux routeurs Cisco, LACP logique Cisco et NAT source pour un flux ICMP/TCP/UDP. Les temporisations, la redistribution, iBGP, les collisions PAT et la négociation des tunnels ne sont pas modélisés.
- Plan de recette sauvegardé : flux autorisés ou interdits, scénario de panne, résultats et export CSV. Les résultats indéterminés ne passent pas la recette. Les contrôles logiques déclarés doivent réussir pour un dossier d’intervention.
- Dépendances DNS, NTP, RADIUS et autres services déclarés : contrôle des fournisseurs et des chemins identifiables, export dans le dossier ZIP. Confirmer l’écoute du service sur l’équipement cible.
- Bibliothèque locale d’équipements, création depuis un modèle structuré, modifications groupées de ports multiconstructeurs et duplication de sites avec transposition IPv4 locale, baies et liaisons internes. Revoir les adresses hors plage, IPv6 et VPN sur le nouveau site.
- Comparaison de projets et versions enregistrées, écarts de configuration, candidats de modification et de retour arrière Cisco/FortiGate pour les champs couverts. Les valeurs de référence doivent être confirmées sur les équipements.

### V0.7.11 — Routage, segmentation et préparation WAN

- Cisco IOS XE : VRF Lite sur interfaces physiques IPv4 et routes statiques dédiées. Les réseaux qui se chevauchent, la redistribution et le routage dynamique dans les VRF restent hors périmètre.
- Cisco IOS XE : annonces IPv6, SLAAC, DHCPv6 sans état et avec état sur interface physique /64. La simulation IPv6 utilise toujours des adresses statiques.
- Relais DHCP IPv4 Cisco : estimation de bail avec vérification logique du chemin vers le serveur et du retour. Les configurations de relais FortiGate restent générées, leur échange DHCP est à vérifier en laboratoire.
- Simulation IPv4 : eBGP limité à deux routeurs Cisco directement connectés et à leurs réseaux annoncés, NAT source ICMP simple, trajet retour et décisions de routage. Les ports de transport NAT, VIP, VPN, SD-WAN et la convergence des protocoles exigent des tests séparés.
- FortiGate 7.4 : préparation guidée SD-WAN avec membres, passerelles, priorités et seuils SLA. Le dossier identifie les routes et politiques à migrer. Le VPN IPsec inclut la procédure bilatérale et les contrôles de fuite de trafic lors d'une panne.
- Les nouvelles fonctions apparaissent dans la qualification, les commandes de contrôle et les fenêtres de configuration existantes. Les tests logiciels ne constituent pas une qualification sur matériel cible.

### V7 — Conception internationale et interopérabilité

- Interface avec sélecteur français/anglais, assistant, éditeur et guides pédagogiques traduits. Certains diagnostics dynamiques et documents techniques restent dans leur langue d’origine.
- Application web installable, avec cache hors connexion après chargement du studio. Les services externes (CVE et cloud) exigent une connexion.
- Profils de commutation L2 Huawei VRP et H3C Comware, en plus des constructeurs existants.
- IPv6 : calcul de sous-réseaux /64, inventaire, adresses statiques, détection des doublons et simulation de chemin local par VLAN. Le routage statique Cisco est disponible depuis la V0.7.10.
- Matrice des ACL et des règles FortiGate, création guidée de règles IPv4 ciblées avec contrôle de recouvrement, CSV.
- Schémas L1/L2/L3 avec filtres par site et export SVG, PNG et PDF paysage A4/A3. La vue L3 inclut les liens intersites logiques.
- Nomenclature des équipements, racks, accessoires et câbles déclarés, estimation budgétaire à prix saisis et CSV.
- Revue locale FortiGate : nom d’hôte, état et IPv4 statique d’interface, scripts de modification et de retour ciblés.
- Échange de fichiers NetBox par correspondances explicites et plan API JSON. Voir [le format d'échange](docs/netbox-exchange.md).
- Exports Containerlab et Batfish pour validation externe. Les images virtuelles et correspondances de ports sont fournies par le technicien. Les scripts sont des références à adapter. Les résultats d’analyse externe restent à vérifier.
- Le dossier ZIP inclut les schémas, inventaire IPv6, matrice des flux et nomenclature avec empreintes SHA-256.

La qualification sur matériel cible, les tests effectifs Containerlab/Batfish et l’activation d’une offre Pro hébergée restent à réaliser.

### V6 — Conception, qualification et mise en service

- **Assistant pédagogique** : dimensionnement de 1 à 200 adresses DHCP utilisateurs par site, choix d’un bloc privé /16, noms de sites, aperçu des réseaux et des équipements avant création. Les modèles guidés couvrent jusqu’à cinq sites et des sous-réseaux /24. L’éditeur et VLSM permettent des conceptions personnalisées.
- **Contrôles préalables** : vérification de la topologie, de l’adressage, des profils et des contraintes des adaptateurs. Les erreurs bloquent les exports de configuration. Les avertissements décrivent les vérifications restantes.
- **Dépendances** : ordonnancement par phase suivant les liaisons et les fournisseurs identifiés (passerelles, DHCP, RADIUS). Les références de DNS, NTP, SNMP, Syslog, BGP, OSPF, VPN et contrôleurs sont consignées comme contrôles. Les cycles non résolus bloquent les dossiers d’intervention.
- **Qualification** : matrice par modèle, version et fonctionnalité, distinguant générateur déclaré, procédure guidée et couverture à confirmer. Le mode intervention demande une version connue, des paramètres réels, un essai déclaré réussi par équipement et une référence de preuve. Les modifications manuelles des scripts exigent un nouveau dossier de laboratoire. Les déclarations d’essais sont temporaires dans l’éditeur et incluses dans l’export intervention.
- **Modification Cisco IOS/IOS XE** : comparaison locale et plan de changement limité aux noms d’équipement et de VLAN, à l’état administratif explicite et aux VLAN access/trunk dont l’état initial est connu. Les valeurs inconnues et les autres écarts restent soumis à une revue manuelle. Les commandes et le retour arrière sont proposés dans le guide.
- **Dossier professionnel** : ZIP et PDF liés par l’empreinte SHA-256 de la topologie exportée. Les fichiers DEPLOIEMENT.md, VERIFICATION.md, INVENTAIRE.md, QUALIFICATION.md et INTERVENTION.md documentent les étapes et la récupération. CABLAGE.csv, DEPENDANCES.csv et RECETTE.csv contiennent des tableaux de travail, résultats attendus et champs de preuve. MANIFESTE.json permet de contrôler l’intégrité des fichiers. Les empreintes ne sont pas signées et le studio ne vérifie pas les essais physiques.

Le dossier professionnel est accessible en bêta locale pour qualification et retours des techniciens. L’activation commerciale des fonctionnalités Pro reste à effectuer via le service d’abonnement et les droits côté serveur.

### V5 — Exploitation et infrastructure physique

- **Baies** : élévations par site de 6 à 48U, équipements du projet, panneaux de brassage, onduleurs, étagères et guide-câbles. Les supports cuivre, fibre ou DAC et les budgets PoE sont déclarés manuellement. Les conflits et informations inconnues sont signalés et inclus dans le dossier PDF.
- **Supervision** : import de plusieurs instantanés JSON SNMPv3 du collecteur Go, état des cibles, débits, compteurs d'erreurs et alertes. Les indicateurs ne sont pas assimilés à une preuve de panne électrique. Les rapports locaux restent en mémoire.
- **Sécurité > Collecte locale** : les observations LLDP/CDP des commandes Cisco réussies et complètes proposent des liaisons entre ports identifiés. Chaque liaison doit être approuvée. Les correspondances ambiguës et ports occupés restent à vérifier.
- **Sécurité > Sauvegardes** : historique des manifestes d'archives locales chiffrées. La comparaison Cisco permet d'exporter un plan de modification et de récupération à valider en laboratoire.
- **Cloud** : supervision facultative des projets distants via les agents mTLS enregistrés par l'administrateur. La bêta reste soumise à une inscription et aux droits de projet. La facturation réelle nécessite une qualification séparée.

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
