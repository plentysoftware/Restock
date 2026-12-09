// 1.3.0: joining a Plenty Connect server the way every Plenty app does (plenty-connect/docs/protocol.md), for the
// iPhone and iPad (Android does the same in Java: ConnectJoin.java, which also joins through another Plenty app on
// the phone). A QR code from Plenty Connect's page or app, or its address and a code typed in.
//
//  1. The server's key (GET /api/v1/box): the server the code names, with the fingerprint the QR code carries
//     (a typed code has none, so only over https, where the certificate vouches for the server).
//  2. Everything after goes through "the box": a new P-256 key per request, ECDH with the server's key, HKDF-SHA256,
//     AES-256-GCM both ways, so nothing is sent in the open even over plain http at home.
//  3. POST /api/v1/join as Restock with this device's name. For Restock, Plenty Connect adds `restock.code`: a one-time
//     Add a phone code for the Restock inside it, for the same person. Restock then joins that as it joins a Restock
//     server. With Restock switched off on the server, it says so in plain words and nothing is joined.

export const CONNECT_APP = 'org.plentysoftware.restock';

export interface JoinLink {
  /** srv_…, from the QR code; undefined for a typed code (learnt from the server, over https). */
  serverId?: string;
  code: string;
  home?: string;
  away?: string;
  /** base64url(sha256(the server's key)), from the QR code. */
  fingerprint?: string;
}

export class ConnectRefused extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

const SERVER_ID = /^srv_[A-Za-z0-9_-]{16}$/;
const CODE = /^[A-Za-z0-9_-]{16,64}$/;
const FINGERPRINT = /^[A-Za-z0-9_-]{43}$/;

/** Is this a Plenty Connect join link (plentyconnect://join?…)? */
export const looksLikeJoinLink = (text: string | undefined): boolean => /^\s*plentyconnect:\/\/join\b/i.test(text ?? '');

function okAddress(a: string | undefined, away: boolean): boolean {
  if (!a) return false;
  try {
    const u = new URL(a);
    if (!u.hostname || u.username || u.password) return false;
    return away ? u.protocol === 'https:' : u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}
const noSlash = (a: string) => a.replace(/\/+$/, '');

/** Reads `plentyconnect://join?s=…&c=…&k=…&h=…&a=…`; undefined when it isn't one. Same as ConnectJoin.parse. */
export function parseJoinLink(text: string): JoinLink | undefined {
  const t = text.trim();
  const m = /^plentyconnect:\/\/join\?(.*)$/i.exec(t);
  if (!m) return undefined;
  const q = new Map<string, string>();
  for (const part of m[1].split('&')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try {
      q.set(part.slice(0, i), decodeURIComponent(part.slice(i + 1).replace(/\+/g, ' ')));
    } catch {
      return undefined;
    }
  }
  const s = q.get('s');
  const c = q.get('c');
  if (!s || !c || !SERVER_ID.test(s) || !CODE.test(c)) return undefined;
  const home = okAddress(q.get('h'), false) ? noSlash(q.get('h')!) : undefined;
  const away = okAddress(q.get('a'), true) ? noSlash(q.get('a')!) : undefined;
  if (!home && !away) return undefined;
  const k = q.get('k');
  return { serverId: s, code: c, ...(home ? { home } : {}), ...(away ? { away } : {}), ...(k && FINGERPRINT.test(k) ? { fingerprint: k } : {}) };
}

/** A code typed in with the server's address (https only: there's no QR code to vouch for its key). */
export function typedLink(address: string, code: string): JoinLink {
  let a = address.trim();
  if (!/^https?:\/\//i.test(a)) a = `https://${a}`;
  if (!/^https:\/\//i.test(a)) throw new ConnectRefused('address', "Type the server's https:// address, or scan its QR code instead (a QR code works at home over http too).");
  if (!okAddress(a, true)) throw new ConnectRefused('address', "That isn't a web address. Type the one on your Plenty Connect page.");
  const c = code.trim().replace(/[\s-]/g, '');
  if (!CODE.test(c)) throw new ConnectRefused('code', "That code isn't right. Check it on your Plenty Connect page and type it again.");
  return { code: c, away: noSlash(a) };
}

// ------------------------------------------------------------------ the box

const enc = new TextEncoder();
const dec = new TextDecoder();
export const b64u = (b: Uint8Array): string => {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const unb64u = (s: string): Uint8Array => {
  const t = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) out[i] = t.charCodeAt(i);
  return out;
};
const subtle = () => globalThis.crypto.subtle;
// a copy of its own (a Node Buffer's slice() is a view into a shared pool)
const buf = (u: Uint8Array): ArrayBuffer => Uint8Array.from(u).buffer as ArrayBuffer;

export async function fingerprint(serverKey: string): Promise<string> {
  return b64u(new Uint8Array(await subtle().digest('SHA-256', buf(unb64u(serverKey)))));
}

async function hkdf(secret: Uint8Array, salt: Uint8Array, info: string): Promise<CryptoKey> {
  const k = await subtle().importKey('raw', buf(secret), 'HKDF', false, ['deriveBits']);
  const bits = await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: buf(salt), info: buf(enc.encode(info)) }, k, 256);
  return subtle().importKey('raw', bits, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export interface Box {
  header: string;
  seal(plain: Uint8Array): Promise<Uint8Array>;
  open(blob: Uint8Array): Promise<Uint8Array>;
}

/** A box for one request to the server whose key (SPKI, base64url) is `serverKey` (ConnectBox). */
export async function boxFor(serverKey: string): Promise<Box> {
  const spki = unb64u(serverKey);
  const server = await subtle().importKey('spki', buf(spki), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const pair = (await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const secret = new Uint8Array(await subtle().deriveBits({ name: 'ECDH', public: server }, pair.privateKey, 256));
  const mine = new Uint8Array(await subtle().exportKey('spki', pair.publicKey));
  const salt = new Uint8Array(mine.length + spki.length);
  salt.set(mine);
  salt.set(spki, mine.length);
  const req = await hkdf(secret, salt, 'plenty-connect-box-v1 request');
  const res = await hkdf(secret, salt, 'plenty-connect-box-v1 answer');
  return {
    header: `v1 ${b64u(mine)}`,
    async seal(plain) {
      if (!plain.length) return plain;
      const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
      const out = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, tagLength: 128 }, req, buf(plain)));
      // WebCrypto puts the tag at the end; on the wire it's after the iv
      const wire = new Uint8Array(out.length + 12);
      wire.set(iv);
      wire.set(out.subarray(out.length - 16), 12);
      wire.set(out.subarray(0, out.length - 16), 28);
      return wire;
    },
    async open(blob) {
      if (blob.length < 28) throw new ConnectRefused('box', "The server's answer couldn't be opened, so it was ignored.");
      const joined = new Uint8Array(blob.length - 12);
      joined.set(blob.subarray(28));
      joined.set(blob.subarray(12, 28), blob.length - 28);
      try {
        return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: buf(blob.subarray(0, 12)), tagLength: 128 }, res, buf(joined)));
      } catch {
        throw new ConnectRefused('box', "The server's answer couldn't be opened, so it was ignored. Join again if this keeps happening.");
      }
    },
  };
}

