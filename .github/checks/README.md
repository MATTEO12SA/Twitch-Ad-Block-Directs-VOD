# Validation et contribution

## Version 39.2.0 — 12 décembre 2026

- `stability.test.cjs` couvre la reprise de qualité, la limite d’une vérification toutes les quatre secondes, la rotation des secours, les cas où aucune demande n’est nécessaire, les résultats incompatibles et les réponses tardives.
- `live-table.cjs` maintient la pub sur la page, libère le secours mobile et vérifie le changement de flux sans nouveau jeton pour ce secours, sans rechargement et sans recul des numéros.
- Trois nouveaux défauts volontaires sont détectés sous Node avec `node mutants.cjs --node-only qualite-sans-delai qualite-trop-loin qualite-reponse-tardive`.
- Essai complémentaire sur le lecteur Twitch avec une publicité simulée de 25 à 70 s et le secours mobile disponible dès 45 s. L’image est revenue en 720p à 55,1 s. Le temps en 360p passe de 45 à 24 s entre les deux essais. Aucun rechargement et aucun des 58 segments marqués comme publicitaires transmis sur la 39.2.0. Un à-coup de 0,30 s a été mesuré au retour. Le critère strict « aucun 360p » reste en échec.

## Version 39.1.1 — 12 décembre 2026

Les commandes rapides sont indiquées dans la section 39.1.0. Les 107 tests Node et les 238 tests navigateur ont réussi en local. Le scénario supplémentaire d’une pub imitée sur Twitch a toutefois relevé 45 s en 360p alors qu’une meilleure qualité revenait pendant la coupure.

- Cinq tests de `stability.test.cjs` échouent sur la 39.1.0 et passent sur la 39.1.1. Ils couvrent un jeton tardif, deux flux sans variante AVC (HEVC et AV1) et deux décalages entre les marqueurs et la vidéo du secours. Dans le cas d’une pub qui perd son marqueur, le premier secours est lu une fois au lieu de sept avant de passer au suivant.
- Dans `live-table.cjs`, deux tests relisent la liste des qualités et suivent les adresses de vidéo avant, pendant et après le passage en AVC. Un troisième attend qu’un secours AV1 redevienne propre quand le lecteur ne dispose d’aucune variante AVC. Le lecteur est simulé, le navigateur exécute le Worker du script.
- Trois nouveaux défauts volontaires sont détectés sous Node. Pour les reproduire, lancer `node mutants.cjs --node-only secours-jeton-tardif secours-sans-avc secours-marqueur-seul`.

## Version 39.1.0 — 12 décembre 2026

**Source à modifier** — [vaft.user.js](../../vaft.user.js). Les anciennes sources du prototype de la table sont obsolètes. Les régénérer écraserait les corrections apportées au script depuis la 39.0.0.

### Contrôles rapides

Depuis `.github/checks`, avec Node.js 22 ou plus récent et Playwright pour les essais navigateur, lancer les commandes suivantes.

```powershell
npm run check
npm test
npm run test:browser
```

| Contrôle | Couverture de la 39.1.0 | Résultat local |
|---|---|---|
| Syntaxe et métadonnées | Version, liens de mise à jour et empreinte du moteur des directs | Conformes |
| Node | [stability.test.cjs](tests/stability.test.cjs) ajoute 16 tests sur les fonctions extraites du script, avec horloge et réseau simulés | 102 sur 102 au total |
| Navigateur | [live-table.cjs](tests/live-table.cjs) et [page-player.cjs](tests/page-player.cjs) couvrent les nouvelles réactions du Worker et du lecteur | 235 sur 235 au total, en 196 s |

- `stability.test.cjs` couvre les secours figés dès l’ouverture ou en cours de lecture, les réponses invalides, une session partagée, le choix de résolution, les requêtes groupées, les changements de `MAP`, les numéros manquants et les réponses tardives.
- `live-table.cjs` exerce le Worker avec une adresse de type `URL`, un premier secours vide ou en erreur réseau, le repli sans numéros, les derniers morceaux de pub sans marqueur et le démarrage HEVC. Il contrôle aussi les réglages de fin de pub et de pub en incrustation.
- `page-player.cjs` vérifie les changements de format demandés à la page, une navigation avant le retour du son, une reprise automatique qui échoue et le franchissement d’un trou dans la vidéo chargée (A35).
- Le faux Twitch désactive la table par défaut pour conserver les essais de l’ancien moteur. Activer explicitement `matteo12sa_liveTable: 'true'` pour tout nouveau scénario qui doit couvrir le comportement courant. Les deux côtés du changement de format sont simulés séparément. Ces essais ne mesurent ni le décodage matériel ni la latence sur Twitch.

### Vérification des tests

Les 135 modifications volontaires de [mutants.cjs](mutants.cjs) ont chacune été appliquées en mémoire et leur syntaxe vérifiée. Sur les sept défauts essayés en conditions de test, les sept ont été détectés. Cinq ont été joués sous Node et deux sur les scénarios navigateur ciblés (`retour-sans-numeros-perdu`, `fin-sans-marqueur`). La campagne complète de 135 défauts n’a pas été exécutée.

```powershell
node mutants.cjs --node-only secours-fige-garde secours-en-double priorite-fps type-de-jeton-libre gql-toute-origine
```

Les sections suivantes décrivent les versions antérieures et leurs résultats à leur date.

## Version 39.0.0 — 9 décembre 2026 (moteur à table, zéro 360p, tri des tests)

La 39.0.0 publie ensemble le moteur à table (nouveau) et le zéro 360p, préparé comme 38.5.0 et jamais publié seul.

### Moteur à table

Le moteur des directs écrit lui-même la playlist donnée au lecteur, à partir d'une table des numéros que Twitch donne à chaque morceau du direct (`#EXT-X-TWITCH-LIVE-SEQUENCE`), une par qualité. L'idée vient de scamorza/TwitchAdBlock 2.3.0 (licence MIT), le code est écrit ici. Il a été mis au point hors dépôt pour la 39.0.0, puis vérifié dans le dépôt.

