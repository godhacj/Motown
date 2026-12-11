# Handbook screenshots

Everything runs against a throwaway in-memory database, never the live one.

1. Start a demo database (port 27999) and fill it:
   ```bash
   node docs/handbook/screens/demo-db.cjs &
   cd backend && MONGO_URI=mongodb://127.0.0.1:27999/motown node seedAll.js && MONGO_URI=mongodb://127.0.0.1:27999/motown node seedPhase3.js && cd ..
   node docs/handbook/screens/demo-passwords.cjs   # every demo account gets Demo@12345
   node docs/handbook/screens/demo-images.mjs      # gallery items use the built-in /assets pictures
   ```
2. Start the API (`MONGO_URI=mongodb://127.0.0.1:27999/motown node backend/index.js`) and the site (`npm run dev`).
3. Take the shots and compress them into `docs/handbook/img/`:
   ```bash
   node docs/handbook/screens/shots.cjs && node docs/handbook/screens/situ.cjs && python3 docs/handbook/screens/convert.py
   ```
4. Rebuild the PDF: `python3 docs/handbook/build.py`.
5. Delete `backend/seed-credentials.json` and `server/` that the seeds write.

- `showcase.html` / `showcase.jsx`: each shared component on its own (`?only=modal|confirm|gate|share` for dialogs).
- `shots.cjs`: screenshots of the showcase. `situ.cjs`: components inside real pages (signs in as demo accounts).
- `e-*` images (payment, password reset, admission gate) come from earlier end-to-end runs; retake by hand if those screens change.
