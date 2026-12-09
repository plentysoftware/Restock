import type { PriceReading } from '../types';
import { zoneWeekStart } from './checkSchedule';

// 1.3.0: last week's specials don't count once the shop's sale week has changed.
//
// Woolworths was down for days after a cyber attack, and Restock kept last week's specials: it could send
// someone to Woolworths for a "special" that had ended. So each shop's specials belong to the sale week they
// were found in:
//   Coles and Woolworths  the week runs Wednesday to Tuesday, in the shop's state. At the 4 am check on
//                         Wednesday, a special from an earlier week stops counting (until 4 am it still does:
//                         the check hasn't had its chance).
//   Aldi                  specials start on Wednesdays and on Saturdays, so each lasts 7 days from when it was
//                         found.
// A special that doesn't count any more is dropped and the shop's full (shelf) price is used instead, so every
// comparison, the On special filter and count, "cheapest at", list totals and notifications go by the full
// price. Full prices are never dropped. The check is on the date of the special, so one synced from another
// phone or the server is dropped the same way. Deals.java does the same on Android (widgets, notifications);
// the Restock server does it for what a ticked line cost (data.mjs).

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Coles and Woolworths' specials change overnight into Wednesday; the 4 am check is the first to see them. */
export const CHANGEOVER_MS = 4 * HOUR;
/** Aldi: a special counts for 7 days from when it was found. */
export const ALDI_DAYS = 7;

/** The time zone of each state, for its shops' sale week (daylight saving is the shop's, not the phone's). */
const STATE_ZONES: Record<string, string> = {
  QLD: 'Australia/Brisbane',
  NSW: 'Australia/Sydney',
  ACT: 'Australia/Sydney',
  VIC: 'Australia/Melbourne',
  TAS: 'Australia/Hobart',
  SA: 'Australia/Adelaide',
  NT: 'Australia/Darwin',
  WA: 'Australia/Perth',
};

/** "Southport QLD 4215" → "Australia/Brisbane"; undefined when no state is in it. */
export function zoneOfArea(label: string | undefined): string | undefined {
  const m = /\b(QLD|NSW|ACT|VIC|TAS|SA|NT|WA)\b/.exec(String(label ?? '').toUpperCase());
  return m ? STATE_ZONES[m[1]] : undefined;
}

let shopZone: string | undefined;
/** The zone of the shops you use (Settings → your area). recs.ts keeps it up to date; the device's own until then. */
export function setShopZone(zone: string | undefined): void {
  shopZone = zone;
}
export const currentShopZone = (): string | undefined => shopZone;

const weekly = (chain: string) => chain === 'coles' || chain === 'woolworths';

/**
 * The earliest time a special at `chain` can have been found and still count at `now`. Undefined for a shop
 * without its own rule (verdict.ts's "Special may have ended" still covers those).
 */
export function specialsCountFrom(chain: string, now: number, zone: string | undefined = shopZone): number | undefined {
  if (chain === 'aldi') return now - ALDI_DAYS * DAY;
  if (!weekly(chain)) return undefined;
  const week = zoneWeekStart(now, zone);
  // Before Wednesday's 4 am check, last week's are still the latest anyone could have.
  return now < week + CHANGEOVER_MS ? zoneWeekStart(week - HOUR, zone) : week;
}

/** Does a special at `chain`, found at `foundAt` (ms or ISO), still count at `now`? */
export function specialStillGood(chain: string, foundAt: number | string, now: number, zone: string | undefined = shopZone): boolean {
  const at = typeof foundAt === 'number' ? foundAt : Date.parse(foundAt);
  if (!Number.isFinite(at)) return false;
  const from = specialsCountFrom(chain, now, zone);
  return from === undefined || at >= from;
}

/** Is this reading a special of any kind (a sale, a member price, a multi-buy, an online-only price)? */
export function isAnySpecial(r: Pick<PriceReading, 'isSpecial' | 'memberOnly' | 'promo' | 'wasPrice' | 'price' | 'onlinePrice'>): boolean {
  return (
    !!r.isSpecial ||
    !!r.memberOnly ||
    !!(r.promo && r.promo.trim()) ||
    (r.wasPrice !== undefined && r.wasPrice > r.price + 0.004) ||
    (r.onlinePrice !== undefined && r.onlinePrice < r.price - 0.004)
  );
}

/**
 * A product's readings (oldest first) with the newest one's special dropped when it doesn't count any more:
 * that reading becomes the full price (the shop's "was" price, or else the newest full price seen before it),
 * marked `hidSpecial`. With no full price known, the reading is left out and the one before it is looked at
 * the same way. Older readings are history and stay as they were. The list given is never changed.
 */
export function withoutStaleSpecials(readings: PriceReading[], chain: string, now: number, zone: string | undefined = shopZone): PriceReading[] {
  if (!readings.length || specialsCountFrom(chain, now, zone) === undefined) return readings;
  const out = [...readings].sort((a, b) => a.date.localeCompare(b.date));
  for (;;) {
    const last = out[out.length - 1];
    if (!last || !isAnySpecial(last) || specialStillGood(chain, last.date, now, zone)) return out;
    const before = out.slice(0, -1).reverse().find((r) => !isAnySpecial(r));
    const full = last.wasPrice !== undefined && last.wasPrice > last.price + 0.004 ? last.wasPrice : before?.price;
    if (full === undefined) {
      out.pop();
      continue;
    }
    out[out.length - 1] = {
      ...(last.id !== undefined ? { id: last.id } : {}),
      productId: last.productId,
      date: last.date,
      price: full,
      isSpecial: false,
      memberOnly: false,
      source: last.source,
      hidSpecial: true,
    };
    return out;
  }
}

/** The shops with a special hidden in these recommendations (an option marked `hidSpecial`), in the order first seen. */
export function hiddenSpecialShops(recs: readonly { options: readonly { hidSpecial?: boolean; product: { chain: string } }[] }[]): string[] {
  const out = new Set<string>();
  for (const r of recs) for (const o of r.options) if (o.hidSpecial) out.add(o.product.chain);
  return [...out];
}

/** "Woolworths specials are hidden until we can check them again." (Home's small notice, 1.3.0) */
export const hiddenWords = (shop: string) => `${shop} specials are hidden until we can check them again.`;
