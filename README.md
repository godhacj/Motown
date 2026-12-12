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

### Real accounts (no demo data)

On a fresh database, create the first Management (headmaster) login and nothing else:

```bash
cd backend && npm run create-admin -- --username headmaster --name "Headmaster"
```

It prints a temporary password once; the first sign-in asks for a new one (`--reset` gives an existing login a new temporary password). From there:

- **Admins** for every portal: Management portal → *New account*.
- **Teachers**: Data portal → Staff Data → *Add teacher*, or *Import* a CSV.
- **Students already at the school**: Data portal → Student Data → *Add student*, or *Import* a CSV. New intakes still come in through Placements and Applications.

Each new teacher or student signs in with their staff / student ID (assigned as `ACH-T-001…` / `ACH-S-0001…` when left blank) and a temporary password shown once to the office, then chooses their own.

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

The backend tests start their own throwaway MongoDB (via `mongodb-memory-server`), so no database is needed; the first run downloads a MongoDB server binary. GitHub Actions runs all three on pull requests and on pushes to `main` and `claude/**` branches (`.github/workflows/ci.yml`).

## Online admission with placement tokens

Only students posted to Achimota by the school placement system can apply online.

1. **Admissions office** (Student Data account → *Placements & tokens*): import the placement list as CSV (columns are matched by header and can be re-mapped). Each student gets a single-use admission token tied to their JHS index number and name.
2. **Getting the token to the student:** print token slips, hand a token over at the desk (*Issue at office*, which is recorded), or send it by SMS/email when the list includes a phone number or email address.
3. **Student** (`/student/prospect`): enters index number, surname and token. Once verified, the application opens with index number, programme, residence and gender filled in from the placement and locked. Submitting uses the token up.

SMS and email run in **demo mode** until the school chooses providers: nothing is sent, and the *Outbox* tab shows each message as the student would receive it. To go live, implement the provider in `backend/utils/notify.js` and set `SMS_PROVIDER` / `EMAIL_PROVIDER`.

## Passwords

- Everyone can change their own password in **Settings → Account & security** (at least 8 characters). Changing it signs out every other device.
- **Forgot password?** on the student and teacher sign-in pages records a request; the account shows *Asked for a password reset* in Student Data / Staff Data. The office checks the person's ID and presses **Reset password**, which shows a temporary password once. Signing in with it gives no access until the person chooses a new password.
- Admin accounts are reset by Management (*Accounts* tab → open the account → *Reset password*). New admin accounts also choose their own password at first sign-in.
- Every reset is written to the audit log. Existing passwords are kept as they are.

## PTA Shop payments

The server prices every order from the catalogue, reserves the stock, and keeps payment *Pending* until it is confirmed.

- `PAYMENT_PROVIDER=demo` (default): no money is taken. The PTA Office confirms payment in the Accounts portal.
- `PAYMENT_PROVIDER=paystack` with `PAYSTACK_SECRET_KEY`: buyers pay by Mobile Money or card on Paystack. An order is marked *Paid* only when Paystack confirms the exact total in GH₵ (on the buyer's return and through the signed webhook at `/api/orders/payment/webhook`). Online payments not finished within an hour are cancelled and their stock released.
- Cancelling an order (Accounts portal) puts its items back in stock once; cancelled orders can't be reopened, and handed-over orders can't be cancelled (mark them *Refunded*).
- Amounts are rounded to the pesewa when saved.

## Known gaps

- **SMS and email delivery are demo-only** until the school picks providers (see above).
- **Paystack needs the school's account keys** before real payments can be taken; until then checkout runs in demo mode.
