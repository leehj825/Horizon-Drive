# Release checklist

## Remove before release
- **Test mode** (all cars/locations open, free credits). Search the code for `TEST-MODE` and `testMode`:
  - `src/data/progression.ts` — `isBiomeUnlocked`, `modeAvailable`
  - `src/ui/Menus.ts` — the `testMode` action and the Settings toggle
  - `src/data/saveState.ts` — `Settings.testMode`
  - `src/i18n/translations.ts` — `ui.testMode`, `ui.testModeHint` (EN + KO)
- Check `window.__hd` (debug handle in `src/main.ts`) is acceptable to ship, or remove it.

## You provide (not in the repo)
- Release keystore + `ANDROID_KEYSTORE_*` repository secrets (see README).
- Play Console: app listing, content rating, data safety form, privacy policy URL (`docs/PRIVACY.md`).

## Before uploading
- `npm test`, `npm run build`, `node sim/flow.cjs` (dev server on :5199).
- Regenerate store graphics: `node store/make-assets.cjs` (dev server on :5199).
- Bump `VERSION_CODE` handling is automatic (CI run number); check `versionName` in `android/app/build.gradle`.
