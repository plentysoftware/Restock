# Restock: status

## Where it is

- **1.4.0** (10 December 2026), with the Restock server 1.4.0 and Plenty Connect 0.22.0.
- Joins Plenty Connect with no QR code on a phone that's already on it (the family door, trusted by pinned keys both
  ways); the Plenty Connect app's page for Restock can Sync now and Resync it.
- Settings in the standard's order: Plenty Connect, Other ways to sync, Your data, Backups, Recycle bin, Restock's own
  pages, Notifications, Permissions, Make it yours, Accessibility, Language and region, Format, Privacy and security,
  Advanced, Help, Send feedback, About.
- Recycle bin (`src/lib/bin.ts`): deletes wait 30 days on this phone; Put back, Put all back, Empty bin.
- Home has the settings cog; the tab bar meets the screen's edges. Reset to default in Make it yours.
- Cards and barcodes kept out of screenshots (Android `FLAG_SECURE`). Android's App settings opens Settings.

## Held (waiting for Declan's go)

- Nothing.

## Known issues

- Debug builds of Restock and the Plenty apps are signed with different debug keys, so the family door only works
  between release builds (or a debug build of each signed alike).

## Click-test first

- On a phone already on Plenty Connect 0.22.0: Restock offers "Join Home as Declan"; the Plenty Connect app lists
  Restock, joins it, and its page's Sync now and Resync work.
- Delete a pantry item, then Settings → Recycle bin → Put back.

## For the Plenty Connect chat

- Nothing (this round did both sides).
