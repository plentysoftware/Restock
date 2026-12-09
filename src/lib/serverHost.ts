// 1.2.0: which kind of server the household syncs with. Plenty Connect (0.21.0 and newer) runs Restock's own server
// inside it, so a phone syncs with it exactly as with a Restock server; it's told apart by its /api/v1/about page,
// asked during the server's health check (ServerFolder.health on Android, ios/house.ts on iPhone and iPad).
// What it last said is kept here, so the Sync server page can show it straight away while it asks again.

import { RestockNative, type ServerHost } from './sql/native';

export type { ServerHost };

export interface HostSeen {
  host: ServerHost;
  version: string | null;
  at: number;
}

const KEY = 'restock-server-host';

/** What the server last said it was, or null (never asked, or no server). */
export function lastHost(): HostSeen | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as HostSeen | null;
    return v && (v.host === 'connect' || v.host === 'restock') ? v : null;
  } catch {
    return null;
  }
}

/** Keeps (or, with null, forgets) what the server said it was. */
export function keepHost(h: { host: ServerHost; version?: string | null } | null): void {
  try {
    if (!h) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify({ host: h.host, version: h.version ?? null, at: Date.now() } satisfies HostSeen));
  } catch {
    // storage can be full or blocked: it's asked again next time
  }
}

/** Asks the joined server what it is now. Out of reach (or in a browser): what it said last time. */
export async function askHost(): Promise<HostSeen | null> {
  try {
    const r = await RestockNative.serverHost();
    if (r.host) {
      keepHost({ host: r.host, version: r.version });
      return lastHost();
    }
  } catch {
    // not on a phone (the browser preview), or an older native side
  }
  return lastHost();
}

/** The name people see for each kind of server. */
export const HOST_NAME: Record<ServerHost, string> = { connect: 'Plenty Connect', restock: 'Restock server' };

/** Restock inside Plenty Connect came in Plenty Connect 0.21.0. */
export const CONNECT_FROM = '0.21.0';
