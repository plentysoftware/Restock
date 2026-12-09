import { getKV, putKV, queryRows } from './db';
import { actOps, bringBackOps, setBinHook } from './undo';
import { deletePhoto } from './receiptFiles';
import type { SqlValue } from './sql/driver';

// 1.4.0: the recycle bin (the Plenty Software Standard §5 and §9). Anything someone deletes in Restock (a pantry item,
// list lines, a card, a gift card, receipts, a category) waits here for 30 days, then it's gone. It works through the
// same record Undo keeps (undo.ts): the rows as they were, and what the delete changed. Put back makes them again with
// the same ids (so the household's other phones get them back too), and puts back what was changed where nobody has
// changed it since. The bin is this phone's own: it isn't synced or in backups.

type Row = Record<string, SqlValue>;
type Rows = Record<string, Record<string, Row | null>>;

export type BinKind = 'item' | 'list' | 'card' | 'giftcard' | 'receipt' | 'category';

export interface BinEntry {
  id: string;
  /** What it was ("Coca-Cola", "Milk and 2 more"). */
  name: string;
  kind: BinKind;
  /** What happened, as Undo said it. */
  label: string;
  deletedAt: number;
  before: Rows;
  after: Rows;
  /** Files left on the phone for it (a receipt's photos): deleted when it leaves the bin for good. */
  files?: string[];
}

export const BIN_DAYS = 30;
const DAY = 86_400_000;
const KEY = 'recycleBin';
const TOLD = 'recycleBinTold';
/** The newest this many are kept (a big tidy-up can't fill the phone). */
const MAX = 300;

/** Which table makes something worth keeping, in order (an item's lines go with the item). */
const KINDS: [table: string, kind: BinKind][] = [
  ['items', 'item'],
  ['cards', 'card'],
  ['gift_cards', 'giftcard'],
  ['receipts', 'receipt'],
  ['categories', 'category'],
  ['list_entries', 'list'],
];

/** Where each kind lives, as the bin's rows say it. */
export const BIN_WHERE: Record<BinKind, string> = {
  item: 'Pantry',
  list: 'Shopping list',
  card: 'Cards',
  giftcard: 'Gift cards',
  receipt: 'Receipts',
  category: 'Categories',
};

const nameOf = (kind: BinKind, r: Row): string => {
  const s = (v: SqlValue | undefined) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  if (kind === 'giftcard' || kind === 'card') {
    try {
      const d = typeof r.data === 'string' ? (JSON.parse(r.data) as { name?: string; brand?: string }) : undefined;
      return s(r.label) ?? s(r.name) ?? s(d?.name) ?? s(d?.brand) ?? s(r.program) ?? 'A card';
    } catch {
      return s(r.label) ?? s(r.name) ?? s(r.program) ?? 'A card';
    }
  }
  if (kind === 'receipt') return s(r.shop) ?? 'A receipt';
  return s(r.name) ?? s(r.text) ?? 'Something';
};

const toObj = (m: Map<string, Map<string, Row | null>>): Rows => Object.fromEntries([...m].map(([t, rows]) => [t, Object.fromEntries(rows)]));
const toMap = (o: Rows): Map<string, Map<string, Row | null>> => new Map(Object.entries(o ?? {}).map(([t, rows]) => [t, new Map(Object.entries(rows ?? {}))]));

