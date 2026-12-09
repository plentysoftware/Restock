import { beforeEach, describe, expect, it } from 'vitest';
import type { Group, PriceReading, Product } from '../types';
import { hiddenSpecialShops, hiddenWords, setShopZone, specialStillGood, specialsCountFrom, withoutStaleSpecials, zoneOfArea } from './staleSpecials';
import { thisWeeks } from './specials';
import { recommend } from './verdict';

// 1.3.0: last week's specials stop counting once a shop's sale week has changed (staleSpecials.ts).
const BNE = 'Australia/Brisbane'; // no daylight saving: UTC+10
const SYD = 'Australia/Sydney'; // daylight saving in December: UTC+11
const at = (s: string) => Date.parse(s);
beforeEach(() => setShopZone(BNE));
// Wednesday 9 December 2026
const TUE_EVENING = at('2026-12-08T20:00:00+10:00');
const WED_3AM = at('2026-12-09T03:00:00+10:00');
const WED_5AM = at('2026-12-09T05:00:00+10:00');

describe('specialStillGood', () => {
  it('Coles and Woolworths: last week’s special still counts on Wednesday before 4 am', () => {
    expect(specialStillGood('coles', TUE_EVENING, WED_3AM, BNE)).toBe(true);
    expect(specialStillGood('woolworths', TUE_EVENING, WED_3AM, BNE)).toBe(true);
  });

  it('Coles and Woolworths: after the 4 am check it does not (the fetch failed, so nothing newer came)', () => {
    expect(specialStillGood('coles', TUE_EVENING, WED_5AM, BNE)).toBe(false);
    expect(specialStillGood('woolworths', TUE_EVENING, WED_5AM, BNE)).toBe(false);
    // and all the rest of the week
    expect(specialStillGood('woolworths', TUE_EVENING, at('2026-12-15T22:00:00+10:00'), BNE)).toBe(false);
  });

  it('a special found this week counts all week, to the next Wednesday', () => {
    const found = at('2026-12-09T04:10:00+10:00');
    expect(specialStillGood('woolworths', found, at('2026-12-15T23:59:00+10:00'), BNE)).toBe(true);
    expect(specialStillGood('woolworths', found, at('2026-12-16T03:59:00+10:00'), BNE)).toBe(true);
    expect(specialStillGood('woolworths', found, at('2026-12-16T04:00:00+10:00'), BNE)).toBe(false);
  });

  it('a special synced from another phone is judged by when it was found, not when it arrived', () => {
    // found by Sarah's phone last Thursday, reaching this phone today
    expect(specialStillGood('coles', '2026-12-03T09:00:00+10:00', WED_5AM, BNE)).toBe(false);
    expect(specialStillGood('coles', '2026-12-09T09:00:00+10:00', at('2026-12-09T10:00:00+10:00'), BNE)).toBe(true);
  });

  it('Aldi: 7 days from when it was found (its specials start on Wednesdays and Saturdays)', () => {
    const sat = at('2026-12-05T08:00:00+10:00');
    expect(specialStillGood('aldi', sat, at('2026-12-11T20:00:00+10:00'), BNE)).toBe(true);
    expect(specialStillGood('aldi', sat, at('2026-12-12T07:59:00+10:00'), BNE)).toBe(true);
    expect(specialStillGood('aldi', sat, at('2026-12-12T08:01:00+10:00'), BNE)).toBe(false);
    // Wednesday isn't a cut-off for Aldi
    expect(specialStillGood('aldi', TUE_EVENING, WED_5AM, BNE)).toBe(true);
  });

  it('daylight saving: the shop’s state decides, not the phone’s', () => {
    // 17:30 UTC on Tuesday is Wednesday 4:30 am in Sydney (daylight saving) but 3:30 am in Brisbane
    const now = at('2026-12-08T17:30:00Z');
    const found = at('2026-12-08T09:00:00Z'); // Tuesday
    expect(specialStillGood('woolworths', found, now, SYD)).toBe(false);
    expect(specialStillGood('woolworths', found, now, BNE)).toBe(true);
    // and the week starts at Sydney's midnight in Sydney
    expect(specialsCountFrom('coles', at('2026-12-10T00:00:00Z'), SYD)).toBe(at('2026-12-08T13:00:00Z'));
    expect(specialsCountFrom('coles', at('2026-12-10T00:00:00Z'), BNE)).toBe(at('2026-12-08T14:00:00Z'));
  });

  it('other shops have no rule of their own', () => {
    expect(specialStillGood('costco', at('2026-10-01T00:00:00Z'), WED_5AM, BNE)).toBe(true);
    expect(specialsCountFrom('other', WED_5AM, BNE)).toBeUndefined();
  });

  it('an unreadable date never counts', () => {
    expect(specialStillGood('coles', 'not a date', WED_5AM, BNE)).toBe(false);
  });
});

describe('zoneOfArea', () => {
  it('reads the state from your area', () => {
    expect(zoneOfArea('Bohle Plains QLD 4817')).toBe(BNE);
    expect(zoneOfArea('Werribee VIC 3030')).toBe('Australia/Melbourne');
    expect(zoneOfArea('Kingston ACT 2604')).toBe(SYD);
    expect(zoneOfArea('Somewhere')).toBeUndefined();
    expect(zoneOfArea(undefined)).toBeUndefined();
  });
});

