# MOS — tableau de bord boursier autonome

Tableau de bord d'aide à la décision pour les marchés internationaux : **Market Opportunity Score** (0-100) de 10 marchés, signaux expliqués, simulateur DCA (classique, intelligent, renforcé, personnalisé), backtest avec validation hors échantillon, portefeuille, gestion du risque, alertes push et widget de téléphone.

Cette version fonctionne seule, **gratuitement**, avec un unique compte GitHub :

| Élément | Ce qui le fait | Coût |
|---|---|---|
| Site web, installable sur téléphone (PWA, hors ligne) | GitHub Pages | 0 € |
| Mise à jour des données chaque soir de semaine | GitHub Actions (`scripts/update.mjs`) | 0 € |
| Notifications push (alertes + résumé quotidien) | ntfy (application gratuite iOS / Android) | 0 € |
| Widget d'écran d'accueil | Scriptable (iPhone) ou KWGT (Android) | 0 € |
| Synchronisation du portefeuille ordinateur ↔ téléphone | Supabase, **optionnel** | 0 € |

Données : Yahoo Finance via la bibliothèque yfinance (cours quotidiens depuis 2006 ; Yahoo bloque les requêtes directes depuis GitHub), FRED (macro américaine), CAPE de Robert Shiller. Si FRED ne répond pas depuis GitHub, les dernières valeurs publiées sont conservées : ajoutez une clé gratuite `FRED_API_KEY` pour utiliser l'API officielle. L'instantané réel du 1er décembre 2026 est inclus : le site fonctionne dès la mise en ligne.

---

## Mise en ligne (environ 15 minutes)

