# Cyclo'Fix — espace client

Cette application permet aux clients de l'atelier Cyclo'Fix de créer un compte, de se connecter et de gérer leur mot de passe. Les pages sont rendues par Express avec EJS. Les comptes et les sessions sont enregistrés dans PostgreSQL.

## Ce que l'application permet

- Créer un compte avec prénom, nom, email et mot de passe. L'email est unique sans tenir compte des majuscules et son format est contrôlé par l'API et par PostgreSQL (`users_email_format`). Le mot de passe doit contenir entre 10 et 256 caractères, dont au moins un chiffre ; le client est connecté directement après l'inscription.
- Se connecter et se déconnecter. En cas d'identifiants incorrects, le même message et un délai minimum commun sont utilisés pour ne pas révéler si l'email correspond à un compte.
- Voir son prénom, son nom, son email et la date de création du compte.
- Changer son mot de passe après saisie de l'ancien et confirmation du nouveau. Les autres sessions et tout code de réinitialisation encore actif sont invalidés ; la session utilisée reste active.
- Retrouver l'accès à son compte avec un code à six chiffres lu par Karim. Le code expire après 15 minutes, ne sert qu'une fois et est remplacé par une nouvelle demande. Cinq erreurs invalident le code. Une demande répond de la même façon que l'email existe ou non.
- Utiliser la documentation de l'API sur `/api-docs`. Karim y lit le code avec la clé `API_KEY`.

Les mots de passe sont hachés avec Argon2id (`m=19456, t=2, p=1`). L'application n'enregistre jamais les mots de passe en clair. Le module `crypto` de Node.js sert à générer les jetons de session et les codes de récupération, comparer les secrets en temps constant (`timingSafeEqual`) et calculer l'empreinte SHA-256 des jetons.

## Prérequis

