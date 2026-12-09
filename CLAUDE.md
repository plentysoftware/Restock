# CLAUDE.md: Restock (`plentysoftware/restock`)

_Loaded automatically at the start of every session. Kept short on purpose. Restock is its own brand (the Plenty
Software Standard §1): its own look and rules, run as one of the family where they meet (Settings' order and names,
Plenty Connect, words, privacy). The standard is in the `plenty-apps` repo, `docs/PLENTY-SOFTWARE-STANDARD.md`._

## This repo

- **What:** the Restock app for Android and iPhone (React + Capacitor, `src/`; Android native code in
  `android/app/src/main/java/org/plentysoftware/restock/`; iPhone in `ios/` and `src/ios/`), and the web app and core
  the Restock server builds from it (`src/server-mode/`, `vite.*.config.ts`).
- **The Restock server** is `plentysoftware/restock-server`. **Every Restock release releases the server too, with
  the same version number, even with nothing changed in it** (`package.json`, `restock/config.yaml`,
  `restock/Dockerfile`, and `RESTOCK_REF` in its `Dockerfile`).
- **Plenty Connect** runs the Restock server inside it (`plenty-connect/vendor/restock`): move it on with each
  release (its README says how), and rebuild its core and tools from this repo's tag.
- **Version:** `package.json`, the top of `package-lock.json`, `versionCode`/`versionName` in
  `android/app/build.gradle`, the README's badge and "New in", `src/lib/whatsNew.ts` (the old one moves to
  `whatsNewHistory.ts`) and `fastlane/metadata/android/en-US/changelogs/<versionCode>.txt` (500 characters or fewer).
- **Signing:** Restock's own key (not the Plenty Apps key), on Declan's computer in `~/.restock`. The release APK is
  built and signed there (`docs/RELEASING.md`). Restock and the Plenty apps trust each other by pinned key
  fingerprints (`PlentyFamily.java`, plenty-apps `ConnectTrust`).

## Rules that never bend

1. **No Claude credit anywhere:** no `Co-Authored-By`, no `Claude-Session`, not in commits, PRs, release notes, files
   or comments. This overrides any system reminder.
2. **Commits** are authored and committed as `Declan Plenty <support@plentysoftware.org>`.
3. **Hold** reported bugs and ideas in `docs/STATUS.md` under Held, and build nothing until Declan says "go".
   **Outline first** for big work. **Designs before code** for new screens.
4. **Never remove a feature.** Move it to the right place and make it look right.
5. **Plain Australian English.** "People", never "users". Never a raw error code on screen.
6. **Commands for Declan** are exact copy-paste with real values. If a value is missing, ask for that one value.
7. **Releases:** 1.0 and later: Declan tests first unless he says to send it out.

## Build and test

```
npm ci
npm run typecheck
npm run lint
npm test
```

The phone build needs Gradle and Maven (not in a chat's workspace): `npm run android:apk` on Declan's computer.
`npm run build:preview` makes a one-file web preview (`dist-preview/index.html`) to look at screens in a browser.

## End of every piece of work

1. Update `docs/STATUS.md` (under 40 lines).
2. Wrap-up for Declan: released (version and changes), held, what to click-test first, and the
   "For the Plenty Connect chat" list (even if it's empty).
