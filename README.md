# Motown

The school web app for Achimota School: a public site (home, gallery, map, about, PTA shop), online admission for placed students, and portals for students, teachers and the school's admin offices.

- **Frontend:** React 19 + Vite (`src/`)
- **Backend:** Node.js + Express + MongoDB/Mongoose (`backend/`), Socket.IO for chat and video conferences, Cloudinary for uploads

## Running it locally

You need Node.js 22 and a MongoDB database (local or Atlas).

```bash
npm install
cd backend && npm install && cp .env.example .env
```

Fill in `backend/.env` (at least `MONGO_URI`; `AUTH_SECRET` is required in production), then:

```bash
cd backend && npm run dev
```

```bash
npm run dev
```

The site runs at http://localhost:5173 and the API at http://localhost:5000. Set `VITE_API_URL` if the API is elsewhere.

### Demo data and sign-ins

The seed scripts in `backend/` (`seedAll.js`, `seedPhase3.js`, `seedAdminPortals.js`, `seedStudents.js`, `seedTeacher.js`, …) create demo accounts with **random passwords**. They are printed when the script runs and saved to `backend/seed-credentials.json`, which git ignores. Re-running a seed leaves existing accounts' passwords alone unless you pass `--reset-passwords`.

## Checks

```bash
npm run lint
```

```bash
npm run build
```

```bash
cd backend && npm test
```

The backend tests start their own throwaway MongoDB (via `mongodb-memory-server`), so no database is needed; the first run downloads a MongoDB server binary. GitHub Actions runs all three on every pull request (`.github/workflows/ci.yml`).

## Online admission with placement tokens

Only students posted to Achimota by the school placement system can apply online.

1. **Admissions office** (Student Data account → *Placements & tokens*): import the placement list as CSV (columns are matched by header and can be re-mapped). Each student gets a single-use admission token tied to their JHS index number and name.
2. **Getting the token to the student:** print token slips, hand a token over at the desk (*Issue at office*, which is recorded), or send it by SMS/email when the list includes a phone number or email address.
3. **Student** (`/student/prospect`): enters index number, surname and token. Once verified, the application opens with index number, programme, residence and gender filled in from the placement and locked. Submitting uses the token up.

SMS and email run in **demo mode** until the school chooses providers: nothing is sent, and the *Outbox* tab shows each message as the student would receive it. To go live, implement the provider in `backend/utils/notify.js` and set `SMS_PROVIDER` / `EMAIL_PROVIDER`.

## Known gaps

- **Shop payments are a demo.** Orders are saved and priced by the server, but no payment provider is connected; orders stay *Pending* until the Accounts portal marks them paid.
- Prices are stored as decimal numbers rather than integer pesewas.
- Rate limits are kept in memory, so they reset on restart and aren't shared between server instances.
