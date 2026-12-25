# Sécurité de Network Studio

## Signaler une vulnérabilité

Utilisez le signalement privé de sécurité du dépôt GitHub lorsque disponible. Indiquez la version, les conditions nécessaires, l’impact, les étapes de reproduction et une configuration fictive. Évitez les secrets, les sauvegardes réelles et les adresses de réseaux clients dans les issues publiques.

## Frontières de confiance

| Surface | Risque | Contrôle |
| --- | --- | --- |
| Import de projets | Données malformées, volume excessif, propriétés injectées | Validation structurelle, limites et liste explicite de champs |
| Import de texte réseau | Exposition de secrets, syntaxe ambiguë | Analyse locale en mémoire, comparaison partielle, export des observations reconnues |
| Générateurs | Injection CLI, commande incorrecte, interruption de service | Validation spécifique au constructeur, tests, revue opérateur et sauvegarde avant application |
| CVE | Classification erronée, indisponibilité du fournisseur | Sélection CPE précise, statut de consultation et références officielles |
| Chaîne de livraison | Dépendance ou action CI compromise | Verrous de dépendances, audit npm, actions GitHub référencées par commit, permissions CI minimales |
| API de préproduction | Accès interclient, révision écrasée, stockage excessif | OIDC, politiques RLS, contrôle de révision, quotas, validation et limitation de débit par sujet |
| Collecteur local | Homme du milieu, commande injectée, sortie excessive | Clés hôtes OpenSSH vérifiées, commandes fixes, délais, sortie bornée et fichier local |
| Paiement de test | Prix falsifié, association erronée d’abonnement | Catalogue serveur, transaction rattachée au sujet, statut relu depuis Paddle sandbox |
| Supervision V5 | Usurpation d'agent, fuite de données, rejeu | TLS mutuel, empreintes autorisées et liées au projet, alias de cibles, schéma strict et quotas |
| Sauvegardes V5 | Exposition de configurations et de secrets | Chiffrement age avec clé publique, manifeste local, aucune commande d'écriture |

Le navigateur conserve les projets locaux. Les données de topologie peuvent être sensibles même sans mot de passe. Les champs libres peuvent contenir des informations confidentielles. Protégez les exports et évitez d’y introduire des secrets.

## Conditions de mise en service professionnelle

- Authentification OIDC, MFA pour les activités privilégiées, contrôle d’accès côté API et isolation en base de données.
- TLS, limitation de débit et de taille, protection contre les injections, journalisation avec exclusion des secrets, sauvegardes chiffrées et tests de restauration.
- Agent local avec connexion sortante, vérification des identités réseau, autorisation locale par équipement et opération. Les identifiants des équipements ne transitent pas par le VPS.
- Déploiement automatique uniquement après qualification du connecteur, comparaison d’état, vérification des accès de gestion, sauvegarde et validation locale. Un échec doit interrompre le changement et déclencher la procédure de récupération adaptée.
- Validation OWASP ASVS niveau 2 et audit indépendant avant accès en écriture à des réseaux clients.

Ces conditions constituent les critères de mise en production des fonctions futures. La version communautaire actuelle génère des scripts pour une application contrôlée en laboratoire. Aucun résultat de simulation ou d’analyse statique ne certifie la sécurité d’un réseau réel.

La plateforme et le collecteur de cette version disposent de tests locaux avec jetons de test et serveur SSH simulé. La CI ajoute les tests PostgreSQL sur une base jetable, les analyses npm et Go ainsi que les inventaires SBOM. Le déploiement complet, l'enrôlement OIDC, le paiement réel et la qualification sur équipement restent à vérifier avant production.
