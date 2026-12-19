# Hisab — Home Construction Expense Tracker

Ghar na kaam na kharcha no hisab. Ketla pan person add karo, dar ek nu alag data
(categories, expenses, advance payments, receipt photos, PDF report).

**Aa version GitHub par push thai shake ane Vercel par deploy thai shake.**
Local par chale tyare database embedded (PGlite) ane photos `data/` ma save thay chhe;
Vercel par `DATABASE_URL` (Neon / Vercel Postgres) set karo — database ane photos
banne tya j save thay chhe.

---

## 1. Local par chalavo (npm thi)

**Node.js 22 (LTS)** install karo: https://nodejs.org

```
npm install
npm run dev
```

Terminal ma aa dekhaashe:

```
[web]   ➜  Local:   http://localhost:3000/
[server] listening on :3001 (dev-api)
```

Browser ma kholo: **http://localhost:3000**

> `pnpm` ni jarur nathi. Windows par `npm` pan block thay to `npm.cmd install` ane
> `npm.cmd run dev` lakho.

Data kya save thay chhe (local): `data/pgdata/` (database) ane `data/uploads/` (photos).
Backup mate `data/` folder ni copy rakho. Reset mate app bandh karo, `data/` delete karo,
ane `npm run dev` fari chalu karo.

---

## 2. GitHub par push karo

Pehli var:

```
git init
git add .
git status
```

`git status` ma **`node_modules/`, `data/`, `dist/`, `.env` na dekhaavu joiye** —
`.gitignore` te badhu ignore kare chhe. Jo dekhaay to `.gitignore` check karo.

```
git commit -m "Hisab app"
git branch -M main
git remote add origin https://github.com/<tamaru-username>/hisab.git
git push -u origin main
```

(GitHub par pehla ek **empty repository** banavo — README/gitignore add na karo.)

### Push ma error aave to

- **`node_modules` / moti files na lidhe reject thay** (100 MB limit):
  ```
  git rm -r --cached node_modules data dist
  git commit -m "Remove ignored files"
  git push -u origin main
  ```
  (`.gitignore` pehla thi j aa badhu ignore kare chhe, etle navi repo ma aa problem na aave.)
- **Authentication failed / password na chale** — GitHub have password accept nathi karto.
  GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained token**
  banavo (repo access: Contents read/write), ane password ni jagya e te token nakho.
  Athva GitHub Desktop / `gh auth login` vaparo.
- **`remote contains work that you do not have locally`** — repo khali nathi:
  ```
  git pull --rebase origin main
  git push -u origin main
  ```
- **`remote origin already exists`**:
  ```
  git remote set-url origin https://github.com/<tamaru-username>/hisab.git
  ```

---

## 3. Vercel par deploy karo

Vercel par filesystem read-only ane temporary chhe, etle **database joiye**.
Free **Neon** (https://neon.tech) athva Vercel nu **Postgres** vaparo.

1. **Database banavo:** Neon par project banavo ane **connection string** copy karo
   (`postgresql://user:password@host/dbname?sslmode=require`).
   (Athva Vercel → Project → **Storage** → Create Database → Postgres.)
2. **Vercel par import karo:** https://vercel.com/new → **Import Git Repository** →
   tamaru `hisab` repo select karo.
3. **Settings:**
   - Framework Preset: **Other**
   - Build Command: `npm run build:web` (vercel.json ma pehla thi set chhe)
   - Output Directory: `dist/public` (vercel.json ma pehla thi set chhe)
   - **Environment Variables** ma add karo:
     - `DATABASE_URL` = tamari Postgres connection string
     - (optional) `UPLOAD_SECRET` = koi pan random lamba string (photo upload links sign karva)
4. **Deploy** dabavo. Pehli request par database tables jate bani jaashe
   (migrations automatic chale chhe) ane Person 1 / Person 2 khali sathe aavse.
5. **Redeploy:** koi change push karya pachhi Vercel jate navu deploy kare chhe.
   Environment variable badalyo hoy to Vercel → Deployments → … → **Redeploy** karo.

**Vercel par kai badlay chhe:**
- Database: `DATABASE_URL` (Postgres). `data/` folder vaparatu nathi.
- Receipt photos: database ma (`app_files_data` table) save thay chhe, `/app-storage/...` thi serve thay chhe.
- API: `api/index.ts` (Vercel serverless function) — `/trpc/*`, `/api/*`, `/app-storage/*`
  badha tya rewrite thay chhe (`vercel.json`).
- Frontend: `dist/public` static build.

---

## Commands

| Command | Kaam |
|---|---|
| `npm install` | Dependencies install kare (ek var) |
| `npm run dev` | Development server chalu kare (http://localhost:3000) |
| `npm run build` | Production build banave (`dist/`) |
| `npm start` | Production build chalu kare (Node server) |
| `npm test` | Tests chalave |
| `npm run typecheck` | TypeScript check |

## Features

- **Persons** — jetla joiye tetla add / rename / remove karo; dar ek nu data alag
- **Categories** — koi pan category banao, rename karo, delete karo
- **Expenses** — category → name → amount; edit ane delete
- **ADVANCE payment** — checkbox thi mark karo; dashboard ane PDF ma alag section
- **Receipt photo** — expense sathe image attach karo (5 MB sudhi)
- **PDF report** — dar page par 10 expense, category totals, advance total, grand total
- **Gujarati** — "ઘર હિસાબ" touches, PDF ma Gujarati heading

## Troubleshooting

- **`node` command not found** → Node.js 22+ install karo ane terminal fari kholo.
- **Port 3000 already in use** → `.env` banavi ne `PORT=4000` lakho.
- **Browser ma `ECONNREFUSED` (API band)** → terminal ma `[server] listening on :3001 (dev-api)`
  dekhaavu joiye. Na dekhaay to Node 22+ check karo ane `npm run dev` fari chalavo.
- **Vercel par 500 / database error** → `DATABASE_URL` environment variable set chhe ke nahi
  check karo, ane redeploy karo.
- **Vercel par photo upload na thay** → `DATABASE_URL` set hovu joiye (photos DB ma save thay chhe).