const reading = (date: string, price: number, extra: Partial<PriceReading> = {}): PriceReading => ({
  productId: 'p',
  date: new Date(at(date)).toISOString(),
  price,
  isSpecial: false,
  memberOnly: false,
  source: 'auto',
  ...extra,
});

describe('withoutStaleSpecials', () => {
  const full = reading('2026-11-25T04:00:00+10:00', 2.5);
  const old = reading('2026-12-02T04:00:00+10:00', 1.5, { isSpecial: true, wasPrice: 2.5, promo: 'Save $1' });

  it('last week’s special becomes the shop’s full price; the history stays', () => {
    const out = withoutStaleSpecials([full, old], 'woolworths', WED_5AM, BNE);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual(full);
    expect(out[1]).toMatchObject({ price: 2.5, isSpecial: false, memberOnly: false, hidSpecial: true, date: old.date });
    expect(out[1].promo).toBeUndefined();
    expect(out[1].wasPrice).toBeUndefined();
  });

  it('this week’s special is left alone', () => {
    const fresh = reading('2026-12-09T04:05:00+10:00', 1.5, { isSpecial: true, wasPrice: 2.5 });
    expect(withoutStaleSpecials([full, fresh], 'woolworths', WED_5AM, BNE)).toEqual([full, fresh]);
  });

  it('without a "was" price, the newest full price before it is used', () => {
    const noWas = reading('2026-12-02T04:00:00+10:00', 1.5, { isSpecial: true });
    expect(withoutStaleSpecials([full, noWas], 'coles', WED_5AM, BNE).at(-1)).toMatchObject({ price: 2.5, hidSpecial: true });
  });

  it('with no full price known at all, the special is left out', () => {
    const only = reading('2026-12-02T04:00:00+10:00', 1.5, { isSpecial: true });
    expect(withoutStaleSpecials([only], 'coles', WED_5AM, BNE)).toEqual([]);
  });

  it('a multi-buy, member price or online-only price from last week is dropped too', () => {
    for (const extra of [{ promo: '2 for $3' }, { memberOnly: true, wasPrice: 2.5 }, { onlinePrice: 1.2, price: 2.5 }]) {
      const r = reading('2026-12-02T04:00:00+10:00', 1.5, extra);
      const last = withoutStaleSpecials([full, r], 'coles', WED_5AM, BNE).at(-1)!;
      expect(last.hidSpecial).toBe(true);
      expect(last.promo).toBeUndefined();
      expect(last.onlinePrice).toBeUndefined();
    }
  });

  it('a plain full price is never dropped, however old', () => {
    const oldFull = reading('2026-10-01T04:00:00+10:00', 2.5);
    expect(withoutStaleSpecials([oldFull], 'woolworths', WED_5AM, BNE)).toEqual([oldFull]);
  });

  it('never changes the list it was given', () => {
    const list = [full, old];
    withoutStaleSpecials(list, 'woolworths', WED_5AM, BNE);
    expect(list[1].isSpecial).toBe(true);
  });
});

describe('comparisons go by the full price', () => {
  it('bread: $2.00 at Coles beats last week’s $1.50 special at Woolworths (full price $2.50)', () => {
    const coles: Product = { id: 'c', chain: 'coles', name: 'Bread 650g', size: '650g', createdAt: '' };
    const woolies: Product = { id: 'w', chain: 'woolworths', name: 'Bread 650g', size: '650g', createdAt: '' };
    const g: Group = { id: 'g', name: 'Bread', usualProductId: 'c', sameProductIds: ['w'], altProductIds: [], alertLevel: 'any', createdAt: '' };
    const readings = new Map<string, PriceReading[]>([
      ['c', [reading('2026-12-09T04:02:00+10:00', 2, { productId: 'c' })]],
      ['w', [reading('2026-12-02T04:02:00+10:00', 1.5, { productId: 'w', isSpecial: true, wasPrice: 2.5 })]],
    ]);
    const products = new Map([coles, woolies].map((p) => [p.id, p]));
    // Before the changeover, last week's special still wins
    const before = recommend(g, products, readings, new Set(), at('2026-12-09T03:00:00+10:00'));
    expect(before.best?.product.chain).toBe('woolworths');
    // After Wednesday's 4 am check couldn't reach Woolworths, Coles is cheaper
    const after = recommend(g, products, readings, new Set(), WED_5AM);
    expect(after.best?.product.chain).toBe('coles');
    const w = after.options.find((o) => o.product.id === 'w')!;
    expect(w.price).toBe(2.5);
    expect(w.hidSpecial).toBe(true);
    expect(w.verdict.headline).toBe('Full price');
    expect(hiddenSpecialShops([after])).toEqual(['woolworths']);
  });
});

describe('the half-price lists', () => {
  it('a shop’s list from last week is emptied; this week’s stays', () => {
    const items = [{ chain: 'woolworths', name: 'Tim Tams', price: 2.75, isSpecial: true, memberOnly: false }] as never[];
    const lists = thisWeeks(
      [
        { chain: 'woolworths', items, at: '2026-12-02T10:00:00+10:00' },
        { chain: 'coles', items, at: '2026-12-09T06:00:00+10:00' },
      ],
      WED_5AM,
    );
    expect(lists[0]).toMatchObject({ items: [], stale: true });
    expect(lists[1].items).toHaveLength(1);
  });
});

describe('the notice', () => {
  it('says it in one line', () => {
    expect(hiddenWords('Woolworths')).toBe('Woolworths specials are hidden until we can check them again.');
  });
});
