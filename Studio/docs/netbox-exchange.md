# Échange NetBox

L’outil traite les fichiers dans le navigateur. Il ne contacte aucun serveur et ne demande aucun jeton. L’import crée une topologie distincte. L’application hôte doit enregistrer cette topologie comme un nouveau projet.

## Import

Préparez un fichier JSON avec quatre clés. Chaque valeur contient un tableau des objets de l’API NetBox ou une réponse de liste complète avec `results` et `next` à `null`.

~~~json
{
  "devices": [{"id": 1, "name": "SW1"}],
  "interfaces": [{
    "id": 11,
    "device": {"id": 1},
    "name": "GigabitEthernet1/0/1",
    "enabled": true,
    "mode": {"value": "access"},
    "untagged_vlan": {"vid": 10}
  }],
  "ipAddresses": [{
    "address": "192.0.2.1/24",
    "assigned_object_type": "dcim.interface",
    "assigned_object_id": 11
  }],
  "cables": []
}
~~~

Les listes correspondent aux réponses des chemins `/api/dcim/devices/`, `/api/dcim/interfaces/`, `/api/ipam/ip-addresses/` et `/api/dcim/cables/`. Réunissez toutes les pages avant l’import. Filtrez les objets au même périmètre. Une page qui contient un lien `next` est refusée.

Choisissez le profil de chaque équipement et associez chaque interface à un port de ce profil. Les noms identiques sont associés au départ. Vous pouvez ignorer explicitement un équipement ou un port. Les noms d’équipement doivent être compatibles avec les noms d’hôte du projet. Les ports non associés ne représentent pas les ports NetBox.

L’import prend en charge les câbles directs entre deux interfaces et les modes access et tagged avec VLAN explicites. Les câbles passant par des ports intermédiaires sont ignorés avec un avertissement. Une interface accepte une adresse IPv4 et une adresse IPv6 au maximum. Les trunks tagged-all, les VRF et les composants virtuels ne sont pas représentés fidèlement. Vérifiez le périmètre avant de créer le projet. Un import ne garantit pas la génération d’une configuration applicable.

## Export

Pour chaque équipement, indiquez les identifiants existants du site, du rôle et du type d’équipement dans NetBox. Le téléchargement contient un plan local au format `network-studio-netbox-plan-1`. Chaque entrée de `requests` contient une clé, un chemin API et un corps JSON. Une valeur `{"$ref":"device:..."}` désigne l’identifiant numérique de l’objet correspondant.

Avant toute écriture, vérifiez les objets existants dans NetBox. Les types d’équipement peuvent créer automatiquement des interfaces. Recherchez les interfaces par équipement et nom, puis réutilisez leur identifiant ou mettez-les à jour après vérification. Vérifiez aussi les sites, VLAN, adresses et câbles existants. Résolvez les références vers les identifiants réels avant de préparer chaque requête. Aucun envoi automatique n’est effectué. Les services, routes, configurations et sous-interfaces ne sont pas exportés. Les types d’interface sont proposés comme `other` et doivent être vérifiés.

La documentation de l’API et le schéma de votre instance font autorité.

- [API REST NetBox](https://netboxlabs.com/docs/netbox/v4.3/integrations/rest-api/)
- [Schéma de votre instance](https://netboxlabs.com/docs/netbox/v4.4/integrations/rest-api/)
