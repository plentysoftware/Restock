// @vitest-environment jsdom
// 0.20.2: Settings search, as someone using it: the word they'd type finds the setting, and the
// settings that live on other screens come up too.
import { fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, test } from 'vitest';
import { freshData, screen, show, waitFor } from '../../test/screen';
import { SettingsScreen } from './Settings';

beforeEach(() => freshData({ empty: true }));

const visible = () =>
  [...document.querySelectorAll<HTMLElement>('.title')]
    .filter((el) => !el.closest('[data-hide]'))
    .map((el) => el.textContent ?? '');
const search = async (typed: string) => {
  fireEvent.change(await screen.findByLabelText('Search settings'), { target: { value: typed } });
  await waitFor(() => expect(document.querySelector('[data-hide]') || document.body.textContent?.includes('No settings match')).toBeTruthy());
  return visible();
};

describe('Settings search', () => {
  test('"online" finds the online-only specials switch, and says where it is', async () => {
    const seen = await show(<SettingsScreen />, 'more');
    expect(await search('online')).toContain('Online-only specials');
    expect(document.body.textContent).toMatch(/tap Woolworths or Coles, then Show online-only specials/);
    fireEvent.click(screen.getByRole('button', { name: /Online-only specials/ }));
    expect(seen.pushed.at(-1)).toMatchObject({ name: 'stores', section: 'pantry' });
  });
  test('another word for it works: internet, upgrade, theme, wipe, docket', async () => {
    await show(<SettingsScreen />, 'more');
    expect(await search('internet')).toContain('Online-only specials');
    expect(await search('upgrade')).toContain("Tell me when there's an update");
    expect((await search('theme')).join(' ')).toMatch(/colour|Colour|Theme|theme/);
    expect(await search('wipe')).toContain('Erase everything and start fresh');
    expect(document.body.textContent).not.toMatch(/No settings match/);
  });
  test('"beta" finds the switch while it is off, and "bunnings" says custom tabs are behind it', async () => {
    await show(<SettingsScreen />, 'more');
    expect(await search('beta')).toContain('Extra shops and tabs');
    expect(await search('bunnings')).toEqual(expect.arrayContaining(['Extra shops and tabs', 'Custom tabs and other shops']));
  });
  test('the list’s auto-clear, card expiry and the cards file come up', async () => {
    const seen = await show(<SettingsScreen />, 'more');
    expect(await search('ticked')).toContain('Clear ticked items after 24 hours');
    fireEvent.click(screen.getByRole('button', { name: /Clear ticked items after 24 hours/ }));
    expect(seen.tabs.at(-1)).toBe('list');
    expect(await search('expired')).toContain('Card expiry dates and reminders');
    expect(await search('move cards')).toEqual(expect.arrayContaining(['Move your cards to another phone']));
  });
  test('nonsense still says so, with words to try', async () => {
    await show(<SettingsScreen />, 'more');
    await search('qqqzzz');
    expect(document.body.textContent).toMatch(/No settings match "qqqzzz"/);
  });
});