/** What a delete action leaves in the bin, or nothing (it deleted nothing worth keeping). */
export function entryFor(rec: { before: Map<string, Map<string, Row | null>>; after: Map<string, Map<string, Row | null>> }, label: string, files: string[] = [], now = Date.now()): BinEntry | undefined {
  for (const [table, kind] of KINDS) {
    const gone = [...(rec.before.get(table) ?? [])].filter(([pk, was]) => was && !rec.after.get(table)?.get(pk));
    if (!gone.length) continue;
    const first = nameOf(kind, gone[0][1]!);
    const name = gone.length === 1 ? first : `${first} and ${gone.length - 1} more`;
    // only the rows the action changed or deleted (not the ones it made)
    const before = new Map([...rec.before].map(([t, rows]) => [t, new Map([...rows].filter(([, was]) => was))]));
    return { id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`, name, kind, label, deletedAt: now, before: toObj(before), after: toObj(rec.after), ...(files.length ? { files } : {}) };
  }
  return undefined;
}

async function read(): Promise<BinEntry[]> {
  const v = await getKV<BinEntry[]>(KEY).catch(() => undefined);
  return Array.isArray(v) ? v.filter((e) => e && typeof e.id === 'string' && typeof e.deletedAt === 'number') : [];
}

async function forget(list: BinEntry[]): Promise<void> {
  for (const e of list) for (const f of e.files ?? []) await deletePhoto(f).catch(() => undefined);
}

const KEY_COL: Record<string, string> = { items: 'id', cards: 'id', gift_cards: 'id', receipts: 'id', categories: 'id', list_entries: 'id' };

/** Whether everything [e] holds is back already (Undo, or another phone brought it back): then it leaves the bin. */
async function isBack(e: BinEntry): Promise<boolean> {
  const table = KINDS.find(([, k]) => k === e.kind)?.[0];
  if (!table) return false;
  const pks = Object.entries(e.before[table] ?? {}).filter(([pk, was]) => was && !e.after[table]?.[pk]).map(([pk]) => pk);
  if (!pks.length) return false;
  const here = await queryRows<Row>(`SELECT ${KEY_COL[table]} AS k FROM ${table} WHERE ${KEY_COL[table]} IN (${pks.map(() => '?').join(',')})`, pks).catch(() => []);
  return here.length === pks.length;
}

/** What's in the bin, newest first. Anything older than 30 days goes for good first (its files too). */
export async function binEntries(now = Date.now()): Promise<BinEntry[]> {
  const all = await read();
  const old = all.filter((e) => now - e.deletedAt >= BIN_DAYS * DAY);
  const back: BinEntry[] = [];
  for (const e of all) if (!old.includes(e) && (await isBack(e))) back.push(e);
  const keep = all.filter((e) => !old.includes(e) && !back.includes(e));
  if (keep.length !== all.length) {
    // what's back keeps its files (they're its photos again); what's too old loses them
    await forget(old);
    await putKV(KEY, keep);
  }
  return keep.sort((a, b) => b.deletedAt - a.deletedAt);
}

/** Days left before [e] is gone for good (at least 1 while it's here). */
export const daysLeft = (e: BinEntry, now = Date.now()) => Math.max(1, Math.ceil((e.deletedAt + BIN_DAYS * DAY - now) / DAY));

export async function addToBin(e: BinEntry): Promise<boolean> {
  const all = await read();
  const next = [e, ...all].sort((a, b) => b.deletedAt - a.deletedAt);
  await forget(next.slice(MAX));
  await putKV(KEY, next.slice(0, MAX));
  // the first delete says, once, where things go
  if (await getKV<boolean>(TOLD).catch(() => undefined)) return false;
  await putKV(TOLD, true);
  return true;
}

/** Put back: the same things with the same ids, and what the delete changed, where nobody has changed it since. */
export async function putBack(id: string): Promise<{ back: number } | undefined> {
  const all = await read();
  const e = all.find((x) => x.id === id);
  if (!e) return undefined;
  const { ops, back } = await bringBackOps({ before: toMap(e.before), after: toMap(e.after) });
  await actOps(`Put back ${e.name}`, ops);
  await putKV(KEY, (await read()).filter((x) => x.id !== id));
  return { back };
}

/** Empty bin: everything in it goes for good, now. */
export async function emptyBin(): Promise<number> {
  const all = await read();
  await forget(all);
  await putKV(KEY, []);
  return all.length;
}

// Every action that deletes something worth keeping lands here (undo.ts calls this after it).
setBinHook(async (rec, label, files) => {
  const e = entryFor(rec, label, files);
  if (!e) return undefined;
  const first = await addToBin(e);
  return first ? `. It's in the recycle bin for ${BIN_DAYS} days` : undefined;
});
