# NÉON CLASH — Arène de combat 1v1 (temps réel, navigateur)

Un jeu de combat 2D *fighting game* en **HTML/CSS/JS pur**, sans aucune dépendance,
sans build, sans serveur. Esthétique néon / synthwave, sons **100 % synthétisés**
(Web Audio, aucun fichier audio), combattants **dessinés en vectoriel** (aucune image).

## ▶️ Lancer le jeu

Double-clique simplement sur **`index.html`** (il s'ouvre dans ton navigateur, en `file://`).

> Astuce : double-clic sur la zone de jeu = plein écran. Le son démarre au premier clic/touche
> (les navigateurs exigent une interaction avant de jouer du son).

Aucune installation. Fonctionne hors-ligne. Navigateurs récents (Chrome, Edge, Firefox, Safari).

## 🎮 Modes

- **Solo vs IA** — 4 niveaux : Recrue, Vétéran, Champion, Légende.
- **2 joueurs (local)** — deux joueurs sur le même clavier (ou 2 manettes).
- **En ligne (P2P)** — *expérimental*, WebRTC en pair-à-pair **sans serveur** :
  l'hôte crée un code d'invitation, l'invité renvoie un code réponse (copier/coller
  via votre propre messagerie). L'hôte fait autorité sur la simulation.

## ⌨️ Commandes

Joueur 1 = clavier **AZERTY** (touches affichées ci-dessous).

| Action            | Joueur 1        | Joueur 2                  |
|-------------------|-----------------|---------------------------|
| Avancer / Reculer | `Z` / `Q`       | `←` / `→`                 |
| Sauter            | `V`             | `↑`                       |
| S'accroupir       | `S`             | `↓`                       |
| **Garde**         | tenir *Reculer* (`Q`) (+ `S` = garde basse) | idem |
| Poing léger       | `D`             | `1` (pavé num.) ou `L`    |
| Poing lourd       | `F`             | `2` ou `O`                |
| Pied              | `E`             | `3` ou `P`                |
| Spécial / Super   | `Espace`        | `5` ou `U`                |
| Pause             | `Échap`         | `Échap`                   |

- **Spécial avec la jauge pleine = SUPER** (consomme 100 % de jauge).
- **Manette** : stick/croix pour bouger, A/B/X/Y pour les attaques, gâchette = spécial.
- **Mobile** : contrôles tactiles à l'écran (en mode paysage).

## 🥊 Système de combat

- Coups **léger / lourd / pied** + variantes accroupies, **projectile ou dash** en spécial,
  un **SUPER** par personnage (jauge qui se remplit en infligeant/encaissant des coups).
- **Garde haute / basse / overhead** : les balayages bas se gardent accroupi, les sauts
  se gardent debout.
- **Combos** : un coup léger peut être *cancel* en spécial ; un compteur de combo s'affiche.
- **Manches** : best-of-3 (configurable), chrono par manche, **K.O. / PERFECT / TEMPS**.
- Hit-stop, screen-shake, ralenti sur K.O., particules, flashs — pour le « game feel ».

## 👤 Combattants

| Perso  | Style              | Spécial            | Super        |
|--------|--------------------|--------------------|--------------|
| **Blaze** | Rushdown rapide  | Boule de feu       | Inferno      |
| **Titan** | Tank lourd       | Charge d'épaule (armure) | Séisme |
| **Volt**  | Vitesse / téléport | Ruée foudroyante | Tempête      |
| **Nyx**   | Zoneuse à distance | Trait d'ombre    | Faille du Vide |
| **Ronin** 🗡️ | Katana, grande portée | Onde tranchante | Mille Coupes |
| **Vael** 🔱 | Glaive, allonge max | Percée éclair | Tourbillon |
| **Cobalt** 🔫 | Tireur à distance | Tir perforant | Salve plasma |
| **Brutus** 🔨 | Marteau lourd blindé | Charge écrasante | Onde de choc |

> Les 4 nouveaux **portent une arme** (rendue à l'écran) : `reachMul` allonge réellement
> la portée de leurs coups normaux, pas seulement le visuel.

## 🛠️ Architecture (sans framework)

Scripts classiques chargés dans l'ordre, attachés à un namespace global `window.NC` :

```
index.html        structure DOM + ordre de chargement
style.css         habillage néon, menus, contrôles tactiles
js/data.js        constantes, persos, frame-data des coups, touches, stages
js/fx.js          particules, screen-shake, flashs (NC.FX)
js/audio.js       SFX + musique synthétisés Web Audio (NC.Audio)
js/render.js      rendu vectoriel néon des combattants/décor (NC.Render)
js/input.js       clavier + manette + tactile, détection de fronts (NC.Input)
js/ai.js          IA adverse, 4 difficultés (NC.AI)
js/net.js         WebRTC P2P copier/coller, host-authoritative (NC.Net)
js/fighter.js     machine à états, physique, hitboxes, combat (NC.Fighter)
js/ui.js          menus DOM, sélection de perso, HUD canvas (NC.UI)
js/game.js        boucle 60 Hz, manches, résolution des coups, caméra (NC.Game)
js/main.js        amorçage
```

La simulation tourne à **pas fixe 60 Hz** (accumulateur découplé du `requestAnimationFrame`).
Les combattants n'appellent jamais directement les systèmes : ils passent par un objet
`world` (son, particules, projectiles, secousse) fourni par `game.js`.

## ⚠️ Limites connues

- **En ligne** : pair-à-pair sans serveur de signalisation → échange manuel des codes,
  et pas de *rollback netcode* (la latence se ressent ; l'hôte fait autorité). C'est un
  bonus expérimental ; le solo et le 2 joueurs local sont la base solide.
- Le rendu est 100 % vectoriel (pas de sprites) : style assumé « néon ».
