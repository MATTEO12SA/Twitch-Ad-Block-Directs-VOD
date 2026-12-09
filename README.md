# Twitch Ad Block Directs & VOD

**Par MATTEO12SA · Pour Violentmonkey · Version 38.4.0**

Un userscript pour bloquer les publicités des directs Twitch avec VAFT et filtrer certains formats publicitaires vidéo avant et pendant les rediffusions.

**[Installer ou mettre à jour le script](https://raw.githubusercontent.com/MATTEO12SA/Twitch-Ad-Block-Directs-VOD/main/vaft.user.js)** · [Signaler un problème](https://github.com/MATTEO12SA/Twitch-Ad-Block-Directs-VOD/issues) · [Historique des versions](.github/CHANGELOG.md)

## Installation

1. Installer [Violentmonkey](https://violentmonkey.github.io/get-it/).
2. Garder une seule version de VAFT active. Désactiver les anciens scripts TwitchAdSolutions et l'ancien complément **VOD VAST - test** s'il est encore installé.
3. Cliquer sur **Installer ou mettre à jour le script**, puis confirmer dans Violentmonkey.
4. Vérifier la version **38.4.0**, puis recharger Twitch.

Si le lien affiche uniquement du code, copier son contenu dans l'éditeur de l'entrée existante **TwitchAD VAFT MATTEO12SA**, remplacer l'ancien code, enregistrer puis recharger Twitch. Le nom et le namespace restent identiques pour conserver cette entrée lors des mises à jour.

**TwitchNoSub est un script distinct.** Le garder actif si la lecture de vos rediffusions en dépend ; il n'est pas inclus ici.

## Ce qui est pris en charge

- **Directs :** moteur vaft 68.5.7 du fork [ryanbr/TwitchAdSolutions](https://github.com/ryanbr/TwitchAdSolutions), repris avec des corrections documentées dans le [journal des versions](.github/CHANGELOG.md) et le bandeau « Pub bloquée ». Il cherche d'abord un flux de secours en qualité source et garde le 360p en dernier recours.
- **Flux de secours :** depuis la 38.1.0, le flux de secours est renuméroté sur le direct, pour éviter l'image figée au début d'une pub (depuis la 38.1.1, d'après le numéro que Twitch donne à chaque morceau du direct, plus juste que l'heure). Quand Twitch met des pubs sur tous les flux de secours, le script garde le même flux sans recharger le lecteur pendant la pub. Une pub dans un flux que le script ne suivait pas recharge le lecteur, deux fois au plus en 10 minutes. Chaque changement se désactive seul : voir le [journal des versions](.github/CHANGELOG.md).
- **Depuis la 38.2.0 :** les derniers morceaux d'une pub, restés dans la playlist après la fin de son annonce, sont remplacés eux aussi ; le message de pub de Twitch n'apparaît plus sur la vidéo vide ; un serveur qui ne répond pas est abandonné au bout de 8 secondes ; une erreur du moteur vidéo de Twitch ne recharge plus une vidéo qui continue de lire ; une pause faite avec les touches multimédias, onglet caché, n'est plus annulée ; rien n'est rechargé hors connexion. Le détail, et comment désactiver chaque changement : [journal des versions](.github/CHANGELOG.md).
- **Fin de pub sans rechargement :** depuis la 38.3.0, quand un seul flux de secours propre a porté toute la pub, le lecteur continue sur le direct au lieu d'être rechargé : plus d'arrêt d'environ 1 seconde ni de passage en 360p à la fin de la pub. Il se rapproche aussi du direct en avançant dans la vidéo déjà téléchargée (cela fige parfois l'image 0,2 à 0,3 seconde : environ 1 fin de pub sur 20). Le rechargement reste fait quand il le faut (plus de 7 secondes de retard, lecteur qui charge, pas de secours propre…). Pour recharger à chaque fin de pub comme avant : `localStorage.setItem('matteo12sa_nativeAdEnd', 'false')` dans la console, puis recharger.
- **Pub sur tous les flux (depuis la 38.4.0) :** depuis décembre, Twitch met la pub sur tous les flux de certains comptes et garde le bloc de pub environ 32 secondes après sa fin. Le script lit le moment où Twitch remet le direct : l'image revient environ 3 secondes après la pub, sans rechargement (un rechargement peut relancer une pub), et rien n'est rejoué en boucle pendant la pub. Quand seul le flux de secours en 360p n'a pas la pub (le cas le plus fréquent), la qualité normale revient 7 à 9 secondes après la pub, au lieu d'environ 40, sans rechargement. Pendant la pub elle-même, l'image reste figée : aucun bloqueur ne sait l'éviter. Après ces pubs, le lecteur reste à environ 5 secondes du direct, au lieu d'environ 2 : seul un rechargement rattraperait ce retard. Le détail, et comment désactiver chaque changement : [journal des versions](.github/CHANGELOG.md).
- **Onglet en arrière-plan :** Twitch baisse la qualité d'un direct dont l'onglet est caché (360p après environ une minute). Depuis la 38.0.6, le script l'en empêche : la qualité reste celle choisie. Pour garder le comportement de Twitch : `localStorage.setItem('matteo12sa_backgroundQuality', 'false')` dans la console, puis recharger.
- **Qualité « Auto » :** depuis la 38.1.1, elle reste « Auto » après une pub. Quand le lecteur est quand même rechargé, il repart comme à chaque chargement de page en « Auto » : 2 à 3 secondes en basse qualité, puis il remonte. Avant, le rechargement de fin de pub la fixait sur la qualité du moment (par exemple 720p60).
- **Rediffusions et highlights :** filtrage ciblé des demandes VAST 3 de pré-roll et de mid-roll, sans bandeau supplémentaire. Depuis la 37.0.8, il s'applique aussi aux highlights et aux rediffusions lancées sur la page d'une chaîne.
- **Pub qui rétrécit le stream :** depuis la 38.0.7, l'annonce que Twitch glisse dans la playlist pour réduire le stream dans un coin à côté d'une pub est retirée avant d'arriver au lecteur. Pour garder le comportement de Twitch : `localStorage.setItem('matteo12sa_blockShrinkAds', 'false')` dans la console, puis recharger.
- **Pubs fixes et pub à la pause :** depuis la 38.0.8, le gestionnaire de pubs de la page Twitch est réglé pour refuser les pubs fixes (dont celle qui s'affiche quand on met en pause un direct ou une VOD), avec l'interrupteur que Twitch utilise pour ses abonnés Turbo. Si ce refus ne prend plus, la demande de pub à la pause reçoit quand même une réponse « pas de pub ». Pour garder le comportement de Twitch : `localStorage.setItem('matteo12sa_blockDisplayAds', 'false')` dans la console, puis recharger.
- **Son coupé :** depuis la 38.0.7, si tu coupes le son avec le lecteur (bouton, curseur ou touche « m »), il reste coupé après les pubs.
- **Limites :** les autres formats publicitaires ne sont pas ciblés. Certaines publicités peuvent encore passer.

Depuis la 38.0.2, le moteur des directs est nouveau ; le filtre VOD de la 37.0.8 est inchangé. Le script a été essayé sur Twitch : directs avec coupures simulées, VOD, highlights, et cohabitation avec TwitchNoSub. **Restent à confirmer à l'usage : les chaînes en 1440p, les longues sessions, et pour les VOD le blocage d'une vraie coupure mid-roll.** [Détails de validation](.github/checks/README.md).

## Console (F12)

Les lignes du script commencent par une balise violette **MATTEO12SA**, pour les repérer parmi celles de Twitch.

- **Par défaut**, seules les lignes utiles s'affichent : version chargée, pub détectée, pub bloquée, fin de la pub, rechargement du lecteur, pub VOD bloquée, pub en incrustation empêchée, pubs fixes refusées à la source, pub à la pause bloquée, et les problèmes.
- **Alarme « pub ratée » :** depuis la 38.0.9, si une pub semble passer sans être bloquée (par exemple après une mise à jour de Twitch), une ligne orange l'écrit : « Une pub semble passer sans être bloquée : copie ces lignes pour la signaler ». Les lignes suivantes donnent l'indice et ce qu'il faut pour corriger le script : les copier dans un [signalement](https://github.com/MATTEO12SA/Twitch-Ad-Block-Directs-VOD/issues). Elle ne cache ni ne bloque rien.
- **Démarrage tardif :** si le script démarre après le lecteur de Twitch, il recharge le lecteur, puis la page si nécessaire (une fois au plus toutes les 10 minutes par onglet), et l'annonce en orange.
- **Journal détaillé :** taper `matteo12saDebug()` dans la console. `matteo12saDebug(false)` revient au mode court. Le choix est conservé.

## Mises à jour et aide

Les mises à jour automatiques proviennent de la branche `main` de ce dépôt et sont recherchées périodiquement par Violentmonkey. Le lien d'installation permet aussi une mise à jour manuelle. Recharger Twitch après la mise à jour.

Pour [signaler un problème](https://github.com/MATTEO12SA/Twitch-Ad-Block-Directs-VOD/issues), préciser la version, le navigateur, les scripts actifs et les étapes du problème. Pour une publicité, indiquer s'il s'agit d'un direct ou d'une VOD, et à quel moment elle apparaît, et copier les lignes **MATTEO12SA** de la console (surtout l'alarme « pub ratée » si elle s'affiche). Ne pas publier de cookies ni de jetons de connexion.

## Crédits

Projet indépendant fondé sur [TwitchAdSolutions](https://github.com/pixeltris/TwitchAdSolutions) et, depuis la 38.0.0, sur le moteur des directs de son fork [ryanbr/TwitchAdSolutions](https://github.com/ryanbr/TwitchAdSolutions) (licence MIT), avec un ajout pour les VOD. Certaines corrections reprennent l'approche des forks [Helli24/TwitchAdSolutions](https://github.com/Helli24/TwitchAdSolutions) et [xBandaku/TwitchAdSolutions](https://github.com/xBandaku/TwitchAdSolutions) (licence MIT), et le refus des pubs fixes celle de [scamorza/TwitchAdBlock](https://github.com/scamorza/TwitchAdBlock) et [0rpi/twitch-adblock-userscript](https://github.com/0rpi/twitch-adblock-userscript) (licence MIT) ; elles sont signalées dans le journal des versions. [Crédits d'origine](https://github.com/cleanlock/VideoAdBlockForTwitch#credits) · [Licence MIT](LICENSE).
