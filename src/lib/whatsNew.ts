// 0.12.9: what changed in each version, in plain words, kept in the app itself: nothing is fetched
// to show it. After an update Restock offers it once ("See what's new" / "I'll figure it out"),
// and it stays in Settings → What's new. 0.12.10: only the latest version is kept here (the page
// showed the last four); older ones are on the GitHub page the screen links to.
export interface VersionNotes {
  version: string;
  /** One line that sums the version up. */
  about: string;
  changes: string[];
  /** 0.20.3: what Google Play's and the App Store's copies list instead (nothing about other places to get Restock, or what those copies leave out). */
  inStores?: string[];
}

export const WHATS_NEW: VersionNotes[] = [
  {
    version: '1.4.0',
    about: 'Join Plenty Connect with no QR code, Settings in the Plenty apps’ order, and a recycle bin.',
    changes: [
      'On a phone that’s already on Plenty Connect, Restock offers to join it as you, with one tap: no QR code. The Plenty Connect app lists Restock with your other apps, joins it, and can Sync now or Resync it. Needs Plenty Connect 0.22.0.',
      'Settings in the Plenty apps’ order: Plenty Connect first, with Other ways to sync under it (your own Restock server, phone to phone, a cloud folder and Home Assistant). The server you don’t use says why it’s off. Privacy and security, Language and region and Format are named as in every Plenty app.',
      'A recycle bin: anything you delete waits in Settings → Recycle bin for 30 days. Put back brings it back, on your household’s other phones too.',
      'The settings cog is back at the top right of Home, and the tab bar meets the edges of the screen.',
      'Reset to default in Make it yours brings back Restock’s own colours in one tap.',
      'Cards and their barcodes are kept out of screenshots on Android.',
    ],
    inStores: ['Settings in the Plenty apps’ order, and a recycle bin.', 'Card numbers kept out of screenshots.'],
  },
];

const KEY = 'restock.seenVersion';
// 0.17.0: the version before this update, kept so What's new can offer every version skipped since.
const FROM_KEY = 'restock.updatedFrom';

/** The version this phone or browser last opened, if it has been noted. */
export function seenVersion(): string | undefined {
  try {
    return window.localStorage.getItem(KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

export function noteSeenVersion(version: string): void {
  try {
    const before = window.localStorage.getItem(KEY);
    if (before && before !== version) window.localStorage.setItem(FROM_KEY, before);
    window.localStorage.setItem(KEY, version);
  } catch {
    // Private windows may refuse: the box may show again next time, nothing else.
  }
}

/**
 * Whether to offer "See what's new": this version hasn't been opened here before, by someone
 * already set up. A brand-new install is never asked (everything is new). On a Restock server's
 * web page a browser's first visit can't be told from a new household's, so it isn't asked either
 * (`firstVisitAsks` false): that browser is asked from the next update on.
 */
export function shouldOfferWhatsNew(current: string, seen: string | undefined, onboarded: boolean, firstVisitAsks = true): boolean {
  if (!onboarded || seen === current) return false;
  if (seen === undefined && !firstVisitAsks) return false;
  return WHATS_NEW.some((v) => v.version === current);
}

/** The version this phone had before its last update, if known. */
export function updatedFrom(): string | undefined {
  try {
    return window.localStorage.getItem(FROM_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/** "0.14.6" < "0.17.0", number by number. */
export function versionBefore(a: string, b: string): boolean {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) < (pb[i] ?? 0);
  }
  return false;
}

/**
 * 0.17.0: the versions skipped between the one this phone had and this one (newest first): after
 * 0.14.6 → 0.17.0, that's 0.16.0 down to 0.15.0. None when no update was skipped, or it isn't known.
 */
export function skippedNotes(from: string | undefined, current: string, earlier: VersionNotes[]): VersionNotes[] {
  if (!from || !versionBefore(from, current)) return [];
  return earlier.filter((v) => versionBefore(from, v.version) && versionBefore(v.version, current));
}
