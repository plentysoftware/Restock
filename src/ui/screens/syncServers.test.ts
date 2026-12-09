// 1.2.0: Settings → Sync server: Plenty Connect (recommended) or a Restock server, and what each row says.
// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { HOST_NAME, keepHost, lastHost } from '../../lib/serverHost';
import type { SyncInfo } from '../../lib/sync';
import { serverRowText } from './SyncServers';

const joined = { server: true, serverApi: 3, serverLabel: 'Home', household: 'The Smiths', lastSyncAt: new Date().toISOString() } as unknown as SyncInfo;

beforeEach(() => localStorage.clear());

describe('which server', () => {
  it('keeps what the server said it was, and forgets it on leaving', () => {
    expect(lastHost()).toBeNull();
    keepHost({ host: 'connect', version: '0.21.1' });
    expect(lastHost()).toMatchObject({ host: 'connect', version: '0.21.1' });
    keepHost(null);
    expect(lastHost()).toBeNull();
  });
  it('ignores anything else kept under its name', () => {
    localStorage.setItem('restock-server-host', JSON.stringify({ host: 'somewhere' }));
    expect(lastHost()).toBeNull();
    localStorage.setItem('restock-server-host', 'not json');
    expect(lastHost()).toBeNull();
  });
  it('names them as people see them', () => {
    expect(HOST_NAME).toEqual({ connect: 'Plenty Connect', restock: 'Restock server' });
  });
});

describe('the rows', () => {
  it('not joined: both off, each saying what it is', () => {
    expect(serverRowText('connect', { server: false } as SyncInfo, null)).toBe('Join Plenty Connect · one server for Restock and every Plenty app');
    expect(serverRowText('restock', { server: false } as SyncInfo, null)).toBe('Off · a server for Restock only');
  });
  it('joined to Plenty Connect: it is on, and the Restock server row says so', () => {
    const seen = { host: 'connect' as const, version: '0.21.1', at: Date.now() };
    expect(serverRowText('connect', joined, seen)).toMatch(/^On · /);
    expect(serverRowText('restock', joined, seen)).toBe('Off · this phone syncs with your Plenty Connect');
  });
  it('joined to a Restock server (or not known yet): the Restock server row is on', () => {
    expect(serverRowText('restock', joined, null)).toMatch(/^On · /);
    expect(serverRowText('connect', joined, { host: 'restock', version: '1.2.0', at: Date.now() })).toBe('Off · this phone syncs with your Restock server');
  });
});