// 0.20.3: every Settings page opens with the same card (PageHero); About's is the logo and the version.
describe('every Settings page opens the same way', () => {
  // 0.21.0: the card's heading is the page's own name, the one the main list and the title bar use
  const LEADS: Record<string, string> = {
    list: 'Shopping list',
    receipts: 'Receipts',
    prices: 'Prices and deals',
    alerts: 'Notifications',
    sync: 'Other ways to sync',
    yourdata: 'Your data',
    backups: 'Backups',
    a11y: 'Accessibility',
    look: 'Make it yours',
    animations: 'Animations',
    privacy: 'Privacy and security',
    bin: 'Recycle bin',
    region: 'Language and region',
    format: 'Format',
    help: 'Help',
    advanced: 'Advanced',
  };

  test.each(Object.entries(LEADS))('%s', async (page, lead) => {
    await show(<SettingsScreen page={page as never} />, 'more');
    const hero = document.querySelector('.page-hero');
    expect(hero?.querySelector('.page-hero-lead')?.textContent).toBe(lead);
    expect(hero?.querySelector('.small')?.textContent?.length).toBeGreaterThan(20); // and what it covers, under it
    expect(hero?.querySelector('.page-hero-tile')).not.toBeNull();
    expect(document.querySelectorAll('.page-hero')).toHaveLength(1);
  });
  test('About: the logo, Restock and the version', async () => {
    await show(<SettingsScreen page="about" />, 'more');
    expect(document.querySelectorAll('.page-hero')).toHaveLength(1);
    expect(document.querySelector('.page-hero')?.textContent).toMatch(/Restock.*Version \d+\.\d+\.\d+/);
  });
  test('the main list and a search have none (they list every page)', async () => {
    await show(<SettingsScreen />, 'more');
    expect(document.querySelector('.page-hero')).toBeNull();
    await search('restock');
    for (const h of document.querySelectorAll<HTMLElement>('.page-hero')) expect(h.dataset.hide).toBe('1');
  });

  test('1.2.0: Your data is export and import (as in the Plenty apps); Backups is a page of its own', async () => {
    await show(<SettingsScreen page="yourdata" />, 'more');
    expect(document.querySelector('.page-hero')?.textContent).toContain('Your data');
    const rows = [...document.querySelectorAll<HTMLElement>('button.row')].map((r) => r.querySelector('.title')?.textContent);
    expect(rows).toEqual(expect.arrayContaining(['Export data', 'Import data', 'Export as spreadsheets (CSV)']));
    expect(rows).not.toContain('Household sync');
  });
  test('1.2.0: every page has a search bar, and it looks through that page', async () => {
    await show(<SettingsScreen page="yourdata" />, 'more');
    expect(screen.getByLabelText('Search Your data')).toBeTruthy();
  });
  test('1.1.0: Shop data is the page that was called Your data', async () => {
    await show(<SettingsScreen page="data" />, 'more');
    expect(document.querySelector('.page-hero')?.textContent).toContain('Shop data');
  });
  test('1.1.0: a search finds a page by its name or what it covers', async () => {
    await show(<SettingsScreen />, 'more');
    await search('spending');
    const shown = [...document.querySelectorAll<HTMLElement>('button.row')].filter((r) => !r.closest('[data-hide]')).map((r) => r.querySelector('.title')?.textContent);
    expect(shown).toContain('Shop data');
    await search('your data');
    const shown2 = [...document.querySelectorAll<HTMLElement>('button.row')].filter((r) => !r.closest('[data-hide]')).map((r) => r.querySelector('.title')?.textContent);
    expect(shown2).toContain('Your data');
  });

  test('0.21.0: the main list is names and icons: one name per page, and no descriptions (Cards says how many)', async () => {
    await show(<SettingsScreen />, 'more');
    const rows = [...document.querySelectorAll<HTMLElement>('button.row')].filter((r) => r.querySelector('.row-tile'));
    const names = rows.map((r) => r.querySelector('.title')?.textContent);
    for (const n of ['Plenty Connect', 'Other ways to sync', 'Your data', 'Backups', 'Recycle bin', 'Accessibility', 'Language and region', 'Format', 'Shopping list', 'Receipts', 'Prices and deals', 'Notifications', 'Cards', 'Shop data', 'Privacy and security', 'Permissions', 'Make it yours', 'Help', 'Send feedback', 'About', 'Advanced'])
      expect(names, n).toContain(n);
    for (const old of ['Shopping list and receipts', 'Sync', 'Sync server', 'Look and colours', 'Household sync', 'Privacy and sharing']) expect(names).not.toContain(old);
    // 1.4.0: the Plenty Software Standard §8: Plenty Connect with Other ways to sync under it, Your data, Backups and the
    // Recycle bin, Restock's own pages, Notifications with Permissions straight under it, the look (with Language and
    // region and Format), Privacy and security, Advanced, then help.
    const order = ['Plenty Connect', 'Other ways to sync', 'Your data', 'Backups', 'Recycle bin', 'Shopping list', 'Notifications', 'Permissions', 'Make it yours', 'Accessibility', 'Language and region', 'Format', 'Privacy and security', 'Advanced', 'Help', 'Send feedback', 'About'];
    const at = order.map((n) => names.indexOf(n));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(names.indexOf('Permissions')).toBe(names.indexOf('Notifications') + 1);
    const described = rows.filter((r) => r.querySelector('.small')).map((r) => r.querySelector('.title')?.textContent);
    expect(described.filter((n) => n !== 'Cards' && n !== 'Setup checklist')).toEqual([]);
  });
});

