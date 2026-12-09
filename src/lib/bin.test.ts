import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addCard, addGroup, addListEntry, allCards, allGroups, allListEntries, deleteCard, deleteGroup, deleteListEntries, ensureDefaults, initDb, snapshot, updateGroup } from './db';
import { createSqlJsDriver } from './sql/sqljs';
import { act, clearUndo, lastStep, undo } from './undo';
import { BIN_DAYS, binEntries, daysLeft, emptyBin, putBack } from './bin';
import type { Group, ListEntry, LoyaltyCard } from '../types';

// 1.4.0: the recycle bin (bin.ts): what someone deletes waits 30 days, Put back makes it again with the same ids,
// Empty bin and the 30 days let it go, and the first delete says where it went.

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});
beforeEach(async () => {
  const driver = await createSqlJsDriver({ load: async () => SQL });
  await initDb(driver);
  await ensureDefaults();
  clearUndo();
});

const group = (id: string, name: string): Group => ({ id, name, sameProductIds: [], altProductIds: [], alertLevel: 'good', section: 'pantry', createdAt: '2026-11-10T00:00:00.000Z' });
const line = (id: string, text: string, more: Partial<ListEntry> = {}): ListEntry => ({ id, text, checked: false, qty: 1, createdAt: '2026-11-10T00:00:00.000Z', ...more });

describe('the recycle bin', () => {
  it('a deleted pantry item waits there, named, and Put back brings it back with its list line linked again', async () => {
    await addGroup(group('g1', 'Coca-Cola'));
    await addListEntry(line('l1', 'Coca-Cola', { groupId: 'g1' }));
    await act('Coca-Cola deleted', () => deleteGroup('g1'));
    expect(lastStep()?.label).toBe("Coca-Cola deleted. It's in the recycle bin for 30 days");
    const [e] = await binEntries();
    expect(e).toMatchObject({ name: 'Coca-Cola', kind: 'item' });
    expect(daysLeft(e)).toBe(BIN_DAYS);
    expect((await allListEntries())[0].groupId).toBeUndefined();
    await putBack(e.id);
    expect((await allGroups()).map((g) => g.id)).toEqual(['g1']);
    expect((await allListEntries())[0].groupId).toBe('g1');
    expect(await binEntries()).toEqual([]);
  });

  it('only the first delete says where it went', async () => {
    await addGroup(group('g1', 'Milk'));
    await addGroup(group('g2', 'Bread'));
    await act('Milk deleted', () => deleteGroup('g1'));
    await act('Bread deleted', () => deleteGroup('g2'));
    expect(lastStep()?.label).toBe('Bread deleted');
  });

  it('list lines, several at once, are one entry', async () => {
    await addListEntry(line('a', 'Milk'));
    await addListEntry(line('b', 'Bread'));
    await addListEntry(line('c', 'Eggs'));
    await act('Removed 3', () => deleteListEntries(['a', 'b', 'c']));
    const list = await binEntries();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: 'list', name: 'Milk and 2 more' });
    await putBack(list[0].id);
    expect((await allListEntries()).map((e) => e.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('a card comes back the same', async () => {
    const c: LoyaltyCard = { id: 'k1', label: 'Woolworths Rewards', program: 'everyday', number: '9355 1234', createdAt: '2026-11-10T00:00:00.000Z' };
    await addCard(c);
    const was = await allCards();
    await act('Card deleted', () => deleteCard('k1'));
    const [e] = await binEntries();
    expect(e).toMatchObject({ kind: 'card', name: 'Woolworths Rewards' });
    await putBack(e.id);
    expect(await allCards()).toEqual(was);
  });

  it('Undo takes it out of the bin as well (it is back)', async () => {
    await addGroup(group('g1', 'Milk'));
    await act('Milk deleted', () => deleteGroup('g1'));
    expect(await binEntries()).toHaveLength(1);
    await undo();
    expect(await binEntries()).toEqual([]);
  });

  it('changes that are not deletes never go in it', async () => {
    await addGroup(group('g1', 'Milk'));
    await act('Renamed', () => updateGroup('g1', { name: 'Full cream milk' }));
    expect(await binEntries()).toEqual([]);
  });

  it('after 30 days it is gone; Empty bin lets everything go now', async () => {
    await addGroup(group('g1', 'Milk'));
    await addGroup(group('g2', 'Bread'));
    await act('Milk deleted', () => deleteGroup('g1'));
    await act('Bread deleted', () => deleteGroup('g2'));
    expect(await binEntries(Date.now() + (BIN_DAYS + 1) * 86_400_000)).toEqual([]);
    await addGroup(group('g3', 'Eggs'));
    await act('Eggs deleted', () => deleteGroup('g3'));
    expect(await emptyBin()).toBe(1);
    expect(await binEntries()).toEqual([]);
  });

  it('is never in a backup', async () => {
    await addGroup(group('g1', 'Milk'));
    await act('Milk deleted', () => deleteGroup('g1'));
    const s = await snapshot();
    expect(s.kv.map((k) => k.key)).not.toContain('recycleBin');
    expect(s.kv.map((k) => k.key)).not.toContain('recycleBinTold');
  });

  it('Put back is an action of its own: Undo takes it away again', async () => {
    await addGroup(group('g1', 'Milk'));
    await act('Milk deleted', () => deleteGroup('g1'));
    const [e] = await binEntries();
    await putBack(e.id);
    expect(lastStep()?.label).toBe('Put back Milk');
    await undo();
    expect(await allGroups()).toEqual([]);
  });
});
