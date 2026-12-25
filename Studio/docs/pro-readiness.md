# Network Studio — trajectoire vers un produit professionnel

État du dépôt au 25 décembre 2026, après développement de la V0.7.7. Les objectifs, budgets et tarifs commerciaux ci-dessous sont des hypothèses à valider. Les capacités des équipements dépendent du constructeur, du modèle et du firmware.

## Décision de produit

Concentrer Network Studio sur la préparation de réseaux neufs et de modifications maîtrisées, du plan visuel jusqu'au dossier de mise en service. Le client cible initial est le technicien réseau ou le prestataire informatique qui installe régulièrement des switches, des pare-feu, des points d'accès et des serveurs chez des PME. Les étudiants et les particuliers découvrent le même processus avec des modèles pédagogiques. L'administration continue et la télémétrie peuvent compléter ce parcours, mais elles ne doivent pas retarder la conception et la production des livrables.

L'avantage concurrentiel doit résider dans les données techniques qualifiées, les générateurs déterministes, les scénarios d'essai reproductibles, les règles de vérification, les preuves de fonctionnement et les modèles réutilisables. La valeur augmente avec les modèles validés et les retours des techniciens. Les prompts IA et les commandes textuelles seules ne constituent pas une barrière durable.

### Mesurer le gain concret

| Tâche | Critère cible à mesurer avec des techniciens |
| --- | --- |
| Switch simple neuf | Configuration de 24 ports et 2 VLAN, protection des ports inutilisés, vérification et export en moins de 60 secondes après familiarisation |
| Petite PME | Plan VLAN, DHCP, Wi-Fi invités, DMZ et inventaire cohérents en moins de 20 minutes |
| Modification | Import d'un état existant, changement ciblé, différence lisible, contrôles et plan de retour arrière |
| Multi-sites | Deux sites et deux opérateurs, VPN, plan d'adressage, règles de flux et documentation, sans incohérence entre équipements |
| Transmission | Un second technicien installe à partir du dossier, sans devoir reconstituer les paramètres du concepteur |

Tester ces tâches sur des exemples réalistes avec au moins 10 techniciens, en comparant leur méthode habituelle à Network Studio. Mesurer temps médian, taux de réussite, erreurs, reprises manuelles et satisfaction. Publier les résultats et les cas qui échouent. Cible initiale : au moins 30 % de gain médian sur les tâches répétitives, sans augmentation des erreurs. Ces objectifs n'ont pas encore été mesurés.

## Situation réelle et exigences manquantes

