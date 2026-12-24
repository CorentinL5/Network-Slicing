# Network Studio

Studio web de conception de réseaux IPv4 et de génération de configurations Cisco IOS / IOS XE.

## Démarrage

```sh
npm ci
npm run dev
```

## Utilisation

- Ajouter des switches L2, des routeurs ou des postes clients depuis le catalogue.
- Relier deux ports libres en faisant glisser un lien entre les ports.
- Sélectionner un équipement pour modifier ses interfaces, son adressage ou ses VLAN.
- Générer, copier ou télécharger un script par équipement Cisco.
- Ouvrir le calculateur VLSM pour effectuer une allocation IPv4.
- Exporter la topologie au format JSON. Le navigateur conserve automatiquement la topologie en local.

## Architecture

- `src/network/model.ts` définit les types de réseau indépendants du constructeur et le calcul VLSM.
- `src/vendors/cisco.ts` contient le profil Cisco, la validation et la génération des commandes.
- `src/vendors/index.ts` enregistre les adaptateurs de constructeurs. Chaque nouvel adaptateur implémente `VendorAdapter`, déclare ses types d’équipements et fournit les méthodes de création et de génération.
- `src/App.tsx` contient l’interface et l’éditeur React Flow.

Le premier profil Cisco utilise des interfaces GigabitEthernet de type Catalyst (switch L2) et ISR (routeur). Les commandes doivent correspondre au matériel et à la version logicielle ciblés. Les scripts sont destinés à des équipements neufs ou de laboratoire. Les liens sont des représentations de câblage. Les paramètres VLAN, IP et trunk sont définis par interface. La simulation de paquets, le DHCP, le routage statique ou dynamique et le déploiement sur les équipements restent à développer.

## Vérification

```sh
npm test
npm run lint
npm run build
```

Référence de syntaxe des VLAN : [Cisco IOS XE Catalyst 9200 VLAN Configuration Guide](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9200/software/release/17-9/configuration_guide/vlan/b_179_vlan_9200_cg.pdf).