Installez Node.js (version 20 ou plus récente) depuis [nodejs.org](https://nodejs.org/) et PostgreSQL depuis [postgresql.org](https://www.postgresql.org/download/). Pendant l'installation de PostgreSQL, notez le mot de passe choisi pour l'utilisateur `postgres` et vérifiez que ses outils en ligne de commande sont disponibles.

Il faut également :

- `npm`, installé avec Node.js ;
- les commandes `psql` et `createdb`, installées avec PostgreSQL.

Si `psql` ou `createdb` est introuvable :

- **Windows** : ajoutez le dossier `bin` de PostgreSQL (par exemple `C:\Program Files\PostgreSQL\17\bin`) à la variable d'environnement `PATH`, puis rouvrez le terminal.
- **Linux** : si l'utilisateur courant n'a pas de rôle PostgreSQL, passez par `sudo -u postgres createdb cyclo_fix` pour créer la base (et définissez un mot de passe ou utilisez un rôle dédié dans `DATABASE_URL`).

## Installation

Ouvrez un terminal à la racine du projet et installez les paquets JavaScript :

```bash
npm install
```

Créez la base de données (l'exemple ci-dessous utilise le rôle `postgres`) :

```bash
createdb -U postgres cyclo_fix
```

Copiez le fichier de configuration d'exemple :

```bash
cp .env.example .env
```

Sous Windows PowerShell, utilisez `Copy-Item .env.example .env` à la place de `cp`. Ouvrez ensuite `.env` dans un éditeur de texte et renseignez `DATABASE_URL` avec vos identifiants PostgreSQL (et le mot de passe choisi à l'installation).

Générez une clé aléatoire pour l'outil de Karim :

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Copiez le résultat à la place de `CHANGE_ME` dans `API_KEY`. Le serveur refuse de démarrer si `API_KEY` est absente, contient moins de 32 octets ou commence par `CHANGE_ME`. Ne partagez pas cette clé et ne publiez jamais le fichier `.env`.

Exemple de configuration :

```dotenv
PORT=3000
DATABASE_URL=postgresql://postgres:VOTRE_MOT_DE_PASSE@localhost:5432/cyclo_fix
API_KEY=REMPLACER_PAR_LA_CLE_GENEREE
```

Si le mot de passe PostgreSQL contient des caractères spéciaux (`@`, `:`, `/`, `#`, `%`, etc.), encodez-les en URL dans `DATABASE_URL`.

## Créer les tables et les comptes d'exemple

Une fois `.env` créé et renseigné, exécutez :

```bash
npm run initDB
npm run remplir
```

Ces deux commandes passent par `scripts/run-sql.js` et lisent directement `DATABASE_URL` depuis `.env` (elles fonctionnent donc quel que soit le rôle PostgreSQL configuré).

- `initDB` crée les tables sans supprimer les données existantes. *(Sur une base déjà créée avec une ancienne version du schéma, `CREATE TABLE IF NOT EXISTS` ne modifie pas la contrainte `users_email_format` existante : supprimez et recréez la contrainte avec `ALTER TABLE`, ou recréez la base.)*
- `remplir` ajoute les deux comptes d'exemple ci-dessous. Relancer cette commande réinitialise leurs mots de passe, ferme leurs sessions et supprime leurs codes de récupération. Ne jamais l'exécuter en production.

| Email | Mot de passe |
| --- | --- |
| alice@test.com | CycloFix2026! |
| bob@test.com | CycloFix2026! |

## Lancer l'application

```bash
npm start
```

Ouvrez ensuite [http://localhost:3000](http://localhost:3000). Les pages disponibles sont l'accueil (`/`), l'inscription (`/register`), la connexion (`/login`), l'espace client (`/account`), le changement de mot de passe (`/change-password`) et la récupération (`/forgot`).

Le serveur protège `/account` et `/change-password` : sans session valide, il redirige vers `/login` en conservant la page demandée pour y revenir après connexion. Le navigateur envoie un cookie `HttpOnly` (`SameSite=Lax`) valable deux heures. PostgreSQL conserve uniquement l'empreinte SHA-256 du jeton et permet plusieurs sessions simultanées par compte. La déconnexion supprime la session en base, ce qui invalide aussi une copie du jeton.

### Déploiement en production

- Utilisez impérativement HTTPS afin de protéger les mots de passe, les cookies de session et la clé `API_KEY`.
- La variable `NODE_ENV=production` active l'attribut `Secure` sur le cookie de session `cyclo_fix_session` (dans `utils/session.js`). Ne définissez pas `NODE_ENV=production` sur une adresse HTTP brute, sinon le navigateur refusera d'envoyer le cookie et la connexion ne fonctionnera pas.
- `trust proxy` n'est pas activé par défaut dans `app.js` (pour éviter l'usurpation d'en-têtes type `X-Forwarded-For`). Si l'application est placée derrière un reverse proxy qui termine HTTPS, configurez-le explicitement selon votre infrastructure.

## Documentation et tests

La documentation Swagger est disponible à [http://localhost:3000/api-docs](http://localhost:3000/api-docs). Elle décrit toutes les routes de l'API, leurs paramètres et leurs réponses.

- Pour **Karim** (`GET /api/auth/karim/code`) : cliquez sur **Authorize**, saisissez la valeur de `API_KEY` dans `apiKeyAuth` (`x-api-key`), puis testez la route avec l'email du client.
- Pour tester les routes client protégées depuis Swagger UI, exécutez d'abord `/auth/login` ou `/auth/register` dans cette même page : le navigateur reçoit et renvoie automatiquement le cookie `HttpOnly`.

Pour lancer les tests unitaires (**sans** avoir besoin de démarrer PostgreSQL) :

```bash
npm test
```

Pour vérifier l'application complète avec PostgreSQL, démarrez d'abord le serveur avec `npm start`, puis lancez dans un deuxième terminal :

```bash
npm run verifier
```

Ce vérificateur contrôle le schéma, les pages, Swagger, les validations, les sessions, la récupération et l'outil de Karim. Il crée un compte temporaire puis le supprime à la fin, sans remettre la base à zéro.

## Organisation des fichiers

- `serveur.js` et `app.js` : vérification de configuration, démarrage et configuration Express ;
- `routes/` et `controllers/` : adresses de l'API, annotations OpenAPI et adaptation des réponses HTTP ;
- `services/` : règles métier, accès PostgreSQL et gestion des sessions ;
- `middlewares/` : protection des pages (`pageAuth.js`) et des routes API (`auth.js`) ;
- `utils/session.js` : lecture/écriture du cookie de session et empreinte SHA-256 ;
- `database/` : connexion PostgreSQL (`index.js`), schéma (`init.sql`) et comptes d'exemple (`seed.sql`) ;
- `views/` : pages EJS et menu partagé (`header.ejs`) ;
- `public/` : styles (`style.css`) et JavaScript client léger (`app.js`) ;
- `docs/swagger.js` : configuration OpenAPI / Swagger ;
- `scripts/run-sql.js` : exécution portable des scripts SQL via `DATABASE_URL` ;
- `test/auth.test.js` et `scripts/verifier.js` : tests unitaires et vérification bout en bout.

## Choix techniques et limites connues

Là où le cahier des charges et le questionnaire ne tranchent pas, les choix suivants ont été retenus :

- **Requêtes JSON via `fetch`** : `app.js` utilise uniquement `express.json` (pas de `express.urlencoded`) et `/account` charge le profil depuis `/api/auth/me`. JavaScript doit donc être activé dans le navigateur.
- **Cookie de session** : les réponses de connexion et d'inscription ne contiennent pas le jeton brut dans leur JSON. Le navigateur reçoit un cookie `HttpOnly` valable deux heures ; les routes protégées acceptent uniquement ce cookie.
- **Plafond de 256 caractères sur les mots de passe** : évite de surcharger Argon2id avec des entrées démesurées tout en acceptant largement les phrases de passe longues.
- **Code de récupération lisible en base** : conservé en clair pendant 15 minutes dans `password_reset_codes` afin que Karim puisse le lire au client avant la mise en place de l'envoi d'emails ; l'endpoint est protégé par `API_KEY` (au moins 32 octets aléatoires).
- **Cinq essais maximum sur le code de récupération, sans limitation par IP** : limite la force brute sur 6 chiffres ; en contrepartie, un tiers connaissant l'email d'un client pourrait invalider un code en 5 tentatives erronées (le client devra alors redemander un code).
- **Pas de limitation de débit globale par IP** sur `/login` et `/forgot` : la protection contre l'énumération de comptes repose sur la vérification Argon2 systématique (`DUMMY_HASH`), les messages génériques et un délai minimum commun de 250 ms.
- **Message de déconnexion** : le serveur et la vue affichent `« Vous êtes déconnecté »`, comme demandé.
- **Hors périmètre de cette étape** : envoi d'emails, suivi des réparations, rendez-vous, paiements, connexion Google/Facebook et comptes du personnel.