// ------------------------------------------------------------------ requests

export type Send = (o: { method: 'GET' | 'POST'; url: string; headers: Record<string, string>; body?: Uint8Array }) => Promise<{ status: number; headers: Record<string, string>; bytes: Uint8Array }>;

const order = (l: JoinLink) => [...new Set([l.home, l.away].filter((x): x is string => !!x))];
const header = (h: Record<string, string>, k: string) => h[k] ?? h[k.toLowerCase()] ?? Object.entries(h).find(([x]) => x.toLowerCase() === k.toLowerCase())?.[1];

async function sendFirst(send: Send, bases: string[], o: Omit<Parameters<Send>[0], 'url'> & { path: string }): Promise<{ at: string; r: Awaited<ReturnType<Send>> }> {
  let last: unknown;
  for (const at of bases) {
    try {
      return { at, r: await send({ method: o.method, url: at + o.path, headers: o.headers, ...(o.body ? { body: o.body } : {}) }) };
    } catch (e) {
      last = e;
    }
  }
  throw new ConnectRefused(
    'unreachable',
    bases.length > 1
      ? "Can't reach your Plenty Connect server at home or away. Check you have signal, and that the server is running."
      : `Can't reach your Plenty Connect server. Check you're on your home Wi-Fi, and that the server is running.${last instanceof Error && last.message ? ` (${last.message})` : ''}`,
  );
}

