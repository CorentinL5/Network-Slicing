# V7.3 — Productivité réseau

## Objectif

Faire gagner du temps pour un équipement seul et pour un projet multisite. La configuration doit rester lisible, vérifiable, reproductible et exportable pour un technicien.

## Priorités et critères d'acceptation

| Phase | Capacité | Critère |
|---|---|---|
| 1 | Configuration rapide d'un switch | Choisir le constructeur, le profil matériel, le nom, les VLAN et des groupes de ports. Générer immédiatement des CLI valides ou une erreur exploitable. Copier ou exporter sans créer de projet. |
| 1 | Modèles réutilisables | Enregistrer des réglages structurés localement, les rouvrir, les modifier pour un autre équipement sans réécriture de commandes. |
| 1 | Aperçu et vérification par équipement | Accéder aux scripts, contrôles et limitations depuis l'éditeur, sans devoir préparer tout le dossier. |
| 1 | Switch non manageable | Dessiner une extension physique L2, expliquer le fonctionnement, modéliser le transit simple et produire un guide de câblage. |
| 2 | Actions de configuration courantes | Ajouter DHCP, DNS, NTP, OSPF, NAT, VLAN, SSID, VPN site à site avec valeurs et dépendances explicites. Fournir l'aide à chaque étape. |
| 2 | Modification précise | Étendre les changements ciblés, préconditions, différence avant/après, commandes de recette et retour arrière à partir d'une configuration de référence explicite. |
| 3 | Réseaux multisites | Définir WAN multiples, routeur amont, pare-feu, VPN, redondance et SD-WAN par profil constructeur. Contrôler les chemins et les dépendances. |
| 3 | Explications et simulation | Expliquer trajet du paquet, calcul de route, choix OSPF, résolution DNS et effet des politiques; documenter les limites de la simulation. |
| 4 | Qualification professionnelle | Tests syntaxiques indépendants, essais de matériel, versions et cas de référence; partage, approbations et offre Pro à qualifier. |

## Mesures

Comparer la durée et les erreurs sur un même scénario (switch VLAN/trunk, routeur OSPF, modification de règle de pare-feu) entre préparation manuelle et Studio. Le premier objectif est une configuration de switch courante en moins d'une minute après familiarisation. Mesurer avec des techniciens, sans annoncer un gain avant les essais.

## V0.7.13 — Qualification et mise en service professionnelle

- Modéliser les interfaces de tunnel, routes, politiques IPsec et SD-WAN de manière explicite, puis vérifier les flux aller et retour et l'isolation en cas de panne. Étendre les contrôles de NAT/PAT, VRRP, LACP et BGP aux cas multiconstructeurs documentés.
- Ajouter une exécution reproductible des scénarios de recette dans un laboratoire autorisé, avec résultats horodatés, modèle, firmware et paramètres d'essai. Intégrer la preuve au dossier client et distinguer l'analyse logique du test réel.
- Renforcer la validation des configurations par parseurs indépendants, étendre les modifications ciblées et les retours arrière, et garantir un blocage explicite en cas de fonction non prise en charge.
- Mesurer la productivité sur des installations réelles et raccourcir les opérations courantes. Étendre progressivement les constructeurs à partir de profils qualifiés et de demandes de techniciens.
- Préparer l'offre Pro avec gestion des dossiers clients, collaboration, droits d'accès, sauvegardes chiffrées, isolation des comptes et audit de sécurité avant ouverture publique.

## V0.7.14 — Validation réelle et préparation commerciale

- Établir un moteur de routage avec interfaces de tunnel, politiques, routes de rejet, suivi WAN, NAT et redondance. Reproduire les chemins de trafic autorisés et interdits dans des scénarios multisites vérifiables.
- Exécuter un laboratoire autorisé de bout en bout avec Containerlab/Batfish et des images disponibles légalement. Importer les preuves de flux, de convergence et de versions. Étendre la qualification aux profils multiconstructeurs utilisés en pratique.
- Ajouter la couverture des CVE à la recette par révision, la gestion des risques, la traçabilité des corrections et des essais indépendants de sécurité de la plateforme.
- Compléter la collaboration avec révisions consultables, journal d'activité, dossiers clients synchronisés, invitation vérifiée, sauvegardes et récupération testées. Valider les quotas et accès avec des essais concurrents.
- Préparer un environnement de préproduction isolé, CI de sécurité et procédure de mise en service. Définir les limites et le prix de l'offre Pro après essais avec des techniciens. Garder la facturation en environnement de test jusqu'à validation.

## V0.7.15 — Qualification et bêta professionnelle

1. Qualifier les scripts Cisco IOS XE, FortiOS et RouterOS avec versions et équipements de laboratoire autorisés. Importer preuves horodatées, commandes de vérification, résultat des tests positifs et négatifs, références firmware et retour arrière.
2. Étendre le moteur aux VPN avec routeurs WAN intermédiaires, plusieurs tunnels, NAT simultané et comportement de basculement mesurable. Étendre les profils à la demande : UniFi, Omada, Aruba, Alcatel-Lucent.
3. Simplifier la préparation d'un équipement isolé : modèles personnels, recherche de configuration, comparaison, export copier-coller, contrôle syntaxique indépendant. Mesurer le temps réel avec techniciens et étudiants.
4. Déployer une préproduction autorisée avec deux noms DNS, HTTPS, sauvegardes restaurées, surveillance, alertes et revue de sécurité isolée. Qualifier les rôles, les quotas, les invitations et la concurrence.
5. Tester Paddle Sandbox, les droits Pro côté serveur et le parcours d'inscription. Valider le prix avec les utilisateurs pilotes avant facturation réelle.
6. Améliorer le chargement mobile en séparant les modules de génération, PDF et cloud ; vérifier accessibilité, clavier, thèmes et écrans étroits.

