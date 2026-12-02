# Activer les données TFT

Liste de contrôle à suivre le jour où Riot Games valide l'accès aux API TFT. Tu peux la suivre seul ou demander à Claude : « Active TFT selon docs/ACTIVATION_TFT.md ».

Tout se règle dans GitHub : le site est hébergé sur Cloudflare (Worker `teamupp`) et le workflow de déploiement lui transmet les drapeaux et les clés. Il n'y a plus rien à régler dans Vercel ni à la main dans Cloudflare.

Chemins utilisés :
- **Secrets GitHub** : dépôt `HatoTV/TeamupWeb` → *Settings* → *Secrets and variables* → *Actions* → onglet *Secrets*.
- **Variables GitHub** : même page, onglet *Variables* → *New repository variable* (ou crayon pour modifier).
- **Redéployer** : onglet *Actions* → *Deploy production* → *Run workflow* (branche `master`).

| Drapeau | Valeur au départ | Effet |
|---|---|---|
| `TFT_RIOT_API_ENABLED` | `false` | Autorise les appels aux API TFT : collecte, profil TFT, partie en cours TFT. |
| `TFT_STATS_PUBLIC` | `false` | Affiche les statistiques TFT publiques (compos, tiers, places, objets × champions). |

Une variable absente vaut `false`.

## 1. Vérifier l'accès dans le portail Riot

- Sur [developer.riotgames.com](https://developer.riotgames.com) → *Apps* → l'application TFT de TeamUpp : vérifier que les API `TFT-LEAGUE-V1`, `TFT-MATCH-V1`, `TFT-SUMMONER-V1` (et `SPECTATOR-TFT-V5`) figurent dans la liste.
- **Si Riot a fourni une nouvelle clé** pour ce produit : l'ajouter dans les **Secrets GitHub** sous le nom `RIOT_API_KEY_TFT` (*New repository secret*). Sans ce secret, la clé LoL actuelle (`RIOT_API_KEY`) est utilisée.

## 2. Lancer le contrôle d'accès

- *Actions* → **TFT access check** → *Run workflow*.
- Ouvrir le run terminé : le résumé indique **« accès TFT accordé »** (HTTP 200) ou **« accès TFT pas encore accordé »** (401/403). Le run est toujours vert ; la clé n'est jamais affichée.
- Tant que le message n'est pas « accès TFT accordé », s'arrêter là.

## 3. Ouvrir l'API TFT

- **Variables GitHub** : créer ou passer `TFT_RIOT_API_ENABLED` à `true`.
- **Redéployer** (*Deploy production* → *Run workflow*).
- Effets : les profils TFT s'ouvrent (`/fr/tft/profil/…`), « Voir le profil TFT » apparaît dans la recherche, et la collecte `TFT stats` démarre à ses prochains horaires (03:47 et 15:47 UTC). Pour la lancer tout de suite : *Actions* → **TFT stats** → *Run workflow* (mode `full`).

## 4. Attendre la couverture

- Après chaque collecte, le résumé du run **TFT stats** affiche la couverture : parties par rang et par file, et le nombre de compos au-dessus du seuil (2 000 parties par compo, `TFT_STATS_MIN_COMP_GAMES`).
- En local : `npm run tft:coverage` (lit l'état de la collecte).
- Le résumé indique « Coverage reached » quand au moins 10 compos dépassent le seuil en Classée Platine+.

## 5. Rendre les statistiques publiques

- **Variables GitHub** : passer `TFT_STATS_PUBLIC` à `true`.
- **Redéployer**.
- Vérifier en FR et en EN :
  - `/fr/tft/compositions` et `/en/tft/compositions` : liste des compos, plus d'encart d'attente ; le badge « Bientôt » a disparu du menu ;
  - `/fr/tft/champions` et `/fr/tft/objets` : tiers, places et meilleurs objets affichés ;
  - `/fr/tft/team-builder` ;
  - un profil TFT (`/fr/tft/profil/euw/Pseudo-TAG`) ;
  - `https://www.teamupp.eu/sitemap.xml` contient les pages Compositions.

## 6. Retour arrière

- Remettre `TFT_STATS_PUBLIC` et/ou `TFT_RIOT_API_ENABLED` à `false` dans les **Variables GitHub**, puis **redéployer**.
- Rien d'autre à faire : les encarts d'attente, le badge « Bientôt », le `noindex` et le sitemap reviennent seuls, et la collecte s'arrête sans aucun appel.

## Tester sans accès Riot (Preview)

Une PR déploie une Preview (`https://pr-<numéro>-teamupp.hatovod.workers.dev`). Pour qu'elle affiche les pages TFT avec des données de test, définir dans les **Variables GitHub** : `PREVIEW_TFT_RIOT_API_ENABLED=true`, `PREVIEW_TFT_STATS_PUBLIC=true`, `PREVIEW_TFT_DATA_SOURCE=fixtures`. Ces variables n'agissent que sur les Previews ; un bandeau « Données de test » s'affiche. Le build de production refuse `TFT_DATA_SOURCE=fixtures`.