| Domaine | Existant | À développer et critère de sortie |
| --- | --- | --- |
| Gestion de projets | V0.7.7 bibliothèque locale, dossiers clients, recherche, versions, archive et corbeille | Stockage transactionnel IndexedDB pour grandes topologies, sauvegarde intégrale/restauration, historique automatique, comparaison des versions et synchronisation cloud avec conflits explicites. Récupération après fermeture inopinée et après perte d'un poste. |
| Éditeur | React Flow, profils matériels, liens, sites, redimensionnement, modifications de ports groupées, navigation en 3 étapes | Sélection multiple, copier/coller, alignement, magnétisme, raccourcis cohérents, annotations, calques physique/logique, groupes et recherche d'objets. Test sur 500 équipements, mesures de latence et mobile. |
| Catalogue matériel | Profils génériques et quelques Cisco documentés, adaptateurs multiconstructeurs | Base SKU, firmware, interfaces, modules, PoE, SFP, stacking, licences, limites et EOL/EOS. Références documentaires versionnées et catalogue communautaire validé, sans recopier d'images propriétaires sans droits. |
| Configuration rapide | Six constructeurs L2, VLAN et groupes de ports, modèle local | Actions rapides routeur, NAT, DHCP, DNS, NTP, FortiGate, Wi-Fi et serveur. Champs requis, aperçu, copie, contrôles, export et ajout au projet. Génération en quelques secondes. |
| Configuration Cisco | IOS/IOS XE, VLAN, OSPF, BGP, ACL, NAT, DHCP, IPv6 statique, VRRP, STP, LACP | Catalogue versions, validation des dépendances, routage multi-aire, redistribution, VRF, route-map, DHCPv6/RA, QoS, EtherChannel/MST et compatibilité par modèle. Tests de CLI sur images autorisées et matériel réel. |
| Autres constructeurs | FortiGate 7.4, profils L2 Aruba/Alcatel/Juniper/Huawei/H3C, MikroTik, UniFi et Omada guidés | FortiOS par versions, FortiManager, Aruba CX, AOS-CX/OS, Junos, RouterOS 7, UniFi Network, Omada, AOS Alcatel selon gammes. Chaque fonction indique génération, guide, test labo ou test matériel. Séparer switch non manageable d'un switch L2/L3. |
| WAN/VPN/SD-WAN | Sites, liens logiques WAN/VPN, guides IPsec | Opérateurs et sous-circuits, IPsec route-based et policy-based, IKEv2, sous-réseaux et sélecteurs, NAT-T, BGP/OSPF, SLA, health checks, répartition de trafic, secours et recette de panne. Différencier les technologies propres à chaque fournisseur. |
| Pare-feu | Zones, DMZ, objets, règles ordonnées, NAT/VIP FortiGate, matrice des flux | Groupes d'objets, services personnalisés, objets FQDN, zones, profils de sécurité, politiques IPv6, VPN nomades, règle masquée/doublon, journalisation, validation de dépendances et d'exposition. Chaque flux attendu doit pouvoir être testé. |
| Services | DHCP, DNS, AD DS, NPS/RADIUS, NTP, Syslog, SNMPv3 guidé, Debian/NAS | Redondance et DHCP failover, DHCP relay simulé, DNS secondaire/forwarders, PKI/802.1X, intégration Windows/Linux par version, IPv6, contrôles de santé, scripts idempotents et rollback. Secrets saisis hors topologie. |
| Wi-Fi | AP, SSID, WPA2/WPA3, VLAN, invités et RADIUS | Plans d'étage, couverture approximative clairement identifiée, bandes, canaux, puissance, roaming, budgets PoE, captive portal, profils multi-AP et tests d'authentification. Étude radio réelle séparée. |
| Vérification réseau | Audit, IPAM, matrice de flux, simulation logique IPv4, exports Batfish/containerlab | Trajet paquet avec état des tables L2/L3, OSPF multi-aire, NAT, VPN, VRF, convergence, DHCP relay, IPv6, défaillances, TCP/UDP. Résultats assortis des hypothèses, couverture et étapes bloquantes. Intégrer un moteur externe qualifié pour les cas complexes. |
| Infrastructure | Inventaires IP/VLAN, baies, câbles, accessoire, nomenclature | Superpositions IPv4 isolées par VRF, gestion des adresses réservées et DNS, LAG, panneaux de brassage, longueurs, distance et débit, alimentations redondantes, budget PoE, nomenclature et prix actualisés par fournisseur. Import CSV et NetBox fiable avec diff. |
| CVE et sécurité réseau | NVD/CPE, CVSS, KEV, diagnostics de configurations collées, audit local | Avis fabricants et EOL/EOS, statut affecté/corrigé/indéterminé, preuve CPE et version, dates de collecte et cache sécurisé, remédiations, filtrage des faux positifs, inventaire CVE multi-équipement et suivi des corrections. Contrôles de durcissement versionnés. |
| Réseau existant | Comparaison Cisco, analyses FortiGate, collecte SSH en lecture seule | Parseurs et normalisation par OS, importer inventaire et configuration expurgée, comparer état réel/intention, plan incrémental réversible, diff par équipement. Couvrir les commandes inconnues explicitement et bloquer celles non comprises. |
| Livraison | Scripts, guides, PDF/ZIP, CSV, contrôles, ordre de déploiement, manifeste | Dossier client personnalisable, version immuable signée/horodatée, séparation par phase et responsable, prise en compte des standards client, schémas imprimables, procédures pré/post-changement, liste des commandes et rollback validés, état « prêt à installer » fondé sur la qualification. |
| Formation | Guides, modèles et trois exercices vérifiables | Parcours OSPF, NAT, VPN, DNS, DMZ, Wi-Fi, dépannage progressif, explications contextualisées et commandes commentées. Mode formateur, export de scénario et correction reproductible. FR/EN complets, y compris diagnostics. |
| Collaboration | API OIDC, projets distants et révisions internes | Organisations, isolation locataires, rôles propriétaire/admin/technicien/lecture, invitations, approbation de dossiers, partage sécurisé, audit, commentaires, coédition et conflits. Historique cloud consultable, archivage et suppression côté API. |
| Support | README, documentation et suivi GitHub | Documentation versionnée, exemples de référence, contact, politique de mises à jour, incidents, temps de réponse réaliste, remontée de bugs sans données client, export des données à tout moment. |