/** The server's key, checked (the right server; the QR code's fingerprint, or https). */
export async function serverKey(l: JoinLink, send: Send): Promise<{ key: string; serverId: string }> {
  const { at, r } = await sendFirst(send, order(l), { method: 'GET', path: '/api/v1/box', headers: { Accept: 'application/json' } });
  if (r.status === 404) throw new ConnectRefused('old', "That server isn't a Plenty Connect server, or it's too old. Update Plenty Connect, then show a new QR code.");
  if (r.status !== 200) throw new ConnectRefused('server', `Plenty Connect answered ${r.status}. Try again in a minute.`);
  let o: { key?: unknown; serverId?: unknown };
  try {
    o = JSON.parse(dec.decode(r.bytes)) as typeof o;
  } catch {
    throw new ConnectRefused('server', "That server isn't a Plenty Connect server.");
  }
  const key = typeof o.key === 'string' ? o.key : '';
  const id = typeof o.serverId === 'string' ? o.serverId : '';
  if (!key) throw new ConnectRefused('old', 'That Plenty Connect is too old to join safely. Update it, then show a new QR code.');
  if (l.serverId && l.serverId !== id) throw new ConnectRefused('box', "That isn't your Plenty Connect server. Check the address on its page.");
  if (l.fingerprint) {
    if ((await fingerprint(key)) !== l.fingerprint) throw new ConnectRefused('box', "The server's key doesn't match the QR code, so nothing was sent. Show a new QR code and try again.");
  } else if (!/^https:\/\//i.test(at)) {
    throw new ConnectRefused('box', 'Without a QR code, Restock only joins over https. Scan the QR code instead.');
  }
  return { key, serverId: id };
}

/** A request through the box; throws ConnectRefused with the server's own words when it says no. */
export async function boxed(key: string, bases: string[], path: string, body: unknown, send: Send): Promise<Record<string, unknown>> {
  const box = await boxFor(key);
  const { r } = await sendFirst(send, bases, {
    method: 'POST',
    path,
    headers: { Accept: 'application/json', 'X-Plenty-App': CONNECT_APP, 'X-Plenty-Box': box.header, 'X-Plenty-Type': 'application/json', 'Content-Type': 'application/octet-stream' },
    body: await box.seal(enc.encode(JSON.stringify(body))),
  });
  if (header(r.headers, 'x-plenty-box') !== 'v1') throw new ConnectRefused('box', 'Something other than your Plenty Connect server answered, so nothing was used. Check its address.');
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(dec.decode(await box.open(r.bytes))) as Record<string, unknown>;
  } catch (e) {
    if (e instanceof ConnectRefused) throw e;
    throw new ConnectRefused('server', "Plenty Connect's answer didn't make sense. Try again.");
  }
  if (r.status < 200 || r.status > 299) throw new ConnectRefused(String(o.error ?? 'server'), String(o.message ?? `Plenty Connect answered ${r.status}.`), r.status);
  return o;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const obj = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === 'object' ? (v as Record<string, unknown>) : undefined);

export interface ConnectPreview {
  house: string;
  /** Who the code is for; undefined: a code for someone new, who types their name. */
  person?: string;
  home?: string;
  away?: string;
}

export async function connectPreview(l: JoinLink, send: Send): Promise<ConnectPreview> {
  const { key } = await serverKey(l, send);
  const o = await boxed(key, order(l), '/api/v1/join/preview', { code: l.code }, send);
  const a = obj(o.addresses);
  return { house: str(o.house) ?? '', ...(str(obj(o.person)?.name) ? { person: str(obj(o.person)?.name) } : {}), home: str(a?.home) ?? l.home, away: str(a?.away) ?? l.away };
}

export interface ConnectJoined {
  serverId: string;
  house?: string;
  person?: string;
  deviceName?: string;
  /** The Restock inside's Add a phone code, to join with as with a Restock server. */
  restockCode: string;
}

/** A P-256 public key to join with (Restock doesn't sign with it afterwards: it syncs with the Restock inside). */
async function joinKey(): Promise<string> {
  const pair = (await subtle().generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  return b64u(new Uint8Array(await subtle().exportKey('spki', pair.publicKey)));
}

export async function connectJoin(l: JoinLink, o: { device: string; name?: string; install?: string; version: string }, send: Send): Promise<ConnectJoined> {
  const { key, serverId } = await serverKey(l, send);
  const device = { name: (o.device.trim() || 'iPhone').slice(0, 60), pub: await joinKey(), app: CONNECT_APP, version: o.version.slice(0, 20), ...(o.install ? { install: o.install } : {}) };
  const body = { code: l.code, ...(o.name?.trim() ? { name: o.name.trim().slice(0, 60) } : {}), device };
  const r = await boxed(key, order(l), '/api/v1/join', body, send);
  const code = str(obj(r.restock)?.code);
  if (!code) throw new ConnectRefused('no-restock', "This Plenty Connect can't add Restock this way yet. Update Plenty Connect, or use Plenty Connect's Restock page → Add a phone and scan that code.", 409);
  return {
    serverId: str(r.serverId) ?? serverId,
    ...(str(r.house) ? { house: str(r.house) } : {}),
    ...(str(obj(r.person)?.name) ? { person: str(obj(r.person)?.name) } : {}),
    ...(str(r.deviceName) ? { deviceName: str(r.deviceName) } : {}),
    restockCode: code,
  };
}