## V0.7.16 — Mise en service et qualité industrielle

1. Créer une matrice de qualification par modèle et firmware, exécuter des scénarios réels Cisco, FortiGate, MikroTik, Aruba et OmniSwitch. Conserver les preuves d'essai et les configurations de référence.
2. Étendre le simulateur aux tunnels redondants, NAT/PAT simultané, routeurs WAN avec ACL, basculement SLA mesuré et chemins asymétriques documentés.
3. Ajouter des modifications ciblées et retours arrière indépendamment validés pour trunk, VLAN, OSPF, DHCP, NAT et politiques à partir d'une configuration de référence.
4. Développer une vue dédiée aux clients, aux révisions et aux approbations, avec distinction des droits d'accès et export complet. Tester restauration et récupération de comptes.
5. Préproduction autorisée : VPS Linux, DNS, certificats, alertes de disponibilité et sauvegardes hors site. Audit indépendant dans un environnement isolé et correction des constats avant ouverture publique.
6. Bêta pilote mesurée : observer au moins un scénario simple et un multisite par profil. Tester Paddle Sandbox, achats, renouvellements, annulations, erreurs et droits Pro. Fixer la tarification après les retours.
7. Mesurer le chargement mobile réel, le temps d'interaction, les parcours clavier et l'accessibilité. Réduire les dépendances chargées au démarrage.

## V0.7.17 — Préproduction vérifiable et dossiers de mise en service

1. Qualifier les profils et les plans de changement sur des images autorisées et du matériel documenté. Ajouter références de firmware, preuves de commande et résultats réels, cas DHCP, OSPF, NAT et politiques FortiGate. Renforcer le blocage des plans incomplets.
2. Étendre le simulateur aux tunnels redondants avec sélection de route, NAT/PAT sur paquets et retours, politiques WAN asymétriques et scénarios de perte de liens multiples. Mesurer les SLA réels avec un laboratoire autorisé.
3. Développer une fiche client et une vue de suivi des dossiers, échéances et décisions. Permettre préparation des révisions pour revue par un technicien et validation par un propriétaire. Exporter le dossier complet de réception.
4. Déployer l'environnement de préproduction autorisé sur VPS Linux et DNS choisis. Valider le précontrôle, les rappels de sauvegarde hors site, la restauration complète, le parcours de récupération de comptes et la surveillance. Audit indépendant isolé avant ouverture.
5. Tester Paddle Sandbox sur des comptes de test (achat, renouvellement, annulation et panne fournisseur), sélectionner le prix selon retours de techniciens et définir les droits gratuits/pro. Facturation réelle après validation.
6. Mesurer les parcours de 30 secondes sur un switch et les installations multisites. Améliorer navigation clavier, mobile, recherche, sobriété des formulaires et chargement des gros projets.

## V0.7.18 — Bêta professionnelle prête à être qualifiée

1. Construire un laboratoire autorisé et tenir une matrice de compatibilité par modèle et firmware. Tester Cisco IOS XE, FortiOS, RouterOS, Aruba et OmniSwitch avec configuration de référence, résultat, commandes de contrôle et retour arrière.
2. Modéliser des tunnels IPsec redondants à sélecteurs identiques avec règles explicites de priorité, routage indépendant du transport, politiques de tunnel et tests de basculement. Ajouter le contrôle NAT/PAT aller-retour et les temporisations du laboratoire.
3. Étendre les plans de changement ciblés aux pools DHCP, OSPF réseau/processus, NAT et politiques FortiGate, avec parseurs indépendants et préconditions observées. Générer des dossiers par intervention avec preuves et validation de chaque étape.
4. Ajouter un agenda des interventions, échéances et suivi clients, revue des différences avant décision, export des historiques et récupération des dossiers cloud. Tester les droits, la concurrence et les quotas.
5. Déployer une préproduction VPS autorisée, configurer DNS/HTTPS, sauvegardes hors site et récupération de comptes. Faire un audit indépendant isolé et corriger les résultats avant ouverture publique.
6. Réaliser un pilote avec étudiants, techniciens et prestataires ; mesurer les tâches simples et les projets multisites, collecter les besoins et comparer les tarifs proposés. Valider Paddle Sandbox avant toute facturation réelle.
7. Vérifier systématiquement les thèmes clair/sombre et les tailles mobiles, améliorer la recherche d'actions, les parcours sans souris et les formulaires longs. Réduire les coûts du chargement initial.

## V0.8.0 — Stabilisation du périmètre

Gel des fonctionnalités. Les priorités suivantes concernent les parcours existants et la correction des défauts.

- Revoir le parcours schéma → équipement → vérification → scripts et dossier. Consolider les interactions clavier, fenêtres, listes et formulaires sur PC et mobile.
- Vérifier les profils actuels, leur couverture, leurs erreurs et leurs limites. Qualifier les sorties existantes en laboratoire autorisé, par modèle et version, avant intervention.
- Préserver les données de projet, les révisions, la restauration et l'isolation des accès. Corriger les incohérences reproduites sans étendre les droits.
- Réduire les duplications visuelles et techniques. Vérifier les thèmes, les performances et les parcours de récupération.
- Mesurer la productivité sur les scénarios existants. Poursuivre la préproduction et la validation commerciale uniquement après les essais nécessaires.

## Sécurité

Pas de connexion directe aux équipements. Les scripts sont des propositions contrôlées par profil et version. Une mise à jour réelle requiert une configuration observée, une sauvegarde et un accès de récupération; aucun mot de passe n'est sauvegardé dans les modèles. Les commandes de retour arrière doivent correspondre à un état connu.
