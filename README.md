# Twitch Ad Block — Directs & VOD

Un script qui bloque les pubs de Twitch, en direct comme en rediffusion, en gardant la qualité de l'image.

**Version 39.0.0** · pour [Violentmonkey](https://violentmonkey.github.io/get-it/) · [licence MIT](LICENSE)

**[➜ Installer le script](https://raw.githubusercontent.com/MATTEO12SA/Twitch-Ad-Block-Directs-VOD/main/vaft.user.js)** · [Nouveautés](.github/CHANGELOG.md) · [Signaler un problème](https://github.com/MATTEO12SA/Twitch-Ad-Block-Directs-VOD/issues)

## Installation

1. Installer l'extension [Violentmonkey](https://violentmonkey.github.io/get-it/) dans le navigateur.
2. Cliquer sur **[Installer le script](https://raw.githubusercontent.com/MATTEO12SA/Twitch-Ad-Block-Directs-VOD/main/vaft.user.js)**, puis confirmer dans Violentmonkey.
3. Recharger Twitch.

C'est tout : les mises à jour arrivent seules.

> [!IMPORTANT]
> **Un seul bloqueur fait pour Twitch à la fois.** Désactive les autres scripts vaft ou TwitchAdSolutions, l'ancien complément « VOD VAST - test », et les extensions comme TTV-AB ou Purple AdBlock : ils se gênent entre eux. uBlock Origin, BetterTTV et TwitchNoSub peuvent rester actifs.

<details>
<summary>Le lien affiche seulement du code ?</summary>

Dans Violentmonkey, ouvrir le script **TwitchAD VAFT MATTEO12SA**, remplacer tout son code par celui du lien, enregistrer, puis recharger Twitch.

</details>

## Ce que le script bloque

| Pub | Où | Ce que tu vois à la place |
|---|---|---|
| Pubs vidéo (au début et au milieu) | Directs | Le direct continue, en qualité normale la plupart du temps, avec un petit bandeau « Pub bloquée ». |
| Pub qui rétrécit le stream dans un coin | Directs | Le stream garde sa taille. |
| Pubs fixes, dont la pub à la pause | Directs et rediffusions | Rien. |
| Pubs vidéo (au début et au milieu) | Rediffusions et highlights | La vidéo démarre sans pub. |

En plus :

- **Onglet en arrière-plan :** Twitch baisse un direct caché en 360p au bout d'une minute environ. Le script garde la qualité choisie.
- **Qualité « Auto » :** elle reste en « Auto » après une pub.
- **Son coupé :** coupé avec le lecteur, il le reste après les pubs.

## Nouveau dans la 39.0.0

- **Qualité normale pendant la plupart des pubs**, grâce au flux de l'application Android de Twitch, demandé comme un autre spectateur.
- **Plus de rechargement à la fin d'une pub** (sauf sur les chaînes en HEVC ou AV1), et la pub finit 3 à 5 secondes plus tôt.
- **Quand toutes les sources ont la pub**, l'image revient sans passer par le 360p, et le lecteur reste plus près du direct.

Tout le détail, version par version : [journal des versions](.github/CHANGELOG.md).

## Comment ça marche

- **Les pubs des directs** sont glissées par Twitch dans la vidéo elle-même. Le script garde ouverts d'autres flux de la même chaîne, demandés comme un autre spectateur (en premier celui de l'application Android de Twitch). Le plus souvent, ils n'ont pas la pub au même moment.
- **Chaque morceau de 2 secondes du direct porte un numéro**, le même sur tous les flux. Pour chaque numéro, le script donne au lecteur le morceau sans pub. Le lecteur voit une seule vidéo continue, sans trou ni morceau rejoué.
- **Les pubs fixes** sont refusées avec le réglage que Twitch utilise pour ses abonnés Turbo.
- **Dans les rediffusions**, les demandes de pub sont filtrées avant d'arriver au lecteur.

## Limites

- **Quand Twitch met la pub sur tous les flux** (certains comptes depuis décembre 2026), l'image reste figée pendant la pub, puis revient environ 5 secondes après sa fin, en qualité normale. Aucun bloqueur ne sait éviter ce cas.
- **Sur les chaînes en HEVC ou AV1** (souvent en 1440p), le lecteur passe dans un format plus simple pendant la pub, puis revient à sa qualité à la fin. Chaque passage recharge le lecteur.
- **Twitch change souvent son site.** Une pub peut alors passer : le script l'écrit dans la console (voir plus bas), et une mise à jour suit.
- **Restent à confirmer à l'usage :** les chaînes en 1440p, les longues sessions, et le blocage d'une vraie pub au milieu d'une rediffusion.

## Réglages

Tout marche sans rien régler. Pour changer un réglage : sur twitch.tv, ouvrir la console (**F12**, onglet **Console**), coller la ligne, appuyer sur Entrée, puis recharger la page.

| Ce que tu veux | Ligne à coller |
|---|---|
| Revenir au moteur d'avant la 39.0.0 | `localStorage.setItem('matteo12sa_liveTable', 'false')` |
| Recharger le lecteur à chaque fin de pub, comme avant la 38.3.0 | `localStorage.setItem('matteo12sa_nativeAdEnd', 'false')` |
| Laisser Twitch baisser la qualité d'un onglet caché | `localStorage.setItem('matteo12sa_backgroundQuality', 'false')` |
| Laisser passer la pub qui rétrécit le stream | `localStorage.setItem('matteo12sa_blockShrinkAds', 'false')` |
| Laisser passer les pubs fixes | `localStorage.setItem('matteo12sa_blockDisplayAds', 'false')` |

Pour revenir au réglage normal, même chose avec `localStorage.removeItem('…')` et le nom du réglage, par exemple `localStorage.removeItem('matteo12sa_liveTable')`. Les autres réglages, un par correction, sont dans le [journal des versions](.github/CHANGELOG.md).

Si la console refuse de coller, elle indique la phrase à écrire d'abord pour l'autoriser.

## La console (F12)

Les lignes du script commencent par **MATTEO12SA**, en violet. Par défaut, seules les lignes utiles s'affichent :

| Ligne | Ce que ça veut dire |
|---|---|
| `Twitch Ad Block 39.0.0 chargé` | Le script est actif. |
| `Pub détectée sur … (mid-roll)` | Twitch envoie une pub. |
| `Pub bloquée, flux de secours : mobile_feed` | La pub est remplacée par un flux sans pub. |
| `Fin de la pub (37 s de blocage)` | Le direct normal reprend. |
| `Retour au direct sans rechargement (retard 1.4 s)` | La pub est finie sans coupure, à 1,4 seconde du direct. |
| `Rechargement du lecteur` | Le lecteur est relancé : chaîne en HEVC ou AV1, plus de 7 secondes de retard sur le direct, ou lecteur bloqué. |
| `Pub en incrustation empêchée sur …` | La pub qui rétrécit le stream est retirée. |
| `Pubs fixes refusées à la source (dont la pub à la pause)` | Les pubs fixes sont refusées. |
| `Pub VOD bloquée (…)` | Une pub de rediffusion est filtrée. |

> [!WARNING]
> **`Une pub semble passer sans être bloquée : copie ces lignes pour la signaler`** (en orange) : une pub est peut-être passée, souvent après un changement de Twitch. Copie cette ligne et les suivantes dans un [signalement](https://github.com/MATTEO12SA/Twitch-Ad-Block-Directs-VOD/issues).

**Ces lignes ne viennent pas du script**, et sont sans danger :

- `[Violation] Permissions policy violation: unload is not allowed` : Twitch ou une autre extension.
- `api.betterttv.net … 404` : BetterTTV cherche les emotes d'une chaîne qui n'en a pas.
- `ERR_BLOCKED_BY_CLIENT` : le bloqueur de pubs du navigateur (uBlock Origin par exemple) a bloqué une demande.

Le nom du script peut apparaître à côté de ces erreurs : les demandes de la page passent par lui, mais il ne les cause pas.

**Journal détaillé :** `matteo12saDebug()` affiche tout ce que fait le script (en anglais), `matteo12saDebug(false)` revient aux lignes courtes. Le choix est gardé.

## Signaler un problème

Ouvrir un [signalement](https://github.com/MATTEO12SA/Twitch-Ad-Block-Directs-VOD/issues) avec :

- la version du script et le navigateur ;
- les autres extensions et scripts actifs ;
- direct ou rediffusion, la chaîne, et le moment où ça arrive ;
- les lignes **MATTEO12SA** de la console, de préférence avec le journal détaillé.

> [!CAUTION]
> Ne jamais publier de cookies ni de jetons de connexion (« token »).

## Pour aller plus loin

- [Journal des versions](.github/CHANGELOG.md) : chaque changement, ce qu'il a donné sur Twitch, et comment le désactiver.
- [Tests et validation](.github/checks/README.md) : comment le script est vérifié avant chaque version.

## Crédits

Projet indépendant, fondé sur le script vaft de [pixeltris/TwitchAdSolutions](https://github.com/pixeltris/TwitchAdSolutions), avec :

- depuis la 38.0.0, le moteur des directs de son fork [ryanbr/TwitchAdSolutions](https://github.com/ryanbr/TwitchAdSolutions) (vaft 68.5.7, licence MIT) ;
- des corrections qui reprennent l'approche de [Helli24/TwitchAdSolutions](https://github.com/Helli24/TwitchAdSolutions) et [xBandaku/TwitchAdSolutions](https://github.com/xBandaku/TwitchAdSolutions) (licence MIT) ;
- le refus des pubs fixes, d'après [scamorza/TwitchAdBlock](https://github.com/scamorza/TwitchAdBlock) et [0rpi/twitch-adblock-userscript](https://github.com/0rpi/twitch-adblock-userscript) (licence MIT) ;
- les flux de secours demandés comme un autre spectateur, et l'idée de la table des numéros du direct (39.0.0), d'après scamorza/TwitchAdBlock.

Chaque reprise est signalée dans le [journal des versions](.github/CHANGELOG.md). [Crédits d'origine](https://github.com/cleanlock/VideoAdBlockForTwitch#credits) · [Licence MIT](LICENSE)

Projet sans lien avec Twitch, fourni tel quel, sans garantie.