### 1. Créer le dépôt
1. Créez un compte sur [github.com](https://github.com) si vous n'en avez pas.
2. **New repository** → nom `mos-dashboard` → **Public** (obligatoire pour GitHub Pages gratuit) → cochez *Add a README file* → *Create repository*.

### 2. Activer GitHub Pages et les droits du workflow
- *Settings → Pages → Build and deployment → Source* : **GitHub Actions**.
- *Settings → Actions → General → Workflow permissions* : **Read and write permissions** → *Save*.

### 3. Envoyer les fichiers
**Option A, recommandée : GitHub Desktop** ([desktop.github.com](https://desktop.github.com)).
*File → Clone repository* → `mos-dashboard`, copiez **tout le contenu** du dossier décompressé dans le dossier cloné (y compris le dossier caché `.github`, en remplaçant le README), puis *Commit to main* → *Push origin*.

**Option B : navigateur uniquement.**
Sur la page du dépôt : *Add file → Upload files*, glissez tous les fichiers et dossiers **sauf** `.github`, puis *Commit changes*. Créez ensuite le workflow à la main : *Add file → Create new file*, nom `.github/workflows/update.yml`, collez le contenu du fichier `update.yml` fourni, *Commit changes*.
(Sur Mac, les dossiers commençant par un point sont masqués : `Cmd + Maj + .` dans le Finder les affiche.)

### 4. Notifications sur téléphone (ntfy)
1. Installez l'application **ntfy** (App Store / Play Store).
2. Choisissez un nom de sujet long et impossible à deviner, par exemple `mos-guillaume-8f3k2q9x7`. (Les sujets ntfy.sh sont publics : quiconque connaît le nom peut lire les messages.)
3. Dans l'application : **+** → ce nom de sujet → *Subscribe*.
4. Sur GitHub : *Settings → Secrets and variables → Actions → New repository secret* → nom `NTFY_TOPIC`, valeur = votre nom de sujet.

### 5. Premier lancement
*Actions* → **Mise à jour MOS** → *Run workflow*. Après 3 à 5 minutes, le site est en ligne à l'adresse :

```
https://VOTRE-PSEUDO.github.io/mos-dashboard/
```

Ensuite, tout est automatique : mise à jour du lundi au vendredi à 22 h 30 UTC (23 h 30 à Paris l'hiver, 0 h 30 l'été), avec un résumé du jour et vos alertes sur le téléphone. GitHub peut retarder une exécution planifiée de quelques dizaines de minutes.

### 6. Installer l'application sur le téléphone
- **iPhone** (Safari) : ouvrez le site → bouton *Partager* → **Sur l'écran d'accueil**.
- **Android** (Chrome) : bouton **Installer l'application** dans l'en-tête du site, ou menu ⋮ → *Installer l'application*.

L'adresse se terminant par `#rapide` ouvre directement la vue compacte (score global, signal, variation du jour, risque, dernière mise à jour).

### 7. Widget d'écran d'accueil
- **iPhone** : installez **Scriptable**, créez un script avec le contenu de `widget/mos-widget-scriptable.js` en remplaçant l'adresse en tête de fichier, puis ajoutez un widget Scriptable (petit ou moyen) et choisissez ce script.
- **Android** : avec **KWGT**, créez un widget et utilisez la formule `$wg("https://VOTRE-PSEUDO.github.io/mos-dashboard/data/widget.json", json, .ref.mos)$` (de même `.ref.sigLabel`, `.ref.riskLabel`, `.ref.date`).

---

## Personnaliser

### Alertes push : `config/alerts.json`
Modifiable directement sur GitHub (icône crayon). Le site propose aussi, dans l'onglet *Alertes*, un bouton qui copie vos règles au bon format.

```json
{
  "dailySummary": true,
  "ref": "IWDA.AS",
  "rules": [
    { "id": "a1", "sym": "IWDA.AS", "type": "mos_up", "val": 60, "on": true }
  ]
}
```

| `type` | Déclenchement | `val` |
|---|---|---|
| `mos_up` / `mos_down` | le MOS franchit le seuil à la hausse / à la baisse | seuil (0-100) |
| `drop1d` | baisse du jour supérieure à | % (ex. 3) |
| `move1d` | variation du jour (hausse ou baisse) supérieure à | % |
| `volpct` | volatilité 20 jours au-dessus du centile | centile (ex. 90) |
| `rsi_lt` / `rsi_gt` | RSI 14 passe sous / au-dessus de | niveau (ex. 30, 70) |
| `ma_cross` | le cours croise sa moyenne mobile | 50, 100 ou 200 |
| `sig_change` | le signal change (ex. CONSERVATION → ATTENTE) | — |
| `opp` | le signal devient ACHAT PROGRESSIF ou RENFORCEMENT | — |

Actifs (`sym`) : `^GSPC` S&P 500, `^NDX` Nasdaq 100, `IWDA.AS` MSCI World, `^STOXX50E` Euro Stoxx 50, `^FCHI` CAC 40, `^N225` Nikkei 225, `^FTSE` FTSE 100, `EEM` marchés émergents, `BTC-USD` Bitcoin, `GLD` or, `NVDA` NVIDIA, `BAYN.DE` Bayer, `ALO.PA` Alstom, `FGR.PA` Eiffage, `SAF.PA` Safran.

Options : `"ref"` choisit l'indice du résumé quotidien et du widget ; `"model": {"weights": {"trend": 25, "mom": 15, "vol": 20, "val": 15, "macro": 15, "sent": 10}, "th": {"renf": 80, "achat": 60, "cons": 40, "prud": 75}}` aligne le serveur sur des pondérations ou seuils modifiés dans le site.

### Cours de vos positions : `config/watchlist.json`
Ajoutez les tickers Yahoo Finance de vos lignes (`CW8.PA`, `ESE.PA`, `MC.PA`, `AAPL`…) : leur cours est mis à jour chaque soir et utilisé automatiquement dans l'onglet *Portefeuille* (même ticker, même devise).

### Autres canaux (secrets GitHub, tous optionnels)
| Secret | Effet |
|---|---|
| `NTFY_EMAIL` | copie de chaque notification par e-mail (service d'e-mail de ntfy.sh) |
| `NTFY_SERVER`, `NTFY_TOKEN` | serveur ntfy personnel ou sujet protégé |
| `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` | notifications Telegram (bot créé avec @BotFather) |
| `FRED_API_KEY` | utilise l'API FRED officielle (clé gratuite) au lieu des fichiers CSV publics |

Variable (pas secret) `SITE_URL` : à définir seulement si vous utilisez un nom de domaine personnalisé.

---

## Option : synchroniser le portefeuille entre appareils (Supabase)

Sans cette option, portefeuille et réglages restent dans le navigateur de chaque appareil (export/import JSON possible dans l'onglet *Portefeuille*).

1. Créez un projet gratuit sur [supabase.com](https://supabase.com).
2. *SQL Editor* → collez le contenu de `supabase/schema.sql` → *Run*.
3. *Authentication → URL Configuration* : **Site URL** = l'adresse de votre site ; ajoutez-la aussi dans *Redirect URLs*.
4. *Project Settings → API* : copiez **Project URL** et la clé **anon public** dans `app/config.js` (`supabaseUrl`, `supabaseAnonKey`), puis commitez. La clé *anon* est faite pour être publique : la sécurité repose sur les règles de `schema.sql` (chacun ne lit et n'écrit que sa propre ligne). Ne mettez jamais la clé *service_role* dans le site.
5. Dans le site, onglet *Portefeuille* : saisissez votre e-mail → lien de connexion → ouvrez-le sur chaque appareil.
6. Recommandé une fois connecté : *Authentication → Sign In / Providers* → désactivez **Allow new users to sign up** pour réserver l'accès à votre compte.

Un projet Supabase gratuit est mis en pause après une semaine sans aucune activité ; il se réactive en un clic depuis le tableau de bord Supabase.

---

## Fiabilité des données

- Chaque soir, l'historique quotidien depuis 2006 est retéléchargé en entier : corrections et ajustements de Yahoo sont donc repris automatiquement.
- Une réponse tronquée ou incohérente avec l'historique publié (écart médian > 3 %) est refusée.
- Si Yahoo échoue, Stooq prend le relais uniquement si ses cours recoupent l'historique (écart médian < 2 %) ; sinon la série garde ses dernières valeurs réelles et apparaît **en échec** dans *Réglages → État des séries*.
- Aucune donnée n'est inventée ni interpolée. Si toutes les séries échouent, l'exécution est marquée en échec, GitHub vous prévient par e-mail et le site garde les données de la veille.
- Le résumé de chaque exécution (scores, signaux, séries en échec) est visible dans *Actions → exécution → Summary*.

## Limites

- Yahoo Finance n'a pas d'API officielle : son format peut changer. Le secours Stooq et la conservation des données réelles limitent l'impact, mais une adaptation de `scripts/sources.mjs` peut un jour être nécessaire.
- Données retardées : clôtures quotidiennes, pas de temps réel.
- Dans un dépôt public, GitHub désactive les tâches planifiées après 60 jours sans activité. Les commits quotidiens du robot comptent normalement comme activité ; si la tâche est désactivée, GitHub l'indique et un clic la réactive.
- Le dépôt étant public, `config/` et `data/` sont visibles de tous (aucune donnée personnelle n'y est stockée ; le portefeuille reste dans le navigateur ou dans Supabase).
- Outil d'aide à la décision fondé sur un modèle statistique : ni garantie de performance, ni conseil en investissement.

## Structure du projet

```
index.html               page de l'application
app/engine.js            moteur de calcul (indicateurs, MOS, signaux, simulateur, alertes), partagé site / serveur
app/app.js               interface (vues, graphiques, portefeuille, synchronisation)
app/style.css            thème sombre, responsive
app/config.js            réglages de déploiement (Supabase optionnel)
manifest.webmanifest     installation sur téléphone (PWA)
sw.js                    fonctionnement hors ligne
data/                    données publiées (mises à jour par le workflow) — ne pas modifier à la main
config/alerts.json       règles d'alerte push et résumé quotidien
config/watchlist.json    tickers supplémentaires pour le portefeuille
scripts/update.mjs       pipeline quotidien
scripts/sources.mjs      Yahoo, Stooq, FRED, Shiller
scripts/notify.mjs       ntfy, Telegram
.github/workflows/update.yml   planification et déploiement
widget/                  widget iPhone (Scriptable)
supabase/schema.sql      table et règles de sécurité de la synchronisation
```

## Tester sur son ordinateur (facultatif)

Avec Node.js 20 ou plus récent :

```
node scripts/update.mjs        # met à jour data/ (sans notification si NTFY_TOPIC n'est pas défini)
python3 -m http.server 8000    # puis ouvrir http://localhost:8000
```
