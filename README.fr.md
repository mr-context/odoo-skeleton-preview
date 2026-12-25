# Odoo Skeleton Preview

Affiche la silhouette du prochain écran pendant qu'Odoo le charge, à la place
d'une page blanche. Libre et open source : **n'importe qui peut l'installer,
l'utiliser et le modifier**.

*[English version](README.md)*

![Vue kanban : aperçu à gauche, vraie page à droite](docs/images/kanban.png)

- Annonce le vrai écran dès la première visite : titre, colonnes, cartes, champs et
  onglets sont lus dans la description de la vue, seules les valeurs sont en gris.
- Fonctionne avec toutes les vues et tous les modules, sans réglage : dès la
  deuxième visite, l'aperçu reprend la forme et les couleurs exactes de l'écran.
- Purement cosmétique : dépend seulement de `web`, ne modifie rien, n'envoie rien.
- D'une fiche à la suivante, garde le formulaire et ne grise que ses valeurs.
- Charge l'action d'un menu dès son survol, pour l'ouvrir plus vite.
- Gère les langues de droite à gauche, le mobile et `prefers-reduced-motion`.

## Compatibilité

| Odoo | État |
|---|---|
| 19.0 Community et Enterprise | Testé, branche `19.0` |
| 20.0 Community et Enterprise | Testé, branche `20.0` |
| 17.0, 18.0 | **Pas encore testé** |

Le thème sombre d'Enterprise est pris en charge.

## Installer

1. Récupérer le code :

   ```bash
   git clone -b 19.0 https://github.com/mr-context/odoo-skeleton-preview.git
   ```

2. Ajouter ce dossier à `addons_path` dans la configuration d'Odoo :

   ```ini
   addons_path = /chemin/odoo/addons,/chemin/odoo-skeleton-preview
   ```

3. Installer le module, puis redémarrer Odoo :

   ```bash
   ./odoo-bin -c odoo.conf -d VOTRE_BASE -i skeleton_preview --stop-after-init
   ```

   Ou depuis l'interface : *Applications > Mettre à jour la liste* (mode
   développeur), retirer le filtre *Applications*, chercher « Skeleton Preview »
   et l'activer.

Il n'y a rien à compiler. Le fonctionnement et le développement sont décrits dans
le [README anglais](README.md).

## Licence

[LGPL-3.0](LICENSE)