| Comportement de la table | Test (`live-table.cjs`, la table en marche) | Bugs exprès |
|---|---|---|
| La page donne le rythme : aucun numéro au-delà de ce qu'elle a listé (`mainEdge`) | pub portée par `mobile_feed`, et pub portée par le 360p : jamais un numéro que la page n'a pas encore listé | `table-sans-rythme` |
| Coupure (`EXT-X-DISCONTINUITY`) entre deux flux, un seul domaine par segment | pub portée par le 360p : une coupure entre les segments de la page et ceux du secours ; partout : un segment ne change jamais de domaine | `table-sans-coupure` |
| Après une pub à vidéo vide, droit au direct (`skipTo`) | pub de décembre sur tous les flux : dès que Twitch liste 2 segments du direct après la pub, la playlist n'a plus que du direct | `table-sans-saut` |
| Contrôle de fin de pub de la page (`post-ad`) après une pub portée entière par un secours | pub portée par `mobile_feed` : exactement un `post-ad`, et aucun autre rechargement | `table-sans-controle-fin` |
| Une autre qualité sans pub ne termine pas la pub (`otherInBreak`, 6 s) | la 360p de la page lue une fois, propre, pendant la pub : aucune fin avant la vraie, puis une seule | `table-autre-qualite-ignoree` |
| Pendant la pub, les annonces d'avance ne sont pas prises (elles peuvent nommer la pub sous des numéros du direct) | annonce de la pub lue deux fois, secours lent : le lecteur ne reçoit aucun segment de pub ; pub de décembre sur tous les flux | `table-annonces-pub-prises` |
| Après la pub, tant que Twitch la liste encore, l'annonce d'avance du direct est donnée | pub de décembre, secours propres : une annonce d'avance pendant la pub finie encore listée | `table-annonces-refusees-apres-pub` |
| L'annonce d'avance d'un flux de secours n'est donnée que pendant la pub | chaîne sans faible latence (`mainLookAhead`), après la pub : aucune annonce d'avance donnée | `table-annonce-secours-hors-pub` |
| Lecteur HEVC ou AV1 : passage en AVC avant toute vidéo vide (la vidéo vide est en AVC : erreur #3000 ou #4000 sur un décodeur HEVC, relevée par scamorza et ryanbr) | lecteur HEVC 1440p, tous les secours avec pub : un seul rechargement, complet, et aucune adresse de pub dans les playlists données | `table-hevc-vide-avc` |

- **Écrits par une deuxième session**, qui a aussi comparé la 39.0.0 aux autres bloqueurs (lus comme données) : `live-table.cjs` et ses 9 bugs exprès, tous vus, chacun lancé directement sur `live-table.cjs` (environ 90 s par copie). Deux défauts trouvés par cette comparaison sont corrigés : la vidéo vide (AVC) donnée à un lecteur HEVC ou AV1, et des séances de secours neuves toutes les 4 s quand tous les secours ont une pub (gardées maintenant jusqu'à 60 s de pub chacune, comme `KeepBackupSessions`). Trois autres idées attendent une version suivante (voir le journal des versions).
- **Outils :** `mutants.cjs` accepte, pour une copie, les fichiers à essayer d'abord (4e champ). Les bugs de la table vont d'abord à `live-table.cjs`, le seul fichier qui met la table en marche.
- **Faux Twitch :** `mainLookAhead` (playlists de la page sans annonce d'avance, comme une chaîne sans faible latence).
- **Pas de bug exprès pour la `MAP` d'une ligne vide** (une ligne vide n'annonce plus le `#EXT-X-MAP` de la pub) : le faux Twitch donne la même `MAP` à la pub et au direct, aucun test ne peut le voir.
- **Limite connue, non vérifiée** : dans le faux Twitch, la playlist deux relevés avant le premier segment de pub l'annonce déjà d'avance, sans marque de pub ; la table la prend, comme le moteur de la 38.5.0 laisse passer une playlist sans pub. Pas vérifié sur une vraie capture (leurs adresses changent d'un relevé à l'autre).
- **Les autres tests gardent le moteur de la 38.5.0** : `fake-twitch.cjs` met `matteo12sa_liveTable` à `'false'` par défaut. Ce moteur reste dans le script, pour un flux sans numéros et pour l'interrupteur. `live-table.cjs` met `'true'`.
- **Une course corrigée dans `live-faults.cjs`** (vue sur GitHub, sur la PR) : le premier test (jetons refusés, flux de secours absents) ouvrait le faux Twitch avec les flux ouverts d'avance. Si ceux-ci étaient prêts avant la panne simulée, un flux propre portait la pub, et le rechargement attendu à la fin ne venait pas. Il les coupe maintenant, comme les autres tests de la recherche faite pendant la pub. Reproduit en local en laissant ces flux s'ouvrir d'abord : échec avant, réussite après.
- **Changement 22 de `engine.test.cjs`** : la table, décrite dans la liste en tête du test, et la nouvelle empreinte.
- **Rejeu des 4 vraies captures de ryanbr** (`registre\rejouer.cjs`, lues comme données) : 4 sur 4 sans pub donnée au lecteur, 16 à 27 segments vides à la place de la pub.
- **Sur le vrai Twitch (9 déc., `resultats\2026-12-09_table-paires`)** : paires (`experiences\zero360\paire.ps1`), la 38.5.0 et la table en même temps sur la même chaîne, pub imitée dans le vrai lecteur. Trois défauts trouvés ainsi, puis corrigés, chacun avec un test du faux Twitch :
  - le 360p restait 25 s après la pub, et une fausse fin de pub venait de la qualité 360p de la page, laissée propre par le banc : la table ne donne plus un numéro que la page n'a pas listé, et une pub ne finit que si aucune autre qualité lue depuis 6 s ne l'a encore ;
  - après la pub, plus aucun morceau annoncé d'avance pendant 25 s : ceux d'un flux de secours seulement pendant la pub, ceux de la page dès que la pub est finie ;
  - après une pub à vidéo vide, l'image figée 4 s de plus : les numéros vides avant le premier morceau du direct quittent la playlist.
- **Après les deux défauts de la comparaison, corrigés** : `npm test` 86 sur 86 ; `npm run test:browser` 226 sur 226 et 1 « à faire », en 186 s ; paires refaites sur 3 cas (`-7`, et `-8` pour `secours-tous-pub`, dont l'essai `-7` de la table est non valable : la page n'a jamais montré de vidéo, avant même la pub) : égal ou mieux que la 38.5.0, comme `-4`.
- **Mesure finale** (un essai par cas, `-4`) : voir le journal des versions. Égal ou mieux que la 38.5.0 dans les 4 cas ; le prix, environ 6 s de retard après la pub simulée sur toutes les sources (la 38.5.0 rechargeait). Deux essais rejetés (`-5`, `-6`) : sans coupure autour de la vidéo vide (aucune différence), et la vérification de la page aussi après une vidéo vide (un rechargement de plus, aucun gain).

### Tri des tests (9 décembre 2026, script inchangé)

Le passage navigateur prenait 649 s, dont 10,8 min pour `page-player.cjs` seul : `node --test` lance les fichiers en même temps, mais les blocs d'un même fichier à la suite.

- **`page-player.cjs` coupé en 4 fichiers**, sans retirer ni changer un test :
  - `page-player.cjs` : côté page, et la phase 2 ;
  - `page-player-end.cjs` et `page-player-end-2.cjs` : les 24 cas de fin de pub de la 38.3.0, en deux moitiés ;
  - `page-player-mark.cjs` : la 38.4.0, côté page ;
  - aides communes dans `page-player-common.cjs`.
- **`held-break.cjs`** : 4 tests rejouaient chacun la même pub de 30 s. Elle est jouée une fois et partagée, et chaque test garde son nom et ses vérifications : 154 → 121 s.
- **Résultat** : 184 et 185 s au lieu de 649 s (deux mesures, machine de 16 cœurs, 210 réussis, 1 « à faire »). Sur GitHub (4 cœurs, 3 fichiers à la fois), le gain est moindre.
- **`mutants.cjs`** suit le découpage : chaque copie passe les fichiers dans l'ordre et s'arrête au premier qui la voit.
- **Hors dépôt**, la batterie sur le vrai Twitch passe de 36 à 22 scénarios ; `lancer-tout.ps1 -Rapide` en lance 6 en environ 9 min (raisons dans `LISEZMOI.md`, « Tri du 9 décembre 2026 »).

### Zéro 360p (préparé comme 38.5.0) : flux de secours à part, `mobile_feed` d'abord

Le cas visé : Twitch met la pub sur tous les flux de secours en qualité normale de certains comptes, et la pub passait en 360p. Depuis décembre, Twitch décide de la pub à l'ouverture d'une séance de lecture, pour le spectateur qui la demande ; les flux de secours étaient demandés avec l'identité et la séance de la page. L'idée du spectateur à part vient de scamorza/TwitchAdBlock 2.3.0 (licence MIT, ticket 24 du 4 au 7 décembre : la version 2.2.4 demandait `mobile_feed` avec l'identité de la page, et tous les flux avaient la pub). Elle est reprise sans son code, vérifiée ici sur le vrai Twitch, puis complétée. Tous les essais sont faits sans compte (jamais celui de l'utilisateur), dans `outils-test-twitch`.

| Changement | Défaut de la 38.4.0 | Test (`zero-360p.cjs`, échec sur la 38.4.0) | Bugs exprès |
|---|---|---|---|
| Jetons de secours demandés comme un spectateur à part (`BackupAsOwnViewer`) | Les jetons partaient avec le compte, l'identifiant d'appareil, le jeton d'intégrité et la séance de la page : pour Twitch, le même spectateur, donc la même pub | ni compte, ni intégrité, ni séance de la page ; un identifiant d'appareil à soi ; une séance de lecture (`play_session_id`, `p`) à chaque master de secours ; garde : l'interrupteur rend l'identité et la séance de la page | `secours-avec-identite`, `secours-compte-envoye`, `secours-meme-seance`, `interrupteur-anonyme-perdu` |
| Repli sur l'identité de la page quand Twitch refuse | — | HTTP 403, et jeton qui ne peut pas regarder (direct pour abonnés) : ce type est redemandé avec l'identité de la page, les autres restent à part ; `page-player.cjs` A33 : c'est l'identité de Twitch qui sert, jamais celle d'un autre service | `refus-sans-repli`, `refus-jeton-interdit-accepte`, `refus-tous-types` |
| Secours `mobile_feed` (application Android) en premier | Absent | demandé en premier avec la plateforme `android` ; il porte la pub quand tous les types web l'ont ; garde : l'interrupteur le retire, et la pub passe alors en 360p | `mobile-feed-en-web`, `mobile-feed-retire`, `interrupteur-mobile-feed-perdu` |
| Secours ouverts d'avance (`WarmBackupTypes`, `keepBackupsReady`), jamais lus avant la pub | Ouverts au début de la pub : 2 à 3 s de recherche | `mobile_feed` et `site` ouverts (jeton et master) avant la pub, aucune de leurs playlists lue avant elle, la pub les trouve sans nouveau jeton ; rouverts après 8 min ; jetés à la fin de la pub, puis rouverts ; rien quand le jeton de la page dit « pas de pub » (Turbo, abonnement) ; garde : interrupteur | `secours-froids`, `secours-chaud-lu`, `secours-garde-apres-pause`, `secours-chaud-jamais-rouvert`, `secours-chaud-turbo` |
| Qualité normale d'abord (`FullQualityFirst`) | Une fois la qualité normale vue avec une pub, le 360p passait devant jusqu'à la fin de la pub, puis au début de la suivante (`FastAutoplayFirstTry`) | le 360p est quitté au premier relevé où `mobile_feed` est propre ; la pub suivante lit d'abord la qualité normale ; garde : l'interrupteur rend le 360p jusqu'à la fin de la pub | `360p-devant`, `360p-rapide` |

- **Sur le vrai Twitch, sans compte (9 déc.)** :
  - indépendance des secours, mesurée dans le vrai lecteur (`e2e-ux.cjs`, `UX_BACKUP_DUMP`) : leurs demandes de jeton ne portent que `Client-ID`, `Client-Version` et un identifiant d'appareil à elles, sans cookie ; leur séance de lecture est la leur. Seuls l'adresse IP et `acmb` (version et adresse de la page) restent partagés. Un essai sans compte reproduit donc exactement leur situation ;
  - preuve (`sondes\probe-preuve-feed.cjs`, 28 chaînes, 7 types × avec ou sans identifiant d'appareil) : 34 vraies pubs de début de séance sur les types web, et au même moment sur la même chaîne `mobile_feed`/android était propre 34 fois sur 34 ; aucune pub sur lui de tout le relevé. Sans compte, `site`/web sans identifiant d'appareil et `embed`/web avec un identifiant reçoivent une pub environ 2 fois sur 3 ;
  - qualités : `mobile_feed` propose exactement les mêmes que `site` sur les 26 chaînes lues (toutes en AVC). Aucune chaîne en HEVC ou AV1 n'était en direct pour comparer (`sondes\probe-echelle-hevc.cjs`, deux essais) ; le choix de la variante est le même que pour `site` ;
  - lecture d'avance : un flux web ouvert une minute avant et jamais lu a reçu sa pub d'ouverture à sa première lecture (sur une chaîne sur deux) ; `mobile_feed` était propre, lu ou non. Sans compte, aucune vraie pub de milieu n'est arrivée (40 min sur 26 chaînes, puis quelques minutes sur 30 avec `sondes\probe-lecture-chaude.cjs`) : on ne peut pas mesurer ici si un flux lu d'avance reçoit la pub suivante. Le script suit donc la règle de scamorza, qui marche chez des spectateurs connectés : un flux de secours n'est lu que pendant la pub, puis jeté.
- **Tests adaptés, sans changer ce qu'ils vérifient** : `mobile_feed` est désormais le premier type (les tests du jeton lent, de la playlist qui ne répond pas et des refus le visent). Les secours ouverts d'avance portent une pub même quand ses jetons sont refusés : les tests d'une pub sans secours, ou avec le seul 360p, les coupent (`COLD`, `matteo12sa_warmBackups = false`). A33 passe par le repli : le jeton à part est refusé (`fail.anonymous`), et celui redemandé doit porter l'identité de Twitch.
- **Faux Twitch** : la pub sur certains types de secours seulement (`backupAdsTypes`), le refus d'un jeton à part (HTTP ou jeton « interdit », dont usher refuse le master), et pour chaque demande ses en-têtes, sa plateforme, sa séance et son `p`. L'adresse du master principal porte une séance, comme celle du vrai lecteur.
- **Réglages pour couper chaque changement** (`localStorage`, valeur `'false'`) : `matteo12sa_backupAsOwnViewer`, `matteo12sa_mobileFeedBackup`, `matteo12sa_warmBackups`, `matteo12sa_fullQualityFirst`.

## Version 38.4.0 — 8 décembre 2026 (pub sur tous les flux : fin sur la marque du direct)

Pour le format de fin de pub que Twitch sert depuis décembre (vraies captures de ryanbr des 2 et 3 décembre, licence MIT, lues comme données). Après la dernière pub, Twitch marque la source « live » (`twitch-stream-source`), mais garde les pubs finies en tête de la playlist environ 32 s, pendant que le direct s'empile derrière, puis les retire d'un coup. Le faux Twitch imite ce format (`state.heldBreak`) : `tests/held-break.cjs` le joue côté Worker, `page-player.cjs` côté page. Chaque changement a un test qui **échoue sur la 38.3.0** pour la raison attendue, et des bugs exprès qui vérifient que ces tests le gardent.

| Changement | Défaut de la 38.3.0 | Test (échec sur la 38.3.0) | Bugs exprès |
|---|---|---|---|
| Fin de pub sur la marque du direct (`LiveMarkerBreakEnd`) | La pub finissait quand Twitch retirait le bloc, 12 relevés plus tard | `held-break.cjs` : au plus 3 relevés après la marque, pub sur tous les flux ou secours propre ; gardes : une deuxième pub 4 s après la première, pas de marque (format d'avant décembre) | `marque-direct-ignoree`, `marque-direct-pub-suivante`, `restes-comptes-pub` |
| Bloc de pub fini retiré de la playlist donnée au lecteur (`EarlyAdRelease`) : direct, secours dont la pub finit d'abord, et hors coupure | Le bloc vidé restait listé ; une page ouverte pendant ces 32 s y voyait une nouvelle pub et cherchait un secours | `held-break.cjs` : chaque morceau garde son numéro, la numérotation ne recule jamais, jusqu'au retrait de Twitch et après ; `live-faults.cjs` : playlist qui commence par des pubs finies, aucun secours demandé | `liberation-off`, `liberation-secours-off`, `liberation-numeros`, `liberation-secondes`, `liberation-pas-suivie` |
| Pas de rechargement à la fin de ces pubs (`SkipReloadAfterRelease`) | Un rechargement complet : une nouvelle session, à laquelle Twitch peut donner sa pub | `held-break.cjs` ; `page-player.cjs` (lecteur à 2,5 s du direct) ; garde : HEVC passé en AVC, rechargement gardé | `rechargement-apres-liberation`, `liberation-apres-avc` |
| Pas d'avance après une pub à image vide (`keepPlace`) | — (rechargement complet). La 38.4.0 d'avant le 8 déc. avançait de 3,4 s, et le lecteur de Twitch repartait du premier morceau après la pub (9,3 s de retard) | `page-player.cjs` : 5 s du direct, 4,5 s téléchargées, ni avance ni rechargement ; garde : après un secours propre, l'avance de la 38.3.0 reste ; `held-break.cjs` : la consigne part avec la fin de pub, seulement après une image vide | `avance-apres-image-vide`, `avance-apres-retrait`, `avance-message-perdu` |
| Saut du trou laissé par la pub (`releaseGapSeek`) | Lecteur figé devant le trou jusqu'à un rechargement complet | `page-player.cjs` : 3 s après la marque, avance au début de la suite déjà téléchargée ; marque et fin de pub proches ; gardes : rien de téléchargé après le trou, toujours figé après le saut (rechargement 3 s plus tard), pause de la personne, interrupteur | `saut-trou-jamais`, `saut-trou-message-ignore`, `saut-trou-en-pause`, `saut-trou-sans-suite`, `saut-trou-en-boucle` |
| Pas de secondes rejouées pendant la pub (`NoReplayWhileAllAds`, Helli24 68.18.0) | Le dernier morceau du direct redonné à chaque relevé : une boucle, avec le son | `held-break.cjs` | `reprise-en-boucle` |
| Console exacte | « passage en 360p » même quand le secours donnait du 160p ; « Fin de la pub (38 s) » lu comme la durée de la pub | `live-faults.cjs` : lecteur encore en 160p (garde : à 1080p, 360p) ; `live-engine.cjs` : « Fin de la pub (X s de blocage) » | `qualite-annoncee-fausse` |

- **Sur le vrai Twitch (8 déc.)** :
  - le secours de dernier recours (`autoplay`) n'a que 360p30, 160p30 et le son (sonde anonyme `sondes\probe-player-types.cjs`, 4 chaînes). Le script prend la qualité la plus proche de celle du lecteur : 160p pour un lecteur qui y est encore, là où Twitch démarre. Le faux Twitch sert désormais la même échelle ;
  - après une pub à image vide, toute avance dans la vidéo téléchargée fait repartir le lecteur de Twitch du premier morceau après la pub : retard 5,4 → 9,3 s. D'où `keepPlace` ;
  - essai rejeté (`versions\exp-apres-bloc.user.js`, hors dépôt) : avancer plus tard, quand Twitch retire son bloc. Coupure de 10 à 12 s, puis 28 à 30 s de retard, sur 3 chaînes sur 3.
- **Mesure finale (paires sur le vrai Twitch, 8 déc., `2026-12-08_38.4.0-paires-finales`)** : le format de décembre imité sur 3 directs (pub sur tous les flux), la 38.3.0 et cette version en même temps sur la même chaîne :
  - image revenue environ 3 s après la pub, qualité normale 2 s plus tard ; avec la 38.3.0, environ 5 s, puis environ 28 s en 360p et un rechargement ;
  - bandeau « Pub bloquée » retiré 7 s après la pub, contre environ 35 s ; aucun rechargement, contre un par pub ;
  - le prix : ensuite, 4,8 s de retard sur le direct, contre 1,5 s après le rechargement de la 38.3.0 ;
  - les pubs ordinaires (un secours propre, la pub simulée sur tous les flux) se passent comme avec la 38.3.0.
  - le cas le plus fréquent, pub sur tous les flux sauf le secours 360p (`secours-360-garde`, 9 déc., `2026-12-09_38.4.0-paires-360`, 3 chaînes) : qualité normale revenue 7 à 9 s après la pub, sans arrêt ni rechargement. Avec la 38.3.0, le 360p restait jusqu'au retrait du bloc par Twitch, environ 37 s, puis venait un rechargement (arrêt de 0,9 à 1,2 s et encore 2,7 s de 360p), soit la qualité normale au bout de 40 à 41 s. Bandeau retiré au bout de 8 à 9 s, contre environ 37 s. Retard ensuite de 1,7 à 2,4 s, comme la 38.3.0 (1,6 à 2,2 s) : sans image vide, l'avance de la 38.3.0 est gardée ;
  - un fichier téléchargé environ toutes les 2 s pendant la pub, compté d'abord par la batterie comme « secondes rejouées », n'est listé par aucune playlist. C'est un fichier fixe, le même sur toutes les chaînes, que la page de Twitch télécharge à côté de la vidéo, aussi souvent avec la 38.3.0 : il n'est jamais joué. La batterie le compte maintenant à part (`e2e-ux.cjs`).
- **Faux Twitch au format réel, encore** : dans les 4 vraies captures de ryanbr, Twitch annonce chaque pub un relevé avant son premier segment (sa ligne `twitch-stitched-ad`, le passage de la source à la pub et le premier quartile, à la fin de la playlist). Le faux Twitch du format de décembre le fait désormais. Trouvé par le bug exprès `marque-direct-pub-suivante`, que rien ne voyait : sans cette annonce, la marque de la première pub ne suffisait jamais à finir la coupure, même en lisant mal la date des pubs. Avec elle, le test de la deuxième pub 4 s après la première voit le bug (la numérotation recule de 6 segments) et vérifie que la numérotation ne recule jamais.
- **Limite connue, jamais observée** : une deuxième pub 6 ou 8 s après la première, dans la même coupure. La playlist du direct est libérée sur la marque de la première, puis la coupure continue sur un flux de secours avec pub, dont la numérotation commence 6 segments plus bas. Dans les 4 captures, les pubs d'une coupure se suivent sans segment du direct entre elles : rien n'est changé pour ce cas.
- **Test renforcé** : le saut du trou 3 s après la marque doit venir au moins 0,3 s avant la fin de la pub (heure de chaque message du moteur, notée par le faux lecteur). Avant, le saut fait par le contrôle de fin de pub passait aussi : bug exprès `saut-trou-message-ignore`, que rien ne voyait.
- **Bug exprès retiré** : `retour-direct-apres-avc` (38.3.0) ne change rien. Un passage en AVC vient d'un relevé HEVC de la pub, qui retire tous ses segments : la condition « aucun relevé entièrement retiré » garde déjà le rechargement. La garde reste dans le script. En 38.3.0, il avait été compté vu par trois tests d'avance sans rapport avec le HEVC (des échecs de minutage sous la charge).
- **Relectures** : `/code-review` : aucun bug, 4 détails. `/simplify` (4 relecteurs) : la règle « segment de pub encore listé » écrite une seule fois (`listedAdSegmentUrls`), la condition « compté propre sur la marque » nommée une fois (`liveMarkClean`), le test HEVC/AV1 et la consigne de ne pas avancer (`keepPlace`) calculés une seule fois à la fin de la pub, les vérifications copiées de `held-break.cjs` et les lignes de tête du faux Twitch mises en commun. Laissé : les lectures en double d'une même playlist (quelques microsecondes), une fusion des deux libérations du direct (elle changerait le passage de la fin de la coupure).
- **Outils** : `mutants.cjs` laisse 30 min à chaque fichier (`page-player.cjs` seul prenait environ 11 min ; découpé depuis la 39.0.0).
- **Toujours « à faire »** : A35 (`page-player.cjs`).
- **Vérification complète** :
  - 86 tests Node ; 196 tests navigateur, plus A35 « à faire » ;
  - bugs exprès : 104 vus sur 104 (`outils-test-twitch\mutants-etapes.cjs`, 4 copies à la fois ; chaque copie passe par les fichiers de test, et les groupes de `page-player.cjs`, jusqu'au premier qui la voit). Les 3 ratés du premier tour sont traités plus haut. Après `/simplify`, les 29 bugs exprès des parties touchées ont été rejoués sur le code final : 29 vus sur 29, chacun par un test qui le concerne ;
  - batterie longue sur le vrai Twitch (`lancer-tout.ps1 -Long -SkipRepo`, 9 déc., `2026-12-09_0038_v38.4.0`) : 37 scénarios OK sur 37. Les tests du dépôt n'y ont pas été rejoués : ils venaient de passer sur le même code. Dans la session d'une demi-heure : 5 pubs bloquées, aucun rechargement ; mémoire de la page de 87 à 101 Mo ; listes du moteur stables. On y voit deux arrêts de l'image (0,8 s, puis 0,5 s), après des pubs ordinaires, sur le chemin de la 38.3.0, que la 38.4.0 ne change pas. Ailleurs, la batterie de la 38.3.0 en avait aussi, dans d'autres scénarios (réseau, Twitch). L'arrêt de 1,7 s de `tous-flux-pub-garde` est l'avertissement de contenu de la chaîne, accepté par la batterie.
- **Réglages pour couper chaque changement** (`localStorage`, valeur `'false'`) : `matteo12sa_liveMarkerBreakEnd`, `matteo12sa_earlyAdRelease`, `matteo12sa_skipReloadAfterRelease`, `matteo12sa_releaseGapSeek`, `matteo12sa_noReplayWhileAllAds`.

## Version 38.3.0 — 7 décembre 2026 (fin de pub sans rechargement)

Étude du 4 au 7 décembre (prototypes v4 à v6), puis portage dans le script. Chaque changement a un test qui **échoue sur la 38.2.0** pour la raison attendue, et des bugs exprès qui vérifient que ces tests le gardent.

| Changement | Défaut de la 38.2.0 | Test (`page-player.cjs`, échec sur la 38.2.0) | Bugs exprès |
|---|---|---|---|
| Fin de pub sans rechargement (`post-ad`) | Rechargement à chaque fin de pub : environ 1 s d'arrêt, puis 2 s en 360p | secours propre à 2,5 s du direct ; deux pubs de suite ; fin de pub restée listée sans morceaux vides téléchargés ; image dans l'image | `retour-direct-jamais`, `retour-direct-interrupteur`, `pip-a-coup-inutile` |
| Gardes du retour au direct | — (le rechargement couvrait tout) | plus de 7 s de retard ; retard inconnu ou absurde ; lecteur qui charge ; pause de la personne ; sans secours ; pub sur tous les secours ; morceaux vides téléchargés ; HEVC passé en AVC ; secours 360p ; interrupteur ; image figée et lecteur bloqué après un retour | `retour-direct-en-360p`, `morceaux-vides-oublies`, `morceaux-vides-cumules`, `retour-direct-apres-avc`, `retard-ignore`, `retard-absurde-cru`, `retour-refuse-leger` |
| Un seul flux de secours propre pour toute la pub | — (le rechargement couvrait tout) | pas de secours propre au début de la pub, puis un ; secours qui change de type ; chaque fois, la pub propre suivante finit sans rechargement ; et la garde : un seul type d'un bout à l'autre (pubs simulées par `window.simulateAds`) | `secours-entier-ignore`, `secours-manquant-oublie`, `secours-change-oublie`, `secours-entier-cumule` |
| Avance dans la vidéo téléchargée | Le gain de retard venait du rechargement | trois avances exactes (faible latence et latence normale) ; trop peu de réserve ; avance qui ne suffirait pas | `avance-sans-reserve`, `avance-latence-normale`, `avance-inutile`, `avance-minuscule` |
| HEVC : pas de rechargement anticipé dans les 3 s qui suivent un rechargement (ryanbr 68.5.95, MIT) | Deux rechargements de suite au début de la pub | HEVC passé en AVC : un seul rechargement pendant la pub | `rechargement-anticipe-double` |

- **Mesures sur le vrai Twitch qui fixent les réglages** (sondes en lecture seule, 4 au 7 déc.) :
  - le flux de secours propre est la même vidéo que le direct (mêmes morceaux, même heure) : rien à vider à la fin de la pub ;
  - le lecteur donne son retard sur le direct (`getLiveLatency`), environ le tampon + 0,2 s ; la plage `seekable` est toujours vide ; la vitesse de lecture est remise à 1 par le lecteur, donc accélérer ne marche pas ;
  - un lecteur neuf garde en médiane 1,1 s d'avance en faible latence et 3,6 s sinon (environ 30 fins de pub) : c'est ce que l'avance garde. Avec 1,4 s et 4 s (premier réglage), le retard moyen après la pub était moins bon que celui de la 38.2.0 (1,87 s contre 1,62 s) : réglage corrigé et remesuré.
- **Mesure finale (paires sur le vrai Twitch, 7 déc., `2026-12-07_38.3.0-reglage-paires`)** : 9 scénarios avec pub, deux tours, la 38.2.0 et cette version en même temps sur la même chaîne. 22 fins de pub : arrêt 0,97 → 0,20 s en moyenne, 360p 2,08 → 0,23 s, rechargements 21 → 3, aucun segment de pub servi.
  - Retard après la pub, en médiane : 1,8 s contre 1,6 s en faible latence (2,1 s avant la pub) ; 6,2 s contre 5,3 s en latence normale (4 fins de pub). Les tampons sont presque égaux (1,2 s contre 1,1 s) : le reste de l'écart n'est pas dans le tampon, et seul un lecteur neuf le rattrape. Avancer plus ne le comblerait pas.
  - **Trouvé par cette mesure** : dans le scénario simulé `secours-tous-pub` (`window.simulateAds`, aucun flux propre pendant 21 à 25 relevés, puis un à la fin), les 2 fins de pub sans rechargement ont fini 5 s derrière le direct, avec les plus grandes avances mesurées (3,3 et 3,5 s), et ont eu les deux fois un recul de l'image (0,6 et 1,6 s) et un arrêt (0,2 et 1,0 s). Le retour sans rechargement exige désormais un seul flux propre, du même type, à chaque relevé de la pub (`OneBackupCarriedBreak`) : ce cas rare garde le rechargement de la 38.2.0, dont le résultat est connu. Le changement de type en cours de pub n'a jamais été vu échouer, mais aucun retour sans rechargement n'a été vérifié après un tel changement : il garde aussi le rechargement.
  - **Le coût de l'avance (sonde `outils-test-twitch\sondes\probe-avance.cjs`, sur un direct sans le script, relevé toutes les 0,02 s)** : le recul vient de l'avance elle-même, pas du flux de secours. Le lecteur de Twitch prend l'avance comme un saut : l'image attend 0,02 à 0,2 s ; environ une fois sur huit, il se replace de lui-même environ 0,25 s plus tard, renvoie la dernière ou les deux dernières secondes de vidéo (le recul) et l'image s'arrête 0,2 à 0,3 s. Image et son restent calés. Son propre `seekTo` fait de même (1 sur 5), et aucun recul sans avance. Sur les fins de pub mesurées (deux séries de paires et la batterie complète) : 80 retours sans rechargement, 0 recul sur les 50 sans avance, 4 sur les 30 avec avance. Garder 1,4 s au lieu de 1,1 s n'a pas montré de différence nette (0 sur 16 contre 6 sur 32, trop peu pour conclure) et coûte du retard : réglage gardé, choix de l'utilisateur. La batterie relève l'état de la vidéo toutes les 0,25 s et ne compte pas les pauses : elle voit rarement ces arrêts.
  - La simulation du script (`window.simulateAds`) choisit le d-ième type de la liste, et le type choisi passe en tête : en profondeur 2, le flux change donc de type à chaque relevé. Les tests utilisent la profondeur 1 pour une pub portée par un seul type.
- **Faux lecteur** : il donne son retard (`getLiveLatency`) et dit s'il est en faible latence (`isLiveLowLatency`), comme le vrai.
- **Batterie réelle** : `e2e-ux.cjs` relève aussi les petits à-coups (moins de 0,5 s) autour de chaque fin de pub, et `sondes\bilan-paires.cjs` les additionne.
- **Toujours « à faire »** : A35 (`page-player.cjs`) et A42, prévue pour cette version et repoussée : le faux Twitch ne sait toujours pas produire ce cas.
- **Vérification complète** :
  - 86 tests Node ; 168 tests navigateur, plus A35 « à faire » ; les 2 cas « un seul flux de secours » échouent sur la version d'avant ce correctif ;
  - **85 bugs exprès vus sur 85**, chacun par le test attendu (68 l'un après l'autre, puis 17 à plusieurs à la fois) ;
  - batterie sur le vrai Twitch (`-Long`) : **38 essais sur 38 OK** (`2026-12-07_1829_v38.3.0`), comparée scénario par scénario à celle de la 38.2.0 ; session longue de 30 min avec une pub toutes les 5 min : 0 arrêt, 0 rechargement, retard stable à 1,6-1,7 s ;
  - mémoire : la session longue montait plus qu'en 38.2.0 (+10 Mo contre +1 Mo). Mesurée ensuite en même temps sur la même chaîne pendant 30 min : 38.3.0 +5,5 Mo, 38.2.0 +6,1 Mo, Twitch sans script +5,3 Mo. C'est la page de Twitch ;
  - arrêts aux changements de chaîne (`chaines-en-rafale`) : 1,27 s contre 0,94 s dans les deux batteries, lancées à des heures différentes ; en paire, mêmes chaînes en même temps : 1,48 s contre 1,49 s.
- **Réglage pour couper le changement** (`localStorage`) : `matteo12sa_nativeAdEnd` (valeur `'false'`) : rechargement à chaque fin de pub, comme la 38.2.0.

## Version 38.2.0 — 3 décembre 2026 (phase 2, première partie)

Chaque changement a d'abord reçu un test qui **échouait sur la 38.1.2**, pour la raison attendue. La correction l'a ensuite fait passer, et un bug exprès vérifie que ce test garde le comportement.

| Piste | Défaut de la 38.1.2 | Test (échec sur la 38.1.2) | Bug exprès |
|---|---|---|---|
| A41 | À la fin d'une pub, ses derniers segments restent listés sans marqueur (vraie capture, ryanbr 68.5.66) : le relevé comptait comme propre, et les segments arrivaient au lecteur | `live-faults.cjs`, fin d'une pub sans son marqueur (faux Twitch : `heldAds`) | `fin-de-pub-passe`, `fin-de-pub-comptee`, `fin-de-pub-annonces`, `fin-de-pub-forcee` |
| A43 | `TotalAllStrippedPolls` remis à zéro avant d'être lu : le recalage de fin de pub pouvait être sauté | `engine.test.cjs` : aucun compteur lu après sa remise à zéro, toute la classe de défauts | `compteur-lu-apres` |
| A1 | Playlist principale de secours, playlist de secours et contrôle de la playlist gardée sans délai : le lecteur attendait plus de 17 s | `live-faults.cjs`, une playlist de secours qui ne répond pas (`hangUsher`, `hangMedia`) | `secours-sans-delai`, `controle-sans-reponse-redemarre` |
| A29 | Sur une playlist dont les segments de pub sont vidés, les lignes de pub restaient (message de pub de Twitch) | `live-engine.cjs`, tous les flux de secours ont des pubs | `lignes-pub-gardees` |
| A40 | L'heure du serveur n'était lue que dans le format qu'annonçait l'adresse | `live-faults.cjs`, les quatre croisements adresse × format | `heure-selon-adresse` |
| A39 | L'alarme citait la ligne normale `timestamp` | `engine.test.cjs` et `live-engine.cjs` (texte exact du rapport) | `timestamp-cite` |
| A33 | Identifiants d'un autre service lus sur toute adresse contenant « gql » ; en-têtes `Headers` jamais lus | `page-player.cjs` A33, et garde avec un objet `Headers` | `gql-toute-origine` |
| A15 | Erreur du moteur de Twitch : rechargement immédiat d'une vidéo qui continuait de lire | `page-player.cjs` A15 (et sa garde : image figée, toujours remplacé) | `erreur-moteur-recharge` |
| A34 | Pause faite avec les commandes multimédias, onglet caché : annulée au retour | `page-player.cjs` A34, deux gardes : pause de Twitch, pause du navigateur seul | `pause-touches-oubliee`, `touches-pas-saisie` |
| A4 | Rechargements hors connexion, et essais du lecteur mort gaspillés | `page-player.cjs` A4 (`context.setOffline`) | `hors-connexion-ignore`, `hors-connexion-abandon` |

- **A34, constat sur le vrai Twitch (2 déc., sonde en lecture seule)** : le lecteur n'enregistre **aucune** commande Media Session, seulement le titre. Avec une touche multimédia, c'est donc le navigateur qui met la vidéo en pause, sans passer par Twitch. Le script prend désormais en charge pause et lecture. Il compte ces commandes comme une action de la personne sur le lecteur : la pause qui suit est la sienne (`userPausedByInput`, déjà lu par le contrôle du lecteur mort), et le retour sur l'onglet la respecte. Un gestionnaire que Twitch enregistrerait plus tard compterait de la même façon. Le faux lecteur n'enregistre plus de commandes, comme le vrai, et `window.__browserPause()` imite la pause du navigateur.
- **Relectures** (`/code-review`, `/simplify` à 4 relecteurs) — corrigé ensuite, chaque fois avec son test et son bug exprès :
  - **A41** : une playlist faite seulement de restes de pub terminait la pub (« flux de secours sans direct »), et ses segments annoncés d'avance (des pubs aussi) arrivaient au lecteur. Elle ne passe plus pour un flux mort, et ses annonces sont retirées.
  - **A4** : hors connexion, le rechargement de la page qui active le blocage (démarrage tardif) était abandonné pour de bon. De même, la surveillance du tampon, celle de l'image figée et le rechargement des flux non suivis dépensaient leur essai sans rien faire : ils attendent désormais le retour du réseau.
  - Plus simple : A34 passe par le suivi déjà existant de la pause de la personne, A15 et A34 visent la vidéo du lecteur (`getOwnPlayerVideo`, jamais une vidéo de pub cachée), le délai de 8 s est écrit une seule fois, et les en-têtes ne sont lus qu'une fois.
  - Laissé, volontairement : une seule routine pour vider les pubs (celle des restes de pub ne doit pas rejouer d'anciens segments du direct), le déplacement de la remise à zéro de fin de pub (il agrandirait l'écart avec vaft 68.5.7), un compteur d'essais commun (gros remaniement ; des contrôles ciblés suffisent).
  - Relecture `/ship` : avec A1, le contrôle de la playlist principale gardée prenait un délai dépassé pour un direct qui a redémarré, et oubliait le stream, même en pleine pub. Seule une vraie réponse d'erreur compte désormais (test `live-faults.cjs`, bug exprès `controle-sans-reponse-redemarre`).
- **Repoussée à la 38.3.0** : A42 (retour en 2K/4K après une pub sans segment vidé ni secours retenu). Le faux Twitch ne sait pas encore produire ce cas, et la correction attend un test qui la prouve.
- **Toujours « à faire »** : A35 (`page-player.cjs`).
- **Vérification complète** :
  - 86 tests Node ; 143 tests navigateur, plus A35 « à faire » ;
  - **65 bugs exprès vus sur 65**, chacun par un vrai test ; après la relecture `/ship`, le 66e (`controle-sans-reponse-redemarre`) et 6 voisins revus, 7 sur 7 ;
  - batterie sur le vrai Twitch : **34 essais sur 34 OK** (`2026-12-04_0012_v38.2.0`), dont la chasse aux vraies pubs sur six chaînes, les pubs avec TwitchNoSub, le réseau coupé, le démarrage tardif et les VOD ;
  - session longue de 30 min avec une pub toutes les 5 min : mémoire de la page 86,9 → 88,1 Mo, listes du moteur stables (`2026-12-04_0057_v38.2.0-longue`).
- **Réglages pour couper chaque changement de comportement** (`localStorage`) : `matteo12sa_removeBlankedAdMarkers`, `matteo12sa_workerErrorWatch`, `matteo12sa_holdMediaKeyPause`, `matteo12sa_offlineNoRepair` (valeur `'false'`).

## Faux Twitch au vrai format de la nouvelle adresse (v2) — 2 décembre 2026 au soir (script inchangé, 38.1.2)

Trouvé en revérifiant le plan de la phase 2 : le vrai lecteur de Twitch demande sa playlist principale à la **nouvelle adresse** `/api/v2/channel/hls/`. C'est le cas dans 66 sessions sur 66 des journaux d'essais réels. Toute la batterie tournait pourtant sur l'ancienne adresse et l'ancienne forme.

- **Relevé sur le vrai Twitch**, à partir de deux sources :
  - la sonde en lecture seule `probe-master-format.cjs --v2`, avec un jeton anonyme et les valeurs masquées ;
  - les vraies captures publiées par ryanbr (licence MIT, données seulement).
- **Ce qu'on y voit :**
  - Sur la v2, la playlist principale porte ses champs en `#EXT-X-SESSION-DATA`. Elle commence par `com.amazon.ivs.unavailable-media`. Elle n'a **aucun** groupe `#EXT-X-MEDIA` ni attribut `VIDEO`. Chaque variante est nommée par `STABLE-VARIANT-ID` et `IVS-NAME`, et marquée `IVS-VARIANT-SOURCE` (`source` ou `transcode`), avec un `SCORE`.
  - L'ancienne adresse sert toujours `#EXT-X-TWITCH-INFO` avec ses groupes `#EXT-X-MEDIA`. Le lien entre adresse et format, supposé jusqu'ici, est donc **observé**.
- **Le faux Twitch sert désormais la v2 par défaut** (`USHER`), au vrai format. L'ancienne adresse (`USHER_V1`) reste testée à part.
  - Adresses aux vrais noms d'hôtes : playlists de lecture sur `*.playlist.ttvnw.net`, segments sur `*.j.cloudfront.hls.ttvnw.net`.
  - Les chemins réels sont des identifiants opaques. Le faux Twitch garde des noms lisibles (`main-chunked.m3u8`, `ad-1000.ts`) pour que les tests puissent choisir une variante. Les vrais segments de pub ne se distinguent pas par leur adresse, et le script ne s'y fie jamais.
- **Playlists de lecture** : en plus, `#EXT-X-TWITCH-TOTAL-SECS` et la ligne `twitch-session`. Une pub est écrite comme Twitch l'écrit :
  - son `DATERANGE` `twitch-stitched-ad` (avec `POD-FILLED-DURATION`) au début de la pub ;
  - la source qui passe à la pub, puis revient au direct ;
  - une ligne `twitch-ad-quartile` par segment de pub ;
  - une rupture `#EXT-X-DISCONTINUITY` à chaque passage entre direct et pub.
- **Nouvelle vérification** : sur chaque adresse, la playlist principale arrive au lecteur avec les variantes nommées comme Twitch les nomme. Sur la v2, aucun groupe `#EXT-X-MEDIA` n'est ajouté.
- **Le test HEVC tourne maintenant sur la forme v2.** Non vérifiable ici : la ligne réécrite garde `IVS-NAME` et `STABLE-VARIANT-ID` de la variante HEVC, et l'effet sur le vrai lecteur est inconnu (peut-être l'étiquette de qualité).
- **Réglage** `state.masterForm` (`'v2'` ou `'v1'`) : impose toute la forme de la playlist principale, quelle que soit l'adresse (pour le test « à faire » A40). Le mini-lecteur (`picture-by-picture`) passe aussi par la v2.
- **Laissé pour A29** : l'identifiant d'une pub du faux Twitch change à chaque relevé, alors qu'une vraie pub garde le sien. Rien ne s'y fie aujourd'hui ; à corriger quand une piste comptera les pubs par identifiant.
- **Vérification** (script inchangé) : 85 tests Node et 131 tests navigateur réussis, plus les 5 « à faire » ; **50 bugs exprès vus sur 50** ; après les relectures, les 15 bugs exprès vus par les tests du moteur relancés.

## Tests de la phase 2 et faux Twitch au format réel — 2 décembre 2026 (script inchangé, 38.1.2)

À la demande : tester sans toucher au script pendant qu'il est utilisé quelques jours.

- **Faux Twitch au format réel** :
  - La forme des playlists a été relevée sur le vrai Twitch avec une sonde en lecture seule (jeton anonyme). Seuls les noms des balises et des champs sont lus, les valeurs sont masquées.
  - Le faux Twitch en reprend les lignes, avec des valeurs fictives :
    - `EXT-X-TWITCH-ELAPSED-SECS` ;
    - les `DATERANGE` `timestamp` et `twitch-trigger` (présente dans toutes les playlists, elle ne doit jamais passer pour une pub) ;
    - les segments annoncés d'avance `#EXT-X-TWITCH-PREFETCH`, que le lecteur charge avant qu'ils soient listés.
  - La playlist principale existe sous **deux formats** :
    - l'ancien, `#EXT-X-TWITCH-INFO`, **observé** sur `/api/channel/hls/` le 2 décembre ;
    - le nouveau, une ligne `#EXT-X-SESSION-DATA` par champ, relevé par ryanbr le 1er décembre sans dire sur quelle adresse. Le faux Twitch le sert sur `/api/v2/channel/hls/` : c'est une **supposition**, celle du script (comme celui de ryanbr, il choisit sa lecture d'après l'adresse). *Observé le soir même, voir la section précédente.*

    L'heure du serveur de Twitch avance d'une seconde à chaque playlist principale servie : quand le script répond depuis sa copie gardée, le lecteur doit recevoir l'heure actuelle de Twitch, pas l'ancienne. Les flux de secours doivent être demandés sur la même version de l'API. Le cas pas encore vu, le nouveau format sur l'ancienne adresse, est un test « à faire » (piste A40) : le script y garde une heure périmée.
- **Nouvelles vérifications** :
  - pendant une pub, aucun segment de pub annoncé d'avance n'arrive au lecteur ;
  - quand tous les flux ont des pubs, plus aucune ligne d'annonce ;
  - sur chacune des deux adresses : le lecteur reçoit l'heure actuelle de Twitch, les flux de secours sont demandés sur la même API, les pubs sont bloquées et la fin de la pub est vue.
  - Nouveaux bugs exprès, tous vus :
    - `pub-annoncee-gardee` : les annonces de pub restent dans la playlist ;
    - `api-v2-ignoree` : la nouvelle adresse est lue comme l'ancienne ;
    - `secours-ancienne-api` : les flux de secours sont demandés sur l'ancienne adresse.
- **Tests « à faire » de la phase 2** (`page-player.cjs`, groupe « phase 2 ») : chacun décrit le comportement voulu et échoue aujourd'hui, pour la bonne raison (vérifié). Il est marqué « à faire » : la batterie reste verte, et la correction n'aura qu'à retirer la marque. À côté, un test « garde » fixe ce qui doit rester vrai après la correction. Un test « à faire » échoue sur toutes les copies, y compris le script intact : `mutants.cjs` ne le compte donc jamais comme ayant vu un bug exprès.

  | Piste | Comportement voulu | Ce que fait le script aujourd'hui | Garde |
  |---|---|---|---|
  | A15 | Le moteur vidéo de Twitch signale une erreur mais continue : le stream n'est pas rechargé | il recharge tout de suite | un moteur qui signale une erreur puis se tait, image figée, est toujours remplacé (sans l'erreur, rien ne le remplace en 9 s : vérifié, la garde repose bien sur ce chemin) |
  | A33 | Les identifiants vus sur la requête GraphQL d'un **autre** service ne servent jamais aux jetons de secours | **prouvé** : les jetons de secours sont demandés avec l'identifiant de l'autre service | les identifiants de Twitch servent bien aux jetons |
  | A34 | Une pause faite avec les commandes multimédias du navigateur (touches, bouton de la barre d’outils), onglet caché, tient au retour sur l’onglet | la vidéo repart | un stream mis en pause par Twitch, onglet caché, repart au retour |
  | A35 | Pendant une pub, un flux de secours bloqué sur un trou du tampon saute après le trou | rien ne le secourt avant la fin de la pub | — |

  Et dans `live-faults.cjs` :

  | Piste | Comportement voulu | Ce que fait le script aujourd'hui |
  |---|---|---|
  | A40 | Le nouveau format (`#EXT-X-SESSION-DATA`) servi sur l'ancienne adresse : l'heure du serveur est lue quand même | il ne lit que l'ancien format sur l'ancienne adresse : le lecteur garde une heure périmée (cas pas encore vu sur Twitch) |

- **Trouvé en passant** (pas corrigé, script inchangé) : le rapport de l'alarme « pub ratée » cite `timestamp` parmi les « annonces inconnues ». C'est une ligne normale de toutes les playlists de Twitch, donc du bruit dans le rapport (piste A39).
- **Vérification** (ciblée, script inchangé) : 85 tests Node et 131 tests navigateur réussis, plus les 5 « à faire » ; 9 bugs exprès ciblés vus sur 9 (les 3 nouveaux, et ceux dont les tests ont bougé : flux de secours, segments vidés, renumérotation, alarme, autre vaft, lecteur mort).

## Version 38.1.2 — 1er décembre 2026

- Base : `main` après la refonte des tests (commit `d4dd784`, script 38.1.1).
- **Moteur** : une recherche de flux de secours qui se termine après la fin de sa pub (une autre playlist a vu la fin entre-temps) vide les pubs de sa vieille playlist sur une copie de l'état du flux, puis rend la playlist. Avant, `stripAdSegments` travaillait sur l'état du direct : le témoin « segments vidés » restait allumé hors pub, et un second rechargement `early` était demandé. Défaut trouvé par `live-faults.cjs` lors de la refonte des tests.
  - Corps du moteur : SHA-256 `e2503c4f318445c7d28ba984fa428545af28103ac390491f4571b5281c9fafd5`.
- **Tests** :
  - le test de `live-faults.cjs` qui avait trouvé le défaut redevient un test normal (il était marqué « à faire ») ;
  - nouveau bug exprès `recherche-perimee` (la correction défaite) : le test le voit ;
  - les réponses du faux lecteur portent le numéro de la demande, pour qu'un relevé lent, que le test n'attend pas, ne puisse plus répondre à la demande suivante (remarque de la relecture `/ship` de la refonte).
- **Vérification, proportionnée à une correction de quelques lignes** : 85 tests Node et 125 tests navigateur réussis (plus aucun test « à faire ») ; les 6 bugs exprès qui touchent cette partie du moteur sont vus, dont `recherche-perimee` (par le test qui avait trouvé le défaut) ; sur le vrai Twitch, les 7 essais avec des pubs passent (`pub`, `pubs-longues`, `secours-tous-pub`, `tous-flux-pub`, `reseau-lent`, `qualite-auto`, `navigation` ; dossier `2026-12-01_2359_v38.1.2-cible`), sans aucun segment de pub servi au lecteur.
- **Relectures** : `/code-review` (rien à corriger dans le code) et `/simplify` (4 relecteurs : correction jugée au plus simple et au bon endroit ; piste laissée pour plus tard, un numéro de coupure qui couvrirait aussi une nouvelle pub commençant pendant une vieille recherche).

## Refonte de la batterie de tests — 1er décembre 2026 (script inchangé, 38.1.1)

Le but : quand toute la batterie passe, pouvoir publier avec la plus grande confiance possible. Un test n'a de valeur que s'il échoue quand le script est cassé : c'est désormais mesuré, au lieu de compter les tests verts.

- **Les tests des tests (`mutants.cjs`, `npm run test:mutants`)** : 46 copies du script (66 depuis la 38.2.0), chacune avec un bug réaliste mis exprès (pub plus détectée, flux de secours jamais pris, segments de pub qui passent, fin de pub jamais vue, « Auto » figé, son ou pause de la personne ignorés, surveillance dédoublée, deux vaft actifs, lecteur mort laissé, VOD ou pub à la pause qui passent, alarme muette ou fausse…). Chaque copie passe dans toute la batterie, et chacune doit faire échouer au moins un test. Les contrôles qui ne gardent que le texte exact (empreinte du moteur, comparaison avec le module VOD validé) sont sautés sur ces copies : on mesure si un test de **comportement** voit le bug.
  - Avant la refonte : 31 bugs vus sur 42 (les 4 autres ont été ajoutés ensuite, pour des comportements qui n'étaient plus vérifiés du tout). Ratés : « Auto » figé, pause de la personne relancée, surveillance dédoublée, deux vaft actifs, jeton plus en `popout`, réponse 204 qui plante, pas de rechargement en fin de pub aux segments vidés, erreur qui laisse le lecteur attendre, lecteur bloqué jamais secouru, correction de retard sur une VOD, bandeau vide.
  - Après : 46 bugs vus sur 46, chacun par un test nommé (vu en premier par `engine.test.cjs` 15 fois, `page-player.cjs` 12, `live-engine.cjs` 8, `live-faults.cjs`, `vod.test.cjs` et `alarm.test.cjs` 3 chacun, `client-ads.test.cjs` 2).
  - Sur GitHub, à la main : onglet Actions, « Userscript checks », « Run workflow » (tâche `mutants`, environ une heure).
- **Retiré, parce que trompeur** : 99 vérifications sur 234 de `engine.test.cjs` ne faisaient que chercher un bout de texte dans le code. Elles passaient même si le comportement était cassé ailleurs, échouaient sur une réécriture sans bug, et doublaient l'empreinte SHA-256, qui change déjà à la moindre ligne. Il reste l'empreinte et la liste documentée des changements (garde d'intégrité), plus la règle « aucune ligne de console sans l'étiquette MATTEO12SA ». Deux tests qui n'étaient que du texte ont disparu (« onglet caché » et « gestion des rechargements ») ; leurs comportements sont vérifiés pour de vrai dans `page-player.cjs`.
- **Nouveau, `tests/fake-twitch.cjs`** : le faux Twitch commun (usher, weaver, segments, GQL), avec des pannes à la demande : jeton refusé (500), vide (204) ou lent (7 s), flux de secours absent (403, 404) ou lent, playlist qui commence par des pubs (pré-roll, B-060), chaînes fMP4 et HEVC, réponse cassée, demandes qui se chevauchent.
- **Nouveau, `tests/live-faults.cjs`** : le moteur quand Twitch fonctionne mal. À chaque fois, le lecteur doit recevoir sa playlist vite, et aucun segment de pub ne doit lui parvenir.
- **Nouveau, `tests/page-player.cjs`** : la partie « page » du script face à un faux lecteur de Twitch, construit comme le vrai (arbre React sous `#root`, lecteur avec `core.state`, `setSrc`), avec une vraie balise `<video>` pilotée par le test et de vrais clics sur les boutons. Ce que la page devait faire, et que plus rien ne vérifiait en vrai : le rechargement de fin de pub (un seul, nouveau lecteur, nouveau jeton), « Auto » et une qualité choisie, un choix effacé par Twitch, le son coupé par la personne ou par Twitch, la pause respectée, une seule surveillance malgré les retours sur l'onglet, la roue de chargement pendant une pub, l'image figée après une pub (onglet visible ou caché), le lecteur mort (même s'il paraît en pause), la VOD, un autre vaft déjà actif, le jeton demandé en `popout`.
- **Défaut trouvé par la nouvelle batterie** (corrigé en 38.1.2) : une recherche de flux de secours qui se termine après la fin de la pub traite encore sa vieille playlist comme une pub. Elle demande un second rechargement inutile (une coupure d'environ 1 s), et le témoin « segments vidés » reste allumé hors pub. Aucune pub n'est montrée.
- **Essais sur le vrai Twitch** (`outils-test-twitch`, hors dépôt) :
  - les pubs des essais sont au vrai format de Twitch, dans le direct seulement, avec des flux de secours propres comme la plupart des vraies coupures ; avant, la plupart passaient par la simulation interne du script, qui sautait la détection ;
  - un détecteur compte chaque segment marqué « pub » que le lecteur va réellement chercher sur le réseau : un seul suffit pour l'échec ;
  - nouveaux essais : chasse aux vraies pubs sur six chaînes, dix changements de chaîne de suite puis une pub, demi-heure avec mesure de la mémoire (option `-Long`).
  - batterie complète du 1er décembre 2026 (dossier `2026-12-01_2013_nouvelle-batterie`) : 38 OK sur 39. Le seul échec (`tous-flux-pub`) venait du détecteur, qui comptait deux fichiers servis après la fin de la pub imitée, redevenus du direct ; il ne compte plus que pendant la pub, et l'essai passe au recontrôle (`2026-12-01_2130_recontrole-detecteur`) ;
  - aucun segment de pub servi au lecteur dans aucun essai. Le détecteur est vérifié avec une copie du script à la détection cassée : 14 à 15 segments servis, échec ;
  - `session-longue` : 5 pubs bloquées en 30 minutes, mémoire de la page 97,7 Mo à la 1re minute et 93,2 Mo à la 30e, listes du moteur stables, surveillance du lecteur stable ;
  - `chaines-en-rafale` : dix changements de chaîne puis une pub bloquée, surveillance stable (33 passages en 20 s au début et à la fin) ;
  - `chasse-pubs` : Twitch n'a envoyé aucune vraie pub sur les six chaînes (navigateur sans compte) : rien n'est passé, mais rien n'a été mis à l'épreuve non plus.

### Limites des tests automatiques, et essais à faire à la main

Ce que la batterie ne peut pas prouver, et pourquoi :

- **Le faux Twitch reproduit les formats observés**, pas ceux que Twitch inventera demain. Un nouveau marqueur de pub ou un nouveau format passera les tests sans être bloqué : c'est le rôle de l'alarme « pub ratée » de le signaler en vrai.
- **Le navigateur des essais est sans compte, sans son et sans fenêtre** : pas de vraie qualité Source (il reste en « Auto », 720p au plus), pas d'onglet vraiment caché (on imite le signal), pas de son réel, et Twitch y envoie moins de pubs qu'à un compte.
- **Les vraies pubs ne se commandent pas** : la chasse aux pubs dépend de ce que Twitch envoie ce jour-là.
- **Firefox n'est pas testé automatiquement** : le script ne peut pas y modifier les réglages du lecteur gardés dans le navigateur (chemin `localStorageHookFailed`).
- **Les bugs exprès sont 66 bugs choisis**, pas tous les bugs possibles.

À vérifier à la main, de temps en temps et avant une version importante (Edge, Violentmonkey, TwitchNoSub, ton compte) :

1. Un direct populaire pendant 30 minutes : chaque pub montre le bandeau « Pub bloquée » ; l'image et le son reprennent après, dans la même qualité.
2. Qualité « Source » choisie dans le menu : elle reste « Source » après une pub.
3. Un autre onglet au premier plan pendant 10 minutes, puis retour : le direct a continué, sans passer en 360p.
4. Une chaîne en 1440p (HEVC) au moment d'une pub : pas d'erreur #4000.
5. Une VOD d'une chaîne qui met des pubs, et une VOD réservée aux abonnés avec TwitchNoSub.
6. Le mini-lecteur en naviguant dans Twitch.
7. Firefox avec Violentmonkey, une pub et le son coupé.
8. Une soirée entière sur le même onglet : pas de ralentissement, mémoire de l'onglet stable (gestionnaire des tâches d'Edge, Maj+Échap).

## Version 38.1.1 — 1er décembre 2026

- Base : 38.1.0 (commit `d853a99`). Version de stabilisation : des corrections, et le retrait du code qui ne s'exécutait jamais (4008 → 3869 lignes).
- **Moteur :**
  - **Renumérotation du flux de secours** (`getBackupSequenceOffset`) : l'écart vient de `#EXT-X-TWITCH-LIVE-SEQUENCE`, le même numéro sur tous les jetons, quand les morceaux du direct ouvrent les deux playlists sans trou. Sinon `PROGRAM-DATE-TIME` sert de repli (arrondi vers le haut, 0,05 de tolérance), et sinon rien ne change. La méthode (`live-sequence`, `dates` ou `none`) est écrite dans la ligne de console. `#EXT-X-TWITCH-LIVE-SEQUENCE` n'est plus décalé. Mesures de Purple Adblock : B-054, B-057 (jusqu'à 1,6 s d'écart de dates entre flux), B-060 (playlist qui commence par des pubs).
  - **Qualité « Auto »** :
    - en « Auto » (`isAutoQualityMode()`), la qualité en cours n'est plus écrite dans `video-quality` avant un rechargement. Avant, « Auto » devenait une qualité fixe après la première pub ;
    - le nouveau lecteur repart comme tout lecteur en « Auto » : 2 à 3 s en 360p, puis il remonte ;
    - essayé et écarté : écrire la qualité en cours pour démarrer dessus, puis `setAutoQualityMode(true)`. Appelé juste après `setSrc`, il est écrasé par la qualité de départ (« Auto » perdu). Appelé 3 s après, il coupe l'image et le son 0,2 à 0,3 s, et 1 s onglet caché.
  - **Copie des réglages du lecteur** (crochets `localStorage` de `video-quality`, `video-muted`, `volume`…) : `removeItem` met aussi la copie à jour. Avant, une clé effacée se lisait encore avec son ancienne valeur, et le rechargement suivant la réécrivait.
  - **Petites préventions :**
    - version 9999 et mise en veille dès qu'un autre vaft est actif ;
    - cadres imbriqués détectés par `window.self !== window.top` ;
    - pas de corps pour les statuts 101/204/205/304 (ryanbr 68.5.13) ;
    - délai GQL étendu au corps, et corps non JSON transmis tel quel (xBandaku 68.5.8, 68.5.42) ;
    - une seule copie du script du Worker en cache ;
    - vidéo cherchée d'abord dans `.video-player` (ryanbr 68.5.12) ;
    - `hasHadData` remis à zéro au changement de chaîne ;
    - deux messages d'erreur en français.
  - **Code mort retiré** : le chemin CSAI rapide, le chemin CSAI collant et sa sortie de secours (`LastBreakUsedEscapeHatch` devient `LastBreakAllSourceAdLaden`), le type de lecteur de repli, `BackupSwapFirst`, `SoftReloadNoStrip` et le rechargement `post-ad`, `SkipPlayerReloadOnHevc`, `AlwaysReloadPlayerOnAd`, `PlayerBufferingFix`, `PlayerBufferingDoPlayerReload`, le contrôle de mise en mémoire du pré-roll, `IsAdStrippingEnabled`, `AllSegmentsAreAdSegments`, les compteurs de demandes CSAI et leur crochet XHR, `window.reloadTwitchPlayer` et `window.allSegmentsAreAdSegments`.
  - Corps du moteur : SHA-256 `12965bce8195711c838dd290d3519ec550f8f75b03744739729ab944faab91ff`.
- **Tests :** 87 tests Node et 102 tests navigateur réussis. La 38.1.0 échoue aux deux nouvelles étapes du faux Twitch (renumérotation, copie des réglages) et réussit les 99 autres.
  - `engine.test.cjs` :
    - renumérotation par le numéro du direct, juste malgré 1,6 s d'écart de dates (les dates donnaient un morceau de trop) ;
    - repli par les dates ; playlist qui commence par des pubs ; playlist qui n'a que des pubs ;
    - aucun nom retiré dans le code ; chaque correction à sa place.
  - Faux Twitch : le flux de secours a ses dates décalées de 1,6 s et la playlist du direct finit par des pubs. Le bon numéro doit arriver au lecteur.
  - Faux Twitch, nouvelle étape : une qualité écrite puis effacée par la page se lit comme effacée, à travers la copie des réglages du script.
  - `native-xhr.cjs` : le moteur n'ajoute plus de crochet XHR, dans les deux ordres de chargement.
  - Outil des essais réels :
    - nouveaux essais `qualite-auto` (« Auto » choisi dans le menu, puis une pub) et `qualite-480-auto` (480p enregistrée, puis « Auto » choisi dans le menu, puis une pub). Après la pub, le menu doit être sur « Auto », et le choix enregistré doit être le même qu'avant la pub, tel que Twitch le lit et tel que le navigateur le garde ;
    - un rechargement du lecteur est un nouveau démarrage : 360p y est admise si elle commence dans les 2 s et finit dans les 6 s, comme la montée du démarrage, déjà admise.
- **Essais réels** (`outils-test-twitch\lancer-tout.ps1`, journal détaillé activé) :
  - 38.1.1, première version (dossier `2026-12-01_1540_v38.1.1-final`) : 33 OK sur 35.
    - Deux échecs, `qualite-source` et `arriere-plan-long` : 2 à 3 s en 360p après chaque rechargement de fin de pub.
    - Cause : en « Auto », le nouveau lecteur repart de 360p, comme au chargement d'une page. Ces deux essais écrivent `{"default":"chunked"}`, mais le lecteur de l'Edge des essais reste en « Auto » : ils ne testaient donc pas la qualité source.
  - 38.1.0, mêmes essais, pour comparer (dossier `2026-12-01_1619_comparaison-38.1.0`) : 30 OK sur 31, un échec, `qualite-auto` (« Auto » devenu « 720p60 » fixe après la pub, choix enregistré `{"default":"720p60"}`).
  - Essai de la remise sur « Auto » (dossiers `2026-12-01_1659_v38.1.1-auto`, `_1721_essai-A`, `_1725_essai-B`) :
    - 3 s après le rechargement : plus de 360p, mais une pause de 0,2 à 0,3 s à chaque fois, et de 1 s onglet caché. Le choix enregistré restait `{"default":"720p60"}` à cause de la copie des réglages (corrigée) ;
    - juste après `setSrc` : « Auto » perdu (menu sur 720p60).
  - 38.1.0 sur `qualite-480-auto` (dossier `2026-12-01_1727_essai-38.1.0`) : échec, le menu est sur 720p60 après la pub.
  - 38.1.1 finale (dossier `2026-12-01_1732_v38.1.1-finale`) : 34 OK sur 36.
    - Deux échecs sur la chaîne tfue, à quelques minutes d'écart, sans aucune action du script (ni pub, ni rechargement, ni ligne de console) : `pause-direct` (direct en pause tout seul à 82 s) et `arriere-plan-long` (image arrêtée 8 s à 208 s, puis 360p le temps que Twitch remonte).
    - Recontrôle (dossiers `2026-12-01_1813_recontrole-38.1.1` et `_1822_recontrole-38.1.0`, puis `pause-direct` relancé sur tfue) : les deux essais OK en 38.1.1, et `pause-direct` OK sur tfue en 38.1.1 comme en 38.1.0. C'était un passage difficile du flux de Twitch, pas le script.
    - `qualite-auto` et `qualite-480-auto` OK : menu sur « Auto » après la pub, choix enregistré inchangé. La 38.1.0 échoue aux deux.
- **Relectures :**
  - `/code-review` (high) :
    - corrigé : la version 101 ne mettait pas en veille un vaft de version plus haute, donc deux moteurs pouvaient tourner ensemble. Elle passe à 9999, avec la mise en veille dès qu'un vaft est présent ;
    - corrigé : `hasHadData`, remis à zéro à chaque rechargement, bloquait le secours du lecteur bloqué. Il n'est plus remis à zéro qu'au changement de chaîne ;
    - corrigé : la documentation des tests (cette section) ;
    - laissé : le résultat `none` reste en cache pour la coupure. C'est voulu : le lecteur ne reçoit le flux de secours que pendant la coupure ;
    - laissé : une ancienne `.video-player` encore dans la page passe en premier pour trouver la vidéo (cas rare).
  - `/simplify` (4 relecteurs) :
    - fonction `getPlayerRootDiv` partagée avec le bandeau ;
    - cache du Worker à une seule entrée ;
    - aides de test `measure()` et `sequenceOf(text, tag)`.
    - Non repris : fusionner `getPlayerVideoElement` et `getOwnPlayerVideo` (cela changerait le comportement) ; partir du premier morceau du direct pour les playlists qui commencent par des pubs (idée pour la 38.2.0).

## Version 38.1.0 — 1er décembre 2026

- Base : 38.0.9 (commit `4b1e515`). Reprises de Helli24/TwitchAdSolutions (68.8.0, 68.11.0, 68.13.0, 68.14.0) et xBandaku/TwitchAdSolutions (68.5.45), licence MIT, après une comparaison complète des trois scripts.
- **Moteur** (nouvelles fonctions sérialisées dans le Worker : `getBackupSequenceOffset`, `shiftMediaSequence`, `planUntrackedAdReload`) :
  - **`AlignBackupSequence`** : au moment d'engager un flux de secours, l'écart de numérotation avec le direct est mesuré par `PROGRAM-DATE-TIME`, arrondi vers le bas. Il est mesuré une fois par session de secours (type et heure du jeton) et par coupure, puis appliqué à `#EXT-X-MEDIA-SEQUENCE` et `#EXT-X-TWITCH-LIVE-SEQUENCE` à chaque relevé. Les morceaux qui tomberaient sous 0 sont retirés, le plus récent toujours gardé.
  - **`KeepBackupSessions`** : une session de secours avec pub reste en cache jusqu'à 60 s de pub (`BackupSessionAdSince`, remis à zéro par un nouveau jeton ou un relevé propre). Le dernier recours est choisi après la boucle : le type actif s'il a été relevé, sinon le dernier type avec pub. Juste après un rechargement, une playlist avec pub non vérifiée ne remplace plus un secours actif. Tant que tous les types ont des pubs (`AllBackupsAdLaden`), il n'y a ni rechargement anticipé ni rechargement « roue de chargement » côté page (champ `allBackupsAdLaden` du message du bandeau).
  - **`UntrackedReload`** : une playlist de direct sans `streamInfo`, avec une annonce de pub connue, demande un rechargement `untracked-ads`. C'est un rechargement de secours : il passe le contrôle « lecteur en bonne santé », avec une nouvelle instance et un nouveau jeton. Au plus un par 30 s et deux par 10 min, puis une ligne orange. Les playlists de VOD (`ENDLIST`, `PLAYLIST-TYPE`) ne sont pas concernées, ni les variantes d'un maître `picture-by-picture`, retenues par le crochet `fetch` du Worker.
  - Retour arrière : `matteo12sa_alignBackupSequence`, `matteo12sa_keepBackupSessions`, `matteo12sa_untrackedReload` à `'false'`.
  - Corps du moteur : SHA-256 `123cedb3d50305711d5cd65b6b198c43f1eb501d10851e93d76701fe6e18ff8e`.
- **Tests :** 87 tests Node et 101 tests navigateur réussis.
  - Nouveaux dans `engine.test.cjs` : renumérotation (écart, morceaux sous 0, sans dates), sessions gardées, playlists non suivies (limites, VOD, mini-lecteur, arrêt).
  - Dans le faux Twitch, quatre nouvelles étapes :
    - le flux de secours numéroté 10 plus bas arrive au lecteur renuméroté, à chaque relevé ;
    - tous les flux de secours avec pub : aucun nouveau jeton après les premiers relevés, aucun rechargement, et la page est prévenue ;
    - une playlist non suivie avec pub donne un rechargement, une seule fois en 30 s ; une VOD et le mini-lecteur n'en donnent pas ;
    - les deux réglages de retour arrière.
  - La 38.0.9 échoue aux trois premières.
- **Essais réels** (`outils-test-twitch\lancer-tout.ps1`, 33 tests, journal détaillé activé) : 33 OK sur la première version, puis 33 OK sur la version finale (dossiers `2026-12-01_0143_v38.1.0-secours` et `2026-12-01_0230_v38.1.0-final`).
  - `tous-flux-pub` : « All backup player types ad-laden », 5 jetons au premier relevé puis plus aucun, « Early reload skipped », et un seul rechargement, à la fin de la pub. La 38.0.9 en faisait deux, et comptait 2 coupures pour 1 pub simulée.
  - Aucune ligne « Aligning backup media sequence » : les flux de secours réels avaient la même numérotation que le direct.
  - Aucune ligne de flux non suivi, et aucune erreur JavaScript.
- **Relectures :**
  - `/code-review` (2 passages) : limite des rechargements `untracked-ads` déplacée côté page (`allowUntrackedReload`), car un nouveau Worker repartait de zéro ; `LastPlayerReload` ajouté à la clé de renumérotation ; lignes `#EXT-X-PART` retirées avec leur morceau.
  - Laissés tels quels : un type de secours en échec compte comme « avec pub », et la console peut annoncer un rechargement qu'un lecteur en pause empêche.
  - `/simplify` (4 relecteurs) : `BackupSessionAdSince` vidé en fin de coupure ; flux actif gardé en un seul relevé juste après un rechargement ; dernier recours en paires `{ type, m3u8 }` ; `AllBackupsAdLaden` écrit derrière la garde `IsShowingAd` ; `hasAdTags` lu une fois par relevé ; drapeau `keepAdLadenSession` remplacé par un `break`.
  - Non repris : le bloc `FallbackPlayerType` du moteur d'origine, devenu presque inutile, est gardé pour ne pas toucher plus au code d'origine.

## Version 38.0.9 — 30 novembre 2026

- Base : 38.0.8 (commit `4526788`, puis la refonte des tests `761dc44`).
- **Moteur :**
  - `reportUnmarkedAdSegments`, sérialisée dans le Worker, est appelée dans `processM3U8` quand aucune annonce connue n'est présente et qu'aucune coupure n'est en cours. Une ligne `#EXTINF` sans `,live` compte comme un segment qui n'est pas du direct, comme dans `stripAdSegments` ; un test rapide laisse passer une playlist normale.
  - L'indice (titres, et classes `EXT-X-DATERANGE` hors `KnownNonAdSignifiers`) part vers la page par le message `MissedAdAlarm`, puis l'événement `matteo12sa-missed-ad`. C'est l'alarme qui écrit le rapport, au plus une fois par minute et par direct.
  - La version est publiée par `Symbol.for('MATTEO12SA.vaft.version')`.
  - Corps du moteur : SHA-256 `bd51febdccb17b70c6b857ef7db509eb234a8f5eeb037f4f98e16944991e5f4f`.
- **Nouveau module après celui des pubs fixes** (marqueur `// Missed-ad alarm (MATTEO12SA`), en lecture seule. Il regarde chaque seconde deux choses :
  - l'interface de pub de Twitch avec du texte visible (sélecteurs `video-ad-label`, `video-ad-countdown`, `ad-banner-default-id` et dérivés) ;
  - l'image du direct rétrécie à moins de 90 % du lecteur, avec les mêmes proportions à 5 % près.

  Ces contrôles ne tournent que sur une page avec un lecteur, et jamais pendant une coupure bloquée par le script ni dans les 15 s qui suivent. Twitch y affiche son propre message, « Retrouvez <chaîne> après cette publicité », vu par la batterie : c'était une fausse alarme, corrigée. Un indice doit tenir 2 s, puis il donne une alarme par apparition et au plus une par minute. Les demandes de pub récentes sont lues avec `PerformanceObserver` (test de texte d'abord) : seuls l'hôte, le chemin, `bp` et `afmt` sont gardés.
- **Module des pubs fixes :** l'état du refus est partagé (`Symbol.for('MATTEO12SA.vaft.displayAdsState')`). « Le refus ne prend plus » et « gestionnaire introuvable » passent en orange, le second seulement quand un lecteur est sur la page.
- **Mesure préalable** (`outils-test-twitch\sondes\probe-segment-titles.cjs`) : 12 chaînes, 72 playlists, 999 segments, tous titrés `live`.
- **Tests :** 84 tests Node et 98 tests navigateur réussis.
  - Nouveaux : `tests/alarm.test.cjs`, plus l'alarme de la playlist dans `engine.test.cjs`.
  - Dans le faux Twitch, deux nouvelles étapes : des segments de pub sous une annonce renommée font sonner l'alarme sans rien changer à la playlist ; une étiquette de pub sur la page fait de même. Il vérifie aussi qu'aucune alarme n'a sonné pendant les étapes normales.
  - La 38.0.8 échoue à ces deux étapes.
- **Essais réels** (`outils-test-twitch\lancer-tout.ps1`, 34 tests ; nouveaux scénarios `alarme-etiquette`, `alarme-retrecie`, `alarme-segments`) :
  - l'alarme sonne dans les 3 essais prévus ;
  - aucune fausse alarme dans les 31 autres ;
  - deux échecs ponctuels sur une même chaîne (5opka : lecteur en pause 4 s à la fin, fin de pub détectée en 12 s) ont été refaits côte à côte en 38.0.8 et 38.0.9 sur cette chaîne : OK pour les deux versions ;
  - `navigation` a été corrigé dans l'outil : la VOD visitée exprès n'est plus prise pour une chaîne hors ligne.
- **Premier passage :** une fausse alarme pendant une coupure bloquée (message de Twitch « Retrouvez … après cette publicité »), d'où la règle « pas pendant une coupure bloquée ni 15 s après ».
- **Relectures :**
  - `/code-review` : sélecteurs trop larges, et avertissement « gestionnaire introuvable » quand le lecteur arrive plus tard ; les deux sont corrigés.
  - `/simplify` : alarme de la playlist envoyée à la page pour un rapport complet, annonces connues retirées de l'indice, version lue depuis le moteur, travail par seconde allégé.

## Version 38.0.8 — 29 novembre 2026

- Base : 38.0.7 (commit `b96d6fa`). Nouveau module après le module VOD (marqueur `// Client-side ads (MATTEO12SA`) : enveloppe de `fetch` qui répond 204 vide à `GET edge.ads.twitch.tv/ads` de format `PAUSE_ADS` ; recherche du gestionnaire de pubs de Twitch dans les registres webpack de la page (classe aux méthodes statiques `startProcessingRequests` et `decline`, module lancé seulement quand tous les modules qu'il demande sont enregistrés), puis `decline('player_size', { sendEvent: false })`, vérifié toutes les 5 s. Retour arrière `localStorage matteo12sa_blockDisplayAds = 'false'`. `helpers.cjs` découpe désormais le fichier en trois parties.
- Moteur : `getOwnPlayerVideo()` (vidéo du lecteur lui-même) pour la détection du son coupé et le début d'un rechargement « dur » ; la remise du son d'une vidéo recyclée n'horodate que la vidéo du lecteur et ne la remet pas si la personne l'a coupée ; Espace et flèches comptés seulement sans autre focus. Corps du moteur : SHA-256 `efaa7a86c1eceb6a00d019b99f8870d4cd6c072ceb2e707ab952bc893809e11c`.
- Mesures préalables sur Twitch, sans script (`outils-test-twitch\probe-ad-manager.cjs`, `probe-pause-ad.cjs`, `probe-decline.cjs`) : la mise en pause d'un direct ou d'une VOD envoie `fetch edge.ads.twitch.tv/ads?afmt=PAUSE_ADS…` (Twitch répond 204 sans pub au navigateur de test) ; le gestionnaire est trouvé en 0,5 s pour 9 à 10 ms de calcul ; une fois refusé, cette demande ne part plus ; le pré-roll VOD (XHR `/2018-01-01/3p/ads`) part quand même, il reste au module VOD. webpack n'expose pas `req.c` : impossible de savoir quels modules ont déjà tourné, d'où le contrôle des dépendances.
- **104 tests Node réussis** et **132 scénarios natifs réussis** (136 avec les groupes).
- Essais réels (`outils-test-twitch\e2e-ux.cjs`, qui note maintenant chaque demande partie vers un serveur de pub ; nouveaux scénarios `son-touche`, `son-curseur`, `pause-direct`) :
  - `pause-direct` : la 38.0.7 envoie `fetch /ads afmt=PAUSE_ADS` à la pause ; la 38.0.8 n'envoie aucune demande de pub, comme dans `vod` et `vod-pause-cachee` ;
  - `son-touche`, `son-curseur`, `son-coupe` sur une chaîne qui démarre avec le son : coupé à 70 s, toujours coupé après la pub suivante. Sur une chaîne où le lecteur démarre déjà muet, l'essai ne prouve rien et a été refait ;
  - `pub`, `navigation`, `qualite-480` : mêmes coupures d'environ 1 s autour du rechargement de fin de pub qu'en 38.0.7, qualité 480p tenue, aucune erreur de page ;
  - la ligne « Pubs fixes refusées à la source » apparaît dans les 2 premières secondes de chaque essai.
- Relecture `/code-review` (5 points, tous corrigés, dont la remise du son d'une vidéo recyclée malgré une coupure de la personne, défaut hérité) et `/simplify` :
  - corrigé : test de texte avant l'analyse d'adresse dans `fetch`, module manquant mémorisé, recherche des registres dans sa propre fonction, extracteur de fonctions commun aux tests ;
  - laissé : partager le style de console avec le module VOD, figé par un test ; déplacer les remises du son après rechargement vers `getOwnPlayerVideo`, qui modifierait la logique héritée de ryanbr ; lire `req.c`, absent chez Twitch.

- Base : 38.0.6 (commit `9018032`). Ajouts : `removeClientAdSlotMarkers` (sérialisée dans le Worker, appelée à la sortie de `hookWorkerFetch` pour les flux suivis), option `RemoveClientAdSlotMarkers`, champ `RemovedClientAdSlots`, retour arrière `localStorage matteo12sa_blockShrinkAds = 'false'`. `EXT-X-DATERANGE:CLASS="twitch-maf-ad"` retiré de `AdSignifiers` (ne correspondait jamais) et ajouté aux classes connues du journal.
- Corps du moteur : SHA-256 `87609c5ccbf7491dd9bc0dc5eb4326e7ca66a0ca472618b220205ec85688532f`.
- Nouveau test (échoue sur la 38.0.6) : ligne au format réel (ID d'abord, attributs `X-TTV-MAF-AD-*`), ordre inversé, fins de ligne LF et CRLF, classe voisine `twitch-maf-ad-preview` conservée, segments intacts, une ligne de console par annonce, valeur d'attribut illisible sans erreur, retour arrière, flux non suivi inchangé.
- **98 tests Node réussis** et **128 scénarios natifs réussis**.
- Essais réels (`outils-test-twitch\e2e-maf.cjs`, balise ajoutée dans les playlists d'un direct par le navigateur de test) : 38.0.7 retire la balise dès la première playlist (« Pub en incrustation empêchée »), direct normal. Sans script et avec 38.0.6, Twitch ne réagit pas à une balise aux valeurs inventées : l'effet visible n'est pas démontrable ainsi. Deux vraies annonces de Twitch ont été retirées pendant les essais ordinaires (`e2e-ux.cjs`), sans coupure.
- Sans changement par rapport à la 38.0.6 : pub simulée, navigation, VOD avec vrai pré-roll, qualité 480p en arrière-plan, pause après une pub.
- Puis, sur la même branche : `trackUserInput` (clic, glissement, molette sur le lecteur, ou touche du lecteur hors champ de texte : m, k, espace, flèches) ; `userMuteIntent` respecté par toutes les remises du son autour d'un rechargement (rattrapage de la coupure silencieuse, rétablissement à `canplay`, filet à 5,5 s, rétablissement à 3 s) ; `setMutedByScript` (horodatage `lastOwnVolumeChangeAt`) pour toutes les coupures et remises du son faites par le script, afin de ne pas prendre les changements de son du script pour ceux de la personne ; `userPausedByInput` exclu de la détection « lecteur vide » (pas la pause de démontage d'un rechargement, remis à zéro au rechargement et au changement de chaîne) ; un lecteur qui a le son au début d'un rechargement annule une coupure « de la personne » restée enregistrée ; `EXT-X-DATERANGE:CLASS="twitch-trigger"` retiré de `AdSignifiers`.
- Deux tests de plus : saisie de la personne (vrai code avec événements simulés : coupure par Twitch ignorée, clic sur le lecteur et touche « m » pris en compte, frappe dans le chat, raccourci avec Ctrl, F12, clic ailleurs et changements du script ignorés) ; pause de la personne non relancée, écran d'erreur toujours traité. Ils échouent sur la version précédente.
- **99 tests Node réussis** et **128 scénarios natifs réussis**.
- Essai réel `son-coupe` (son coupé par le bouton du lecteur entre deux pubs) : 38.0.6 remet le son après la 2e pub ; 38.0.7 le garde coupé.

## Version 38.0.6 — 28 novembre 2026

- Base : 38.0.5 (commit `28491b4`). Ajouts : `isPageHidden`, `keepPageVisibleForTwitch` (propriétés `hidden`, `webkitHidden`, `visibilityState`, `webkitVisibilityState` du document toujours « visibles » pour Twitch, aucun événement bloqué), `RecoverySegmentsAt` et `RecoverySegmentsMaxAgeMs` (30 s), vidage de la réserve en fin de coupure, contrôle d'image figée suspendu dans un onglet caché, temps écoulé déduit du saut de position. Puis, après comparaison avec les autres projets : `checkDeadPlayer` et le type de rechargement `error-recovery` (agit aussi sur un lecteur « en pause », nouvelle instance et nouveau jeton ; code d'erreur lu dans `[data-a-target="player-overlay-content-gate"]` entre parenthèses, quelle que soit la langue), recherche du flux de secours après rechargement depuis le début de la liste (`PlayerReloadMinimalRequestsPlayerIndex` retiré) et jamais d'épinglage d'un flux avec pubs, valeurs du Worker écrites avec `JSON.stringify`, `workerCrashReloads` (2 par 5 minutes), tick de secours armé au début de `monitorPlayerBuffering`, gardes `RESOLUTION` et `cachedVariantUrl`.
- Corps du moteur : SHA-256 `7084f3e7b6013c76493d8f37b4d154588c78dea3ab6dc5db91757a8ea236a478`.
- Trois nouveaux tests, qui échouent tous sur la 38.0.5 : visibilité (Twitch voit une page visible, le moteur voit le véritable état, option de retour arrière, aucune lecture directe de `document.hidden` dans le moteur) ; réserve de segments (rejouée si elle a 10 s, pas si elle a 31 s, vidée en fin de coupure) ; onglet caché (contrôle d'image figée suspendu, saut de position corrigé du temps écoulé).
- Trois autres nouveaux tests, qui échouent sur la version précédente de la branche : lecteur mort (vrai code avec horloge simulée : écran « (Erreur 2000) » relevé sur Twitch le 28 nov. et « (Error #4000) », rien sur l'écran « réservée aux abonnés », sur une VOD, sur une autre page ou sans rechargement du script, vidéo vide seulement après 8 s et 15 s, limites 15 s / deux par 10 minutes / une ligne) ; rechargements (lecteur en pause remplacé par `error-recovery`, recherche après rechargement, épinglage, plantages, tick de secours, gardes) ; code du Worker (valeurs avec apostrophe, guillemet, barre oblique inverse et retour à la ligne relues à l'identique, `null` et `undefined` conservés).
- **97 tests Node réussis** et **128 scénarios natifs réussis**.
- Essai réel du lecteur mort (`e2e-twitch.cjs` avec `E2E_CUT`, téléchargements vidéo coupés de 48 à 60 s, juste après le rechargement de fin de pub) : version précédente bloquée sur « Une erreur réseau est survenue. Veuillez réessayer. (Erreur 2000) » pendant plus de 70 s ; 38.0.6 : « Le lecteur est bloqué (erreur 2000) : nouveau rechargement », lecture à 64 s.
- Essais réels sur Twitch, onglet caché simulé (outil qui remplace `hidden` / `visibilityState` du document avant tout script, puis envoie `visibilitychange`) :
  - sans pub, 3 minutes en arrière-plan : 38.0.5 passe de 720p à 360p au bout d'environ 60 s ; 38.0.6 reste en 720p ;
  - pub simulée pendant que l'onglet est caché : 38.0.5 bloque la pub, mais après le rechargement de fin de pub le lecteur reste arrêté (0p, `readyState` 0) pendant 80 s, jusqu'au retour sur l'onglet, puis repart en 360p (« 360p30 » enregistré comme qualité choisie) ; 38.0.6 bloque la pub, recharge le lecteur et continue en 720p dans l'onglet caché ;
  - les appels `pause()` tracés pendant ce dernier essai ne viennent que du lecteur de Twitch, pendant son rechargement.
- Onglet visible, sans changement par rapport à la 38.0.5 : direct avec coupure simulée (pub bloquée, rechargement, lecture continue), deux VOD avec une vraie demande de pré-roll remplacée.
- Sans déclenchement à tort avec la version finale : deux coupures simulées de suite onglet visible, une coupure onglet caché (720p tout du long), deux VOD avec un vrai pré-roll, direct avec TwitchNoSub.
- Non couvert : un onglet réellement caché dans Edge (le navigateur de test sans fenêtre ne cache jamais un onglet), donc l'arrêt du décodage de l'image en arrière-plan ; la vraie erreur #4000 d'une chaîne 1440p HEVC (l'essai utilise une erreur réseau #2000) ; la recherche du flux de secours juste après un rechargement n'est vérifiée que par lecture du code et tests sur le texte.

## Version 38.0.5 — 13 novembre 2026

- Base : 38.0.4 (commit `6a1ac69`). Ajout : `hookedTwitchWorkers`, `checkUnhookedPlayerWorker`, `tryUnhookedPageReload`, et le type de rechargement `worker-recovery` (remplace aussi un lecteur sain, nouvelle instance et nouveau jeton).
- Corps du moteur : SHA-256 `9d7ed7ecb21cd2dfb570e5012edb29eea77fe64baf19f96243cc150a1ba20600`.
- Le nouveau test exécute le vrai bloc de code avec une horloge simulée : Worker instrumenté ignoré, rien avant 5 secondes, rechargement du lecteur, puis rechargement de page, puis silence ; refus du rechargement de page s'il date de moins de 10 minutes ; aucune action sur une VOD, une vidéo en pause ou un onglet caché.
- **91 tests Node réussis** et **128 scénarios natifs réussis**.
- Essais réels sur Twitch avec l'outil d'injection tardive (script injecté une fois le direct en lecture) :
  - 38.0.4 : « chargé » s'affiche, la coupure simulée n'est pas détectée ;
  - 38.0.5, script de nouveau en retard après le rechargement de page : rechargement du lecteur, rechargement de page, puis message « le blocage n'est pas actif », sans boucle ;
  - 38.0.5, script à l'heure après le rechargement de page : Worker instrumenté, coupure simulée détectée et bloquée.
- Usage normal sans faux déclenchement : direct avec coupure simulée (y compris après le rechargement de fin de coupure), direct avec TwitchNoSub, VOD.
- Non couvert : la fréquence réelle des démarrages tardifs avec Violentmonkey n'a pas été mesurée.

## Version 38.0.4 — 13 novembre 2026

- Base : 38.0.3 (commit `97cfc53`). Un seul changement : `pruneStreamInfos` ne supprime un flux non interrogé depuis 30 minutes que si un autre flux du même Worker a été interrogé pendant cette durée.
- Le nouveau test exécute la vraie fonction, extraite du script : flux en pause depuis trois heures conservé avec ses adresses de playlists, flux quitté supprimé quand un autre est actif, entrée mal formée toujours supprimée. Sur le code de la 38.0.3, il échoue au premier cas.
- Corps du moteur : SHA-256 `fbad54fac2db1e66057b118ecc09542c5fe7dcbcb7b7ce418a1ac9bb9f7534af`.
- **90 tests Node réussis** et **128 scénarios natifs réussis**. Essais réels sur Twitch sans erreur : direct avec coupure simulée, VOD.
- Non couvert : la pause réelle de plus de 30 minutes suivie d'une publicité n'a pas été rejouée sur Twitch.

## Version 38.0.3 — 13 novembre 2026

- Base : 38.0.2 (commit `acf19e4`). Changement limité à la console.
- Moteur : les 116 appels `console.log` et les 2 `console.error` passent par `vaftLog`, déclarée dans le moteur et transmise au Worker. Huit lignes toujours affichées sont ajoutées, ainsi que la commande `matteo12saDebug()` et le message `SetDebugLog` vers le Worker. Corps du moteur : SHA-256 `3588813f5c60ea52064813ee0dc1bd475e08a076be1c8776aa1349b1c31740f5`.
- Module VOD : une fonction `reportBlocked` et son appel après le remplacement de l'adresse. Un test vérifie qu'une console indisponible n'empêche pas l'interception.
- **89 tests Node réussis** (3 nouveaux : ligne VOD, console indisponible, comportement de `vaftLog`) et **128 scénarios natifs réussis**.
- Essais réels sur Twitch, sans erreur :
  - console par défaut pendant une coupure simulée : version chargée, pub détectée, pub bloquée avec le flux `site`, fin de la pub, rechargement du lecteur, et rien d'autre ;
  - `matteo12saDebug()` appelée en cours de route : le journal détaillé apparaît, y compris les lignes du Worker ;
  - VOD : deux lignes « Pub VOD bloquée (pré-roll) » et lecture normale.

## Version 38.0.2 — 12 novembre 2026

- Vérifications faites juste avant la publication sur `main` :
  - relecture de chaque ligne modifiée dans son contexte, et des lignes voisines du code retiré ;
  - trois coupures simulées à la suite sur un direct (deux normales, un pire cas) : aucune erreur, retour en 720p après chacune ;
  - retour sur l'onglet après une vraie pause par le bouton du lecteur : sur une VOD, la vidéo reste en pause sans script et avec la 38.0.2, alors que la 38.0.1 la relançait ; sur un direct, la 38.0.1 et la 38.0.2 la relancent ;
  - une fausse vidéo publicitaire `media-amazon.com` ajoutée à côté du lecteur est cachée sur un direct et laissée telle quelle sur une VOD.
- Base : 38.0.1 (commit `c92649f`). Six corrections du moteur et un retrait de code, décrits dans le journal des versions. Chaque ligne modifiée porte la mention `MATTEO12SA`.
- Par rapport au fichier de ryanbr : 166 lignes en moins, 25 lignes propres à ce dépôt. Corps du moteur : SHA-256 `609d761ac6e6b2cec54e0138234384725ce5008f9c1f6f695dd69b4736452d85`. Le module VOD est identique, caractère pour caractère, à celui de la 37.0.8.
- Analyse automatique après les changements : aucune fonction, option ni champ inutilisé ; aucune référence restante au code retiré.
- 86 tests Node et 128 scénarios natifs réussis. Boucle de surveillance : 10 passages en 6 secondes, avant et après 15 retours sur l'onglet.
- Essais réels sur Twitch avec la 38.0.2, sans erreur : direct avec coupure simulée (720p continu, rechargement puis reprise), pire cas simulé (360p pendant la coupure, retour en 720p), VOD, highlight et page de chaîne (demande publicitaire remplacée), puis direct et VOD publique avec TwitchNoSub.
- Pendant ces essais, une chaîne a cessé de diffuser quelques minutes : la lecture ne démarrait avec aucune version, puis a repris avec les quatre versions comparées (38.0.2, 38.0.1, fichier de ryanbr, 37.0.8). Ce n'est pas un défaut du script.
- Toujours non couvert : une vraie coupure publicitaire avec la 38.0.2, les chaînes en 1440p HEVC, une VOD réservée aux abonnés lue avec TwitchNoSub, les longues sessions.

## Version 38.0.1 — 12 novembre 2026 (version de test)

- Relecture complète du script 38.0.0. Défaut trouvé dans le moteur d'origine : `monitorPlayerBuffering` se reprogramme sans condition, et l'écouteur `visibilitychange` l'appelle aussi directement à chaque retour sur l'onglet. Chaque retour ajoute donc une boucle permanente.
- Mesure sur Twitch (minuteries comptées pendant 6 secondes, Edge sans interface) : 38.0.0 et fichier de ryanbr non modifié, 10 puis 110 après 10 retours simulés ; 37.0.8, 10 puis 10 ; 38.0.1, 10 puis 10, y compris après 30 retours.
- Correction : `clearTimeout(monitorPlayerBuffering.timer)` avant de reprogrammer, et l'identifiant du minuteur est conservé.
- Le corps du moteur a maintenant pour SHA-256 `09d1dc79592eb686802f5e1b97edd6d1f8eea64006f100e312744c47a7351ce2`. Par rapport au fichier de ryanbr : la ligne du bandeau est remplacée, et la ligne `setTimeout(monitorPlayerBuffering, nextDelay);` est remplacée par trois lignes (un commentaire et la correction).
- 86 tests Node et 128 scénarios natifs réussis. Essais réels refaits avec la 38.0.1 : direct avec coupure simulée (720p continu, reprise après rechargement) et VOD (demande publicitaire remplacée), sans erreur.

## Version 38.0.0 — 12 novembre 2026 (version de test)

- Base : 37.0.8 (commit `f180cd1`).
- Moteur des directs : `vaft/vaft.user.js` de ryanbr/TwitchAdSolutions au commit `74f1248f22a61fcbb559882f93cb60ca25b414e8` (blob git `c80fb54fb3bedc72d0b2d0cf8ad3e90607fa6744`, version 68.5.7). Le corps du fichier après le bloc de métadonnées a pour SHA-256 `ba3df7aa9b02f23d9a61c0b013a39541039ba888b34d6ea50e48aeb160763abc`.
- Une seule ligne est modifiée (texte du bandeau). Le corps obtenu a pour SHA-256 `53c6d2c3a3705c472e6b285121b9bf6bb8707b5779a054782ebe6dc88cc0bf2e` ; le test « live engine is upstream vaft 68.5.7 with only the notice text changed » le vérifie.
- Pour reproduire : télécharger ce fichier à ce commit, retirer le bloc de métadonnées, remplacer la ligne `adBlockDiv.P.textContent = …` par celle du dépôt, normaliser les fins de ligne en LF, puis calculer le SHA-256.
- **86 tests Node réussis** et **128 scénarios natifs réussis** (32 par placement et par navigateur, Edge et Chrome) ; le compteur Node est de 132 avec les quatre groupes parents.
- Le test de coexistence est adapté : le moteur ajoute son compteur de requêtes autour de `XMLHttpRequest.open`, donc la fonction change quand l'ancien complément démarre en premier ; le test vérifie que le module VOD intégré ne s'empile pas.
- Essais réels sur Twitch le 12 novembre 2026 : Edge sans interface, son coupé, profil vierge, sans compte, script injecté au démarrage du document. Aucune erreur du script dans aucun essai.
  - Direct, 75 s : moteur chargé, Worker instrumenté, lecture continue en 720p.
  - Direct avec coupure simulée (`simulateAds(1)`, 36 s) : bandeau « Pub bloquée », secours `site`, lecture continue en 720p, rechargement en fin de coupure puis reprise en 720p. Sur la même chaîne, la 37.0.8 utilise `popout` et repasse brièvement en 360p après son rechargement.
  - Direct, pire cas simulé (`simulateAds(5)`, tous les secours en qualité source refusés) : secours `autoplay` en 360p sans interruption, puis retour en 720p après le rechargement de fin de coupure.
  - VOD, highlight et rediffusion sur page de chaîne : la demande publicitaire est remplacée par la réponse locale et la vidéo démarre. Témoin sans script : la demande part vers `edge.ads.twitch.tv`.
  - Avec le userscript TwitchNoSub 1.2.1 ajouté, sur un direct et sur une VOD publique : chaîne de Workers fonctionnelle, lecture normale.
- Non couvert : une vraie coupure publicitaire en direct (aucune n'est survenue), les chaînes en 1440p HEVC, une VOD réservée aux abonnés lue avec TwitchNoSub, les longues sessions. Ces points demandent l'essai de l'utilisateur.

## Version 37.0.8 — 12 novembre 2026

- Essai de l'utilisateur sur Twitch avec la version de test : concluant le 12 novembre 2026.
- Base : commit `1c57bc3acf7d5bb174be81fdd751db291972aab9` (37.0.7).
- Observation sur Twitch, navigateur sans extension ni compte, chaîne publique : six demandes de pré-roll relevées. Quatre correspondent au filtre 37.0.7 (chargement direct et navigation interne vers `/videos/<id>`). Deux lui échappent : un highlight (`pj.v = HIGHLIGHT`) et une rediffusion lancée sur la page d'une chaîne hors ligne (page et `u` = `/<chaîne>`). Tous les autres paramètres sont identiques.
- Avant la correction : les six nouveaux tests positifs échouent sur le code 37.0.7. Après : syntaxe valide, **86 tests Node réussis**.
- **124 scénarios natifs réussis** : 31 par placement et par navigateur (Edge et Chrome installés, Playwright 1.65.0). Le compteur Node est de **128** avec les quatre groupes parents.
- Le hash du moteur direct reste identique. Le test de comparaison avec l'ancien complément liste chaque différence autorisée.
- Non couvert par les essais automatisés : aucune publicité Twitch réelle n'y est bloquée. Les vidéos de type `UPLOAD` et les mid-rolls demandés pendant la navigation avec le mini-lecteur n'ont pas été observés.

## Version 37.0.7 — 9 novembre 2026

- Base : commit `13fec116d7d37b0235fdb35ed03dc5731f310e71` (37.0.5).
- Avant la correction : les nouveaux tests positifs mid-roll (interception, navigation SPA, nouveau module chargé avant l'ancien complément) échouent ; les 68 autres tests réussissent.
- Après la correction : syntaxe valide, **71 tests Node réussis**.
- **112 scénarios natifs réussis** : 28 par placement (`preroll`, `midroll`) et par navigateur, Edge 157.0.4341.42 et Chrome 156.0.8078.80, avec Playwright 1.65.0. Le compteur Node est de **116**, car il inclut les quatre groupes parents.
- Requêtes HTTP(S) fictives, profils isolés sans extensions : aucune publicité Twitch réelle n'a été bloquée durant ces essais automatisés. Reprise effective de la VOD, son et image à valider par l'utilisateur.
- Le hash du moteur direct reste identique. Le test comparant le module à l'ancien complément autorise uniquement le contrôle d'origine déjà présent et la condition de placement modifiée.
- L'ancien complément chargé en premier conserve son filtre pré-roll : cette limite est explicitement testée. Le désactiver et recharger la page après la mise à jour.

## Résultats de la version 37.0.4

Contrôles exécutés le 26 octobre 2026 :

| Vérification | Résultat | Portée |
| --- | --- | --- |
| Syntaxe du userscript | Réussie | Fichier distribuable complet |
| Tests Node.js | 38 réussis | Ciblage, compatibilité du complément, métadonnées et conservation du moteur des directs |
| Edge 156.0.4314.42 | 24 scénarios réussis | Userscript complet et XHR natif sur des pages de test locales |
| Chrome 156.0.8078.48 | 24 scénarios réussis | Mêmes scénarios sur des pages de test locales |
| Essais utilisateur sur Twitch | Pré-roll observé bloqué | Complément 0.1.0, Edge, Violentmonkey et TwitchNoSub |

Les essais utilisateur ont alterné complément désactivé (pré-roll visible) et activé (démarrage de la VOD sans ce pré-roll). Les captures réseau montrent des réponses locales `200`, de type XML, contenant `<VAST version="3.0"></VAST>`. Elles confirment le fonctionnement pour ce format, sans prouver la couverture de toutes les publicités Twitch.

La version 37.0.4 intégrée reprend le code du complément, à l'exception du contrôle d'origine qui reproduit ses anciennes règles `@match`. Le code JavaScript préexistant de la 37.0.3 est vérifié par empreinte après normalisation des fins de ligne. Les modifications des métadonnées sont contrôlées séparément.

Les tests de navigateur injectent le fichier complet dans un contexte isolé, sans profil personnel ni extension. Toutes les requêtes HTTP(S) sont servies par des données fictives. Ils ne contactent pas Twitch et ne remplacent pas un essai avec Violentmonkey et TwitchNoSub.

## Reproduire les contrôles

Avec Node.js 22 ou une version supérieure, depuis la racine du dépôt :

```sh
npm --prefix .github/checks run check
npm --prefix .github/checks test
```

Ces commandes ne demandent aucune dépendance supplémentaire. Pour les tests de navigateur, installer Playwright comme outil de développement local :

```sh
cd .github/checks
npm install --no-save --package-lock=false playwright@1.65.0
npx playwright install chromium
npm run test:browser
npm run test:mutants   # les tests des tests : plusieurs heures (le fichier le plus long prend environ 3 min depuis la 39.0.0)
```

GitHub Actions lance les deux sur chaque pull request et sur `main` après chaque fusion : la tâche `check` (syntaxe et tests Node), et depuis le 29 novembre 2026 la tâche `browser` (tests de navigateur avec le Chromium de Playwright). Sous Windows, la suite de navigateur utilise Edge et Chrome s'ils sont installés aux emplacements standards. `VAFT_TEST_EXECUTABLE` choisit un navigateur précis, `VAFT_TEST_NODE_MODULES` une installation existante de Playwright, et `VAFT_TEST_SCRIPT` fait passer toute la batterie sur un autre fichier (une ancienne version, ou une copie cassée exprès : `mutants.cjs` le fait avec `VAFT_TEST_MUTANT=1`, qui saute les gardes de texte exact et n'utilise qu'un navigateur). Sur GitHub, la tâche `mutants` ne tourne qu'à la main (onglet Actions, « Run workflow »).

## Ce qui est testé

Les tests sont rangés par partie du script (refonte du 29 novembre 2026). Les doublons ont été retirés : chaque cas de demande laissée intacte n'est plus testé qu'une fois en Node, au lieu de deux fois (pré-roll et mid-roll), et le navigateur n'en garde que trois, qui ont besoin du réseau. Les vérifications « ce texte est dans le code » ont été remplacées par le faux Twitch quand il les couvre.

| Fichier | Tests | Ce qu'il prouve |
|---|---|---|
| `tests/release.test.cjs` | 1 | Nom, namespace, liens de mise à jour, `@grant none`, `@run-at document-start`, `@inject-into page`, aucune dépendance `@require`, version identique dans l'en-tête et dans la console, script lisible. |
| `tests/engine.test.cjs` | 15 | Moteur vaft 68.5.7 avec seulement les changements documentés (empreinte SHA-256 et liste en tête du test : garde d'intégrité, sautée sur les copies cassées exprès), puis des morceaux du moteur exécutés pour de vrai, avec une horloge et des entrées contrôlées : journal de la console, flux en pause gardé, démarrage tardif, qualité en arrière-plan, segments de secours, lecteur mort, valeurs du code du Worker, pub qui rétrécit, son de la personne, renumérotation (numéro du direct, dates en repli), sessions de secours gardées, playlists non suivies. Aucune vérification ne lit le texte du code (refonte de décembre 2026). |
| `tests/vod.test.cjs` | 59 | Filtre VOD : identique au complément validé à ses changements documentés près, VAST vide pour le pré-roll et le mid-roll des archives et highlights, 27 formes de demande laissées intactes, page de chaîne, navigation, iframe, origines, coexistence avec l'ancien complément, console. |
| `tests/client-ads.test.cjs` | 5 | Pubs fixes : 204 vide pour la pub à la pause (chaîne, `URL`, `Request`), le reste passe ; refus du gestionnaire de Twitch dans un registre webpack simulé, seulement quand ses dépendances sont là ; refus de Twitch gardé, refus refait après remise à zéro ; registre d'extension qui plante ; rythme ralenti après 2 minutes ; retour arrière, autres origines, cadres et double installation. |
| `tests/alarm.test.cjs` | 6 | Alarme « pub ratée » (38.0.9) : étiquette de pub de Twitch visible 2 s, puis le rapport complet sans identifiant de la personne ; une alarme par apparition et au plus une par minute ; rien pour une étiquette vide, cachée, « sans pub » (Turbo), au nom trompeur ou dans le bandeau du script ; image rétrécie signalée, mais pas les bandes noires, un direct vertical ni le mini-lecteur ; indice du moteur reçu avec le rapport complet ; rien sans lecteur, ni pendant une coupure bloquée et 15 s après ; autres origines, cadres et double installation. |
| `tests/native-xhr.cjs` | 88 (dont 4 groupes) | Filtre VOD dans Chrome et Edge, en pré-roll et en mid-roll : réponse XML vide avec les événements natifs, en-têtes, types de réponse, annulation, réutilisation, appels synchrones, CSP, coexistence, et pub à la pause en `fetch` à travers le crochet du moteur. |
| `tests/live-engine.cjs` | 14 (dont 1 groupe) | Le moteur des directs de bout en bout face à un faux Twitch, sans Internet. Le Worker du lecteur est reconstruit par le script, avec tout son code. Il vérifie que :<ul><li>une playlist propre passe telle quelle ;</li><li>une pub est remplacée par un flux de secours propre, avec le bandeau et les lignes de console ;</li><li>la fin de pub est vue et le lecteur rechargé ;</li><li>un flux de secours numéroté plus bas que le direct arrive au lecteur avec la numérotation du direct (38.1.0), même avec ses dates décalées de 1,6 s et une playlist du direct qui finit par des pubs (38.1.1) ;</li><li>quand tous les flux de secours ont des pubs, chaque segment de pub devient la vidéo vide du moteur, sans nouveau jeton ni rechargement pendant la pub (38.1.0) ;</li><li>une playlist non suivie avec pub fait recharger le lecteur, une VOD et le mini-lecteur non (38.1.0) ;</li><li>une qualité écrite puis effacée par la page se lit comme effacée, à travers la copie des réglages du script (38.1.1) ;</li><li>la pub qui rétrécit le stream est retirée, et reste en place avec le réglage `matteo12sa_blockShrinkAds = 'false'` ;</li><li>aucune demande ne sort du faux Twitch, et aucune alarme « pub ratée » ne sonne pendant ces étapes normales ;</li><li>des segments de pub sous une annonce inconnue, puis une étiquette de pub sur la page, font sonner l'alarme (38.0.9).</li></ul> |
| `tests/live-faults.cjs` | 21 (dont 1 groupe) | Le moteur des directs quand Twitch fonctionne mal, face au faux Twitch commun (`tests/fake-twitch.cjs`) : jeton de secours refusé, vide (204) ou lent (7 s), flux de secours absent (403, 404), panne interne du moteur, demandes qui se chevauchent pendant une recherche lente, pub qui finit pendant une recherche (défaut trouvé par ce test, corrigé en 38.1.2), pré-roll dont la playlist commence par des pubs, chaîne fMP4, chaîne HEVC (passage sur une échelle AVC), playlist principale sur chacune des deux adresses de Twitch (heure du serveur, flux de secours sur la même API ; et, depuis la 38.2.0, les deux croisements adresse × format), réponse vide, fin d'une pub restée listée sans son marqueur, playlist de secours qui ne répond pas (8 s) ; depuis la 38.4.0, playlist qui commence par des pubs finies et la marque du direct, et la qualité annoncée dans la console quand seul le secours de dernier recours (360p, 160p) est propre. À chaque fois : playlist reçue vite, aucun segment de pub servi au lecteur, aucune erreur. |
| `tests/page-player.cjs` | 24 (dont 2 groupes ; la phase 2 : A4, A15, A33, A34, et A35 « à faire ») | La partie « page » face à un faux lecteur de Twitch construit comme le vrai, avec une vraie `<video>` et de vrais clics : rechargement de fin de pub (un seul, nouveau lecteur, nouveau jeton) et bandeau « Pub bloquée » ; qualité « Auto », qualité choisie, choix effacé par Twitch ; son coupé par la personne ou par Twitch ; pause de la personne, même juste après un coup du script ; une seule surveillance malgré dix retours sur l'onglet ; roue de chargement pendant une pub (et rien quand tous les secours ont des pubs) ; image figée après une pub, onglet visible ou caché (que Twitch voit visible) ; lecteur mort, même s'il paraît en pause ; VOD ; autre vaft déjà actif ; jeton du lecteur demandé en `popout`. Découpé le 9 décembre 2026 avec les trois fichiers suivants, qui partagent ses aides (`page-player-common.cjs`). |
| `tests/page-player-end.cjs`, `tests/page-player-end-2.cjs` | 14 et 12 (dont 1 groupe chacun ; les 24 cas de fin de pub de la 38.3.0) | La fin de pub sans rechargement, côté page : avance dans la vidéo téléchargée, rechargement gardé quand il le faut (360p, pas de secours, lecteur trop loin du direct, passage en AVC). |
| `tests/page-player-mark.cjs` | 12 (dont 1 groupe ; la 38.4.0 : 11 cas, côté page) | La fin de pub sur la marque du direct, côté page : pas de rechargement, pas d'avance après une image vide, saut du trou laissé par la pub. |
| `tests/held-break.cjs` | 13 (dont 1 groupe) | La fin de pub au format de décembre 2026 (38.4.0), côté Worker, face au faux Twitch qui garde le bloc de pub fini environ 32 s derrière la marque du direct : fin de la pub au plus 3 relevés après la marque, sur tous les flux avec pub ou avec un secours propre (une seule pub jouée, partagée par 4 tests depuis le 9 décembre 2026) ; bloc fini retiré, numéros gardés, numérotation qui ne recule jamais ; pas de secondes rejouées pendant la pub ; pas de rechargement à la fin, et la consigne de ne pas avancer après une image vide ; gardes : deuxième pub juste après, format d'avant décembre ; et 4 des 5 interrupteurs (le 5e, `matteo12sa_releaseGapSeek`, est dans `page-player.cjs`). |
| `tests/live-table.cjs` | 16 (dont 1 groupe) | La 39.0.0, table des numéros du direct, côté Worker, face au faux Twitch (table en marche : `matteo12sa_liveTable = 'true'`). Avant la première pub, la playlist de la page passe telle quelle. Pub portée par `mobile_feed`, par le 360p, ou par personne (vidéo vide) ; pub de décembre (pub finie listée 32 s), avec ou sans pub sur les secours ; pub d'ouverture, avec ou sans secours propre ; lecteur HEVC 1440p, avec un secours HEVC propre ou passé en AVC quand tous ont la pub. À chaque fois : jamais un segment de pub au lecteur (ni listé, ni annoncé d'avance), chaque segment sous son numéro, une numérotation qui ne recule jamais, un domaine de coupure par segment, rien de rejoué, pas de rechargement hors contrôle de fin de pub ; rien de sauté quand un flux propre existe ; jamais un numéro au-delà de la page. Aussi : annonce de pub lue deux fois, annonce d'avance après la pub, aucune annonce d'avance d'un secours hors pub, un coup d'œil à une autre qualité qui ne termine pas la pub, flux de secours ouverts d'avance jamais lus, interrupteur qui rend le moteur de la 38.5.0. |
| `tests/zero-360p.cjs` | 13 (dont 1 groupe) | La 38.5.0, côté Worker, face au faux Twitch : jetons de secours demandés comme un spectateur à part (en-têtes, identifiant d'appareil, séance de lecture à chaque master) et repli sur l'identité de la page, pour ce type seulement, quand Twitch refuse (HTTP 403, jeton « interdit ») ; `mobile_feed` en premier, demandé comme l'application Android ; secours ouverts d'avance et jamais lus avant la pub, trouvés sans nouveau jeton, rouverts après 8 min, jetés à la fin de la pub, et rien d'ouvert quand le jeton dit « pas de pub » ; le 360p quitté dès qu'un flux en qualité normale est propre, et la pub suivante qui commence par la qualité normale ; les 4 interrupteurs. |

Vérification que ces tests attrapent de vrais défauts : `mutants.cjs` fait passer 130 copies du script cassées exprès dans toute la batterie, et chacune doit faire échouer un test nommé (voir la refonte de décembre 2026 en haut). Avant cela : la 38.0.5 échoue au faux Twitch quand tous les flux de secours ont des pubs, car elle en garde un avec pub (défaut corrigé en 38.0.6), et la 38.0.6 échoue sur la pub qui rétrécit, dont le retrait date de la 38.0.7.

Les essais sur le vrai Twitch (démarrage, pubs simulées, qualité, onglet caché, pause, son, navigation, réseau, démarrage tardif, TwitchNoSub, VOD) se font hors dépôt. Leurs résultats sont résumés dans chaque version ci-dessus.
La réponse locale utilise une URL `data:`. Son `responseURL` est donc local. Une politique CSP interdisant `data:` dans `connect-src` entraîne une erreur native : la suite vérifie cette limite, elle ne la contourne pas. Les captures utilisateur confirment l'acceptation de cette réponse dans la session Twitch testée.

## Pour signaler un problème

Ouvrir une [issue](https://github.com/MATTEO12SA/Twitch-Ad-Block-Directs-VOD/issues) en précisant la version du script, le navigateur, le gestionnaire, les autres scripts actifs et si le problème concerne un direct ou une VOD. Décrire les étapes et le résultat attendu ; un lien public vers la vidéo peut aider.

Pour une publicité VOD, les informations utiles sont la méthode et le chemin de la requête, son format de réponse, les marqueurs `rt`, `bp` et `pj.v`, et l'effet de l'activation/désactivation du script après rechargement. Ne pas publier de cookies, jetons, URL signées, HAR brut ou en-têtes de connexion. Les tests du dépôt utilisent exclusivement des valeurs fictives.

Un changement doit rester limité au problème reproduit, passer les contrôles et être décrit dans le journal des versions. Les nouveaux formats publicitaires doivent être validés avant d'élargir le ciblage.