## Position par rapport aux outils actuels

- Packet Tracer propose un environnement d'apprentissage et de simulation. Network Studio doit exploiter son parcours visuel et pédagogique tout en produisant des livrables multi-constructeurs vérifiables. [Cisco](https://learningnetwork.cisco.com/s/article/packet-tracer-and-alternative-lab-solutions)
- GNS3 permet de faire fonctionner des systèmes réseau virtualisés et de tester des prototypes. Containerlab gère des topologies de laboratoire sous forme de fichiers et leurs connexions virtuelles. Faire évoluer les exports existants vers des laboratoires testables par CI, avec les images fournies et licenciées par l'utilisateur. [GNS3](https://docs.gns3.com/docs) · [Containerlab](https://containerlab.dev/manual/topo-def-file/)
- NetBox maîtrise le référentiel d'infrastructure, l'adressage, les API et les relations entre équipements. Devenir une excellente interface de conception d'intention et d'échange avec NetBox, tout en restant pratique pour une intervention simple. [NetBox](https://netboxlabs.com/solutions/system-of-record/)
- Batfish analyse des configurations et vérifie des propriétés de connectivité et de filtrage pour les plateformes supportées. Une intégration explicite doit signaler les éléments non analysés, les erreurs d'import et la version du moteur. [Batfish](https://github.com/batfish/batfish)

## Sécurité du produit et conditions de production

Le périmètre le plus sensible est le projet client, qui peut révéler des IP, règles de filtrage, noms et architecture. La version locale garde les secrets hors du modèle de données et les opérations sur les appareils sont manuelles. Les champs libres peuvent toutefois contenir des informations sensibles. La bibliothèque V0.7.7 ne signifie pas que les données sont sauvegardées hors navigateur.

| Risque | Mesure exigée avant accès public au cloud | Preuve attendue |
| --- | --- | --- |
| Accès aux projets d'un tiers | Contrôles d'autorisation par action et RLS avec isolation organisation/projet, tests des identifiants modifiés, révocation des accès | Tests multi-utilisateurs/locataires et revue indépendante |
| Authentification compromise | OIDC/PKCE, MFA obligatoire pour admins, récupération de compte maîtrisée, session et révocation, accès admin restreint | Scénarios de compte compromis, logout, token expiré et révocation |
| Perte de projet | Backups chiffrés hors VPS, tests de restauration réguliers, migration et reprise | Restaurer deux bases et la configuration en environnement isolé, RPO cible 24 h et RTO cible 4 h |
| Injection et abus API | Validation stricte, quotas, encodage, CSP, protection CSRF selon architecture, limitation de débit et journalisation sans secrets | Tests négatifs API et navigateur, charge mesurée |
| Générateur incorrect | Validation constructeur, jeux de configurations attendues, tests en labo, preuve modèle/firmware, blocage des sorties non qualifiées | Dossier de recette et équivalence de configuration testée |
| Fuite de secrets | Absence de secrets dans exports, logs et métriques, secrets serveur séparés, rotation et droits minimaux | Tests d'imports malveillants et vérification des exports/version/archives |
| Compromission VPS/CI | Mises à jour de sécurité, SSH par clés, réseau Docker segmenté, ports privés, permissions minimales, scans SAST/deps/secrets/images, SBOM, signatures de livraison | Revue de configuration et exercices de restauration |
| Agent ou labo détourné | Aucun service de commande réseau entrant. Agent lecture seule, clés d'hôte et mTLS, liste de cibles, durée des certificats et révocation. Laboratoires non fiables sur hôtes séparés. | Tests d'isolation, absence d'accès aux secrets et ressources du serveur principal |
| Paiement ou abonnement falsifié | Prix et droits côté serveur, signature de webhook, déduplication, événements hors ordre, rapprochement fournisseur, annulation et remboursement | Scénarios sandbox complets avant bascule réelle |
| Vie privée | Cartographie des données, minimisation, délai de rétention, export et suppression, information client, accords de sous-traitance adaptés | Registre de traitement, parcours d'exercice des droits et procédure incidents |

Référence de vérification proposée : OWASP ASVS 5.0 niveau 2, exigences applicables tracées, tests et revue indépendante. L'audit npm sans vulnérabilité connue ne couvre ni les failles métier ni les erreurs de configuration. Vérifier les obligations de protection des données applicables avec un conseil compétent avant commercialisation. [OWASP ASVS](https://asvs.owasp.org/) · [Commission européenne](https://commission.europa.eu/law/law-topic/data-protection/information-business-and-organisations/obligations_en)

## Hébergement recommandé

Le dépôt contient déjà `Deployment/compose.yaml`, `Caddyfile`, Dockerfiles, initialiseurs PostgreSQL, configuration Keycloak et un script de sauvegarde chiffrée. L'API Fastify dispose d'OIDC, de quotas, de révisions et de RLS. Le template est prévu pour la préproduction et la pile complète n'a pas encore été qualifiée sur un VPS. Garder cette architecture évite une réécriture et permet de tester les conditions d'exploitation réelles.

### Comparatif (tarifs affichés le 25/12/2026, hors TVA)

| Option | Caractéristiques | Coût et choix |
| --- | --- | --- |
| OVHcloud VPS-2 (offre 2027 présentée au catalogue) | 4 vCores, 8 Go, 75 Go NVMe, 1 Gbit/s, sauvegarde hebdomadaire incluse | Dès 7,21 €/mois HT. Recommandé pour préproduction privée puis petite bêta sur charge mesurée. [Tarifs OVHcloud](https://www.ovhcloud.com/fr/vps/cheap-vps/) |
| Hetzner CX33 | 4 vCPU, 8 Go, 80 Go NVMe, 20 To de trafic EU | Alternative techniquement adaptée, disponibilité/prix exact non confirmés sur le site au moment de la consultation. [Hetzner](https://www.hetzner.com/cloud/cost-optimized/) |
| Scaleway | Instances à la demande, choix de régions, 4 Go DEV1-M dès environ 14,74 €/mois HT | Intéressant pour décomposer les services ou disposer de ressources à la demande. Pour cette pile viser au moins 8 Go et chiffrer stockage/IP. [Scaleway](https://www.scaleway.com/en/pricing/virtual-instances/) |
| Hébergement mutualisé classique | Fichiers statiques/PHP selon offre | Adapté au site vitrine ou au Studio communautaire statique. La pile Fastify, Keycloak, PostgreSQL et supervision nécessite un hôte compatible. |

Le VPS-2 est un point de départ à tester, pas une capacité garantie. Installer un Linux LTS supporté, Docker Compose et Caddy. Surveiller CPU/RAM/disque et latence. Si la charge impose une séparation, déplacer Postgres vers une instance dédiée ou une base managée, puis séparer Keycloak. Prévoir une instance distincte pour les labos et Batfish (l'éditeur Batfish recommande 32 Go pour l'analyse de réseaux propres). [Batfish](https://github.com/batfish/batfish#system-requirements-for-running-batfish)

### Budget indicatif

- Préproduction privée: VPS dès 7,21 € HT/mois, domaine .com dès 8,49 € HT/an la première année (14,29 € HT/an au renouvellement), soit environ 8,40 € HT/mois au renouvellement avant stockage externe, messagerie et monitoring.
- Petite bêta publique: hypothèse 15–35 € HT/mois avec stockage externe chiffré, monitoring et/ou VPS plus grand. Prix hors services optionnels, taxes et temps d'administration.
- Production avec séparation des responsabilités, disponibilité supérieure et workers: chiffrer après test de charge et objectifs de reprise. Le coût augmente avec l'isolation des services et le nombre de laboratoires exécutés.

Sources: [VPS](https://www.ovhcloud.com/fr/vps/cheap-vps/) · [Domaine OVHcloud .com](https://www.ovhcloud.com/fr/domains/tld/com/). Les tarifs définitifs et l'éligibilité dépendent du pays du compte, de la région et de l'offre sélectionnée.

### Domaine et marque

Requête RDAP du registre Verisign le 25/12/2026. `networkstudio.com`, `networkstudio.net`, `network-studio.com` et `netdesignstudio.com` renvoient HTTP 200 (enregistrés). `getnetworkstudio.com`, `networkstudiolab.com`, `netconfigstudio.com`, `netstudioforge.com` et `networkdesignkit.com` renvoient HTTP 404 (aucun objet de domaine trouvé). Cela ne garantit pas la disponibilité commerciale immédiate, le prix ou les droits de marque. [RDAP exemple](https://rdap.verisign.com/com/v1/domain/getnetworkstudio.com)

Recommandation: **getnetworkstudio.com** pour garder le nom actuel et s'adresser à un public international. Alternative distincte à examiner: **netconfigstudio.com**. D'autres produits emploient déjà « Network Studio », notamment dans des fonctions de cartographie et d'analyse réseau. Vérifier les marques et les noms proches avant d'acheter et d'engager le branding. [Mikrometer](https://docs.mikrometer.co.ke/1.0/network_studio) · [Veldica](https://veldica.com/workbench/network-studio/) · [EUIPO](https://www.euipo.europa.eu/en/trade-marks/before-applying/availability)

Exemple de DNS si le premier choix est retenu:

- `getnetworkstudio.com` et `www` — site public, documentation et offre.
- `app.getnetworkstudio.com` — Studio et API sous `/api` (même origine).
- `auth.getnetworkstudio.com` — Keycloak.
- `staging.getnetworkstudio.com` et `auth-staging.getnetworkstudio.com` — infrastructure de test distincte, accès privé.
- `status.getnetworkstudio.com` — page d'état indépendante du VPS.

Ne pas exposer les ports PostgreSQL, Docker, Keycloak interne ou Fastify sur Internet. Caddy termine TLS via 80/443. Le SSH administratif doit être limité aux IP d'administration ou au VPN. Séparer les secrets et bases de chaque environnement. Une fois les noms choisis, aligner issuer OIDC, audience, redirects, DNS et enregistrements TLS.

### Architecture cible

```mermaid
flowchart LR
    U[Utilisateur] -->|HTTPS| C[Caddy]
    C --> S[Studio React]
    C -->|/api| F[Fastify API]
    C -->|auth| K[Keycloak]
    F --> P[(PostgreSQL projets)]
    K --> I[(PostgreSQL identité)]
    P --> B[Sauvegarde chiffrée hors VPS]
    I --> B
    F --> M[Monitoring serveur]
    S -. Export de fichiers .-> L[Laboratoire local ou isolé]
    S -. Scripts et guides .-> T[Technicien]
```

### Séquence de mise en production

1. Choisir domaine et vérifier marque, acquérir un VPS de préproduction quand le budget est validé. Installer le stack existant sur Linux sans paiements actifs et avec accès privé.
2. Test complet du flux OIDC réel, isolation avec deux comptes, migrations PostgreSQL, API en TLS, sauvegarde et restauration simulée, supervision et alertes.
3. Ajouter gestion cloud des projets, droits et historique, contrôle de quotas, journaux opérationnels et procédures incidents. Revue de sécurité et tests de charge.
4. Bêta fermée avec comptes invités, aucun client réseau en production, mesurer la fiabilité et les gains du produit. Garder les applications de configurations sous contrôle du technicien.
5. Ajouter la souscription complète en sandbox, gestion des droits, portail client, conditions, confidentialité, assistance et tests d'abonnement. Vérifier tous les parcours de paiement avant l'ouverture commerciale.
6. Créer une production distincte, mettre en place domaine, DNS, TLS et surveillance externe. Déployer une version reproductible, définir RPO/RTO, mettre en place un rollback applicatif et publier une politique de support.

## Modèle économique et différenciation

La licence MIT est déjà publiée. La valeur commerciale peut provenir de l'hébergement, la maintenance, des données techniques qualifiées, des dossiers clients, des collaborations et du support. Les fonctions communautaires conservent une vraie utilité. Le code publié restera utilisable sous la licence existante.

| Offre proposée | Contenu | Hypothèse tarifaire |
| --- | --- | --- |
| Community | Conception locale, explications, scripts et guides de base, bibliothèque locale, export/import, diagnostics essentiels | Gratuit |
| Pro | Cloud sécurisé, dossiers clients enrichis, versions et diff, modèles réutilisables, rapports personnalisés, catalogue et qualification avancés, support | Tester 9–15 €/mois ou 90–150 €/an |
| Team/MSP | Organisations, droits, clients multiples, approbations, audit, partage et modèles d'entreprise | Tester 25–49 €/mois ou par siège, après entretiens |
| Formation | Exercices, correction, salles de classe, support enseignant | Pilote et prix par cohorte à définir |

La plateforme utilise déjà Paddle en sandbox. Paddle affiche 5 % + 0,50 USD par transaction de checkout standard, avec prise en charge merchant of record. Confirmer l'éligibilité et les tarifs au moment de l'inscription. La facturation réelle dépend de la validation de compte et de la qualification de l'intégration. [Tarifs Paddle](https://www.paddle.com/pricing)

Exemple économique avant taxes, commissions, support et acquisition: 10 abonnements Pro à 12 € génèrent 120 € de chiffre d'affaires mensuel brut. Le serveur seul peut coûter une fraction de ce chiffre, mais la maintenance, le support, les tests de matériel, les incidents et l'acquisition client sont les postes principaux. Mesurer rétention, conversions, coût de support et marge avec une bêta, avant d'étendre l'offre.

## Ordre de développement recommandé

| Lot | Priorité | Livraison vérifiable |
| --- | --- | --- |
| V0.7.8 | Haute | Ergonomie expert et débutant, opérations multi-équipements, validation en direct, sauvegardes locales robustes, test de performance et traduction complète |
| V0.8 | Haute | Qualification Cisco/FortiGate, configurations rapides routeur/pare-feu/services, dossiers de mise en service traçables, tests de bout en bout et diff sur réseau existant |
| V0.9 | Haute | WAN/VPN/SD-WAN et routage approfondis, moteur de vérification enrichi ou validation externe, qualification interopérabilité, préproduction VPS avec cloud multi-utilisateur |
| V1.0 bêta | Haute | Cloud avec droits et historique, mode de sauvegarde/restauration, sécurité ASVS et audit indépendant, dossiers clients avancés et paiement sandbox complet |
| V1.0 commerciale | Conditionnelle | Après résultats satisfaisants des tests d'usage, qualification technique, reprise, sécurité, supervision, support et intégration de paiement réelle |
| Après V1 | Selon demande | Collaborations avancées, formation, catalogues plus larges, imports externes, automatisation de vérification sur site et intégrations de partenaires |

Le premier jalon commercial doit réussir le scénario complet d'une petite agence: concevoir, vérifier, générer, réaliser la recette et remettre le dossier au client. Chaque évolution doit conserver ce parcours ainsi que les changements de configuration simples.
