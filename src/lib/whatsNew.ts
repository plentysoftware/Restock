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
    version: '1.3.0',
    about: 'Join Plenty Connect like every Plenty app, a tidier Sync server page, and last week’s specials hidden at a shop Restock couldn’t check.',
    changes: [
      'Join Plenty Connect the way the Plenty apps do: scan its QR code, or type its address and code. Everything between your phone and Plenty Connect is encrypted, even at home.',
      'On Android, with another Plenty app already on Plenty Connect, Restock offers to use it: no QR code at all. The Plenty Connect app can add Restock from its list too, and leaving Plenty Connect from any Plenty app leaves Restock as well.',
      'A tidier Sync server page: Sync now, Resync, the addresses and what this phone shares are on the server’s own page. On Plenty Connect, phones and admin are in the Plenty Connect app and on its page.',
      'Home Assistant shows “Linked through Plenty Connect” when Plenty Connect looks after it.',
      'Last week’s specials don’t count once the shop’s sale week has changed: when Restock can’t check a shop (Woolworths was down for days), its old specials are hidden and its full price is used, so you’re never sent there for a special that’s over. Aldi’s count for 7 days. A small notice on Home says so, with Try again and View.',
    ],
    inStores: [
      'Join Plenty Connect with its QR code or a typed code.',
      'A tidier Sync server page.',
      'Last week’s specials are hidden when a shop can’t be checked, so comparisons use its full price.',
    ],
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
