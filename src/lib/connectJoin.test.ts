// @vitest-environment node
import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { boxFor, CONNECT_APP, ConnectRefused, connectJoin, connectPreview, looksLikeJoinLink, parseJoinLink, typedLink, type Send } from './connectJoin';

// 1.3.0: joining Plenty Connect (connectJoin.ts) against a server that boxes the way Plenty Connect's box.mjs does.
// tools/sync-test/connect-parity.sh runs this and ConnectJoin.java against a real Plenty Connect too.

/** A Plenty Connect, as far as joining goes. */
function fakeConnect(o: { restockOn?: boolean; old?: boolean; serverId?: string; plainAnswers?: boolean } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const priv = privateKey.export({ type: 'pkcs8', format: 'der' });
  const pub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
  const serverId = o.serverId ?? 'srv_AbCdEfGhIjKlMnOp';
  const seen: { path: string; body?: Record<string, unknown>; boxed: boolean }[] = [];
  const codes = new Set(['aaaaaaaaaaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbbbbbbb']);
  const keys = (phonePub: string) => {
    const pp = Buffer.from(phonePub, 'base64url');
    const secret = diffieHellman({ privateKey: createPrivateKey({ key: priv, format: 'der', type: 'pkcs8' }), publicKey: createPublicKey({ key: pp, format: 'der', type: 'spki' }) });
    const salt = Buffer.concat([pp, Buffer.from(pub, 'base64url')]);
    return { req: Buffer.from(hkdfSync('sha256', secret, salt, 'plenty-connect-box-v1 request', 32)), res: Buffer.from(hkdfSync('sha256', secret, salt, 'plenty-connect-box-v1 answer', 32)) };
  };
  const seal = (key: Buffer, plain: Buffer) => {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', key, iv);
    const ct = Buffer.concat([c.update(plain), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), ct]);
  };
  const open = (key: Buffer, b: Buffer) => {
    const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]);
  };
  const send: Send = async (req) => {
    const path = new URL(req.url).pathname;
    if (path === '/api/v1/box') {
      seen.push({ path, boxed: false });
      if (o.old) return { status: 404, headers: {}, bytes: new Uint8Array() };
      return { status: 200, headers: {}, bytes: Buffer.from(JSON.stringify({ serverId, key: pub, fingerprint: fp(pub), signing: [2] })) };
    }
    const h = req.headers['X-Plenty-Box'];
    const k = keys(/^v1 (.+)$/.exec(h)![1]);
    const body = JSON.parse(open(k.req, Buffer.from(req.body!)).toString('utf8')) as Record<string, unknown>;
    seen.push({ path, body, boxed: true });
    const answer = (status: number, out: unknown) => ({ status, headers: (o.plainAnswers ? {} : { 'x-plenty-box': 'v1' }) as Record<string, string>, bytes: o.plainAnswers ? Buffer.from(JSON.stringify(out)) : seal(k.res, Buffer.from(JSON.stringify(out))) });
    if (!codes.has(String(body.code))) return answer(403, { error: 'code', message: "That code has run out or was already used. Show a new QR code on the server's web page." });
    if (path === '/api/v1/join/preview') return answer(200, { house: 'Home', person: body.code === 'aaaaaaaaaaaaaaaaaaaaaaaa' ? { name: 'Declan' } : null, addresses: { home: 'http://192.168.1.20:8787', away: 'https://connect.example.com' } });
    const dev = body.device as Record<string, unknown>;
    if (dev.app === CONNECT_APP && o.restockOn === false) return answer(403, { error: 'off', message: 'Restock is turned off on your Plenty Connect server. An admin can turn it on.' });
    codes.delete(String(body.code));
    return answer(200, {
      ok: true,
      serverId,
      deviceId: 'dev_x',
      deviceName: dev.name,
      person: { id: 'p1', name: body.name ?? 'Declan' },
      house: 'Home',
      addresses: { home: 'http://192.168.1.20:8787' },
      ...(o.restockOn === undefined ? {} : { restock: { code: 'restock-server:3?h=http%3A%2F%2F192.168.1.20%3A8787&i=xyz&k=abc' } }),
    });
  };
  const fp = (k: string) => createHash('sha256').update(Buffer.from(k, 'base64url')).digest('base64url');
  const link = (code = 'aaaaaaaaaaaaaaaaaaaaaaaa', extra = '') => `plentyconnect://join?s=${serverId}&c=${code}&k=${fp(pub)}&h=${encodeURIComponent('http://192.168.1.20:8787')}${extra}`;
  return { send, link, seen, pub, fp };
}

describe('the join link', () => {
  it('reads a Plenty Connect QR code', () => {
    const l = parseJoinLink('plentyconnect://join?s=srv_AbCdEfGhIjKlMnOp&c=aaaaaaaaaaaaaaaaaaaaaaaa&k=' + 'k'.repeat(43) + '&h=http%3A%2F%2F192.168.1.20%3A8787%2F&a=https%3A%2F%2Fconnect.example.com');
    expect(l).toEqual({ serverId: 'srv_AbCdEfGhIjKlMnOp', code: 'aaaaaaaaaaaaaaaaaaaaaaaa', home: 'http://192.168.1.20:8787', away: 'https://connect.example.com', fingerprint: 'k'.repeat(43) });
    expect(looksLikeJoinLink(' PlentyConnect://join?s=1')).toBe(true);
    expect(looksLikeJoinLink('restock-server:3?h=x')).toBe(false);
  });
  it('turns away anything else', () => {
    expect(parseJoinLink('https://example.com')).toBeUndefined();
    expect(parseJoinLink('plentyconnect://join?s=bad&c=aaaaaaaaaaaaaaaaaaaaaaaa&h=http%3A%2F%2Fx')).toBeUndefined();
    // no address at all, or away from home over plain http
    expect(parseJoinLink('plentyconnect://join?s=srv_AbCdEfGhIjKlMnOp&c=aaaaaaaaaaaaaaaaaaaaaaaa')).toBeUndefined();
    expect(parseJoinLink('plentyconnect://join?s=srv_AbCdEfGhIjKlMnOp&c=aaaaaaaaaaaaaaaaaaaaaaaa&a=http%3A%2F%2Fconnect.example.com')).toBeUndefined();
  });
  it('a typed code is https only', () => {
    expect(typedLink('connect.example.com/', 'abcd-efgh-ijkl-mnop')).toEqual({ code: 'abcdefghijklmnop', away: 'https://connect.example.com' });
    expect(() => typedLink('http://192.168.1.20:8787', 'abcdefghijklmnop')).toThrow(/https/);
    expect(() => typedLink('connect.example.com', 'short')).toThrow(/code/);
  });
});

describe('the box', () => {
  it('seals what only the server can open, and opens what only it could seal', async () => {
    const s = fakeConnect({ restockOn: true });
    const b = await boxFor(s.pub);
    expect(b.header).toMatch(/^v1 [A-Za-z0-9_-]{80,}$/);
    // a whole join, request and answer through the box
    const j = await connectJoin(parseJoinLink(s.link())!, { device: "Declan's iPhone", version: '1.3.0', install: 'inst1' }, s.send);
    expect(j).toMatchObject({ serverId: 'srv_AbCdEfGhIjKlMnOp', house: 'Home', person: 'Declan', deviceName: "Declan's iPhone" });
    expect(j.restockCode).toMatch(/^restock-server:3\?/);
    const sent = s.seen.find((x) => x.path === '/api/v1/join')!;
    expect(sent.boxed).toBe(true);
    expect(sent.body).toMatchObject({ code: 'aaaaaaaaaaaaaaaaaaaaaaaa', device: { app: CONNECT_APP, name: "Declan's iPhone", version: '1.3.0', install: 'inst1' } });
    expect(String((sent.body!.device as { pub: string }).pub)).toMatch(/^[A-Za-z0-9_-]{80,}$/);
  });
});

describe('joining', () => {
  it('a preview says whose code it is, without using it', async () => {
    const s = fakeConnect({ restockOn: true });
    expect(await connectPreview(parseJoinLink(s.link())!, s.send)).toEqual({ house: 'Home', person: 'Declan', home: 'http://192.168.1.20:8787', away: 'https://connect.example.com' });
    expect(await connectPreview(parseJoinLink(s.link('bbbbbbbbbbbbbbbbbbbbbbbb'))!, s.send)).toMatchObject({ house: 'Home' });
    // the code still works after a preview
    await expect(connectJoin(parseJoinLink(s.link())!, { device: 'x', version: '1' }, s.send)).resolves.toBeTruthy();
  });

  it('a code for someone new sends the name typed', async () => {
    const s = fakeConnect({ restockOn: true });
    const j = await connectJoin(parseJoinLink(s.link('bbbbbbbbbbbbbbbbbbbbbbbb'))!, { device: 'x', name: '  Sarah ', version: '1' }, s.send);
    expect(j.person).toBe('Sarah');
  });

  it('Restock switched off on the server: refused in plain words, the code not used up', async () => {
    const s = fakeConnect({ restockOn: false });
    const p = connectJoin(parseJoinLink(s.link())!, { device: 'x', version: '1' }, s.send);
    await expect(p).rejects.toMatchObject({ code: 'off', message: 'Restock is turned off on your Plenty Connect server. An admin can turn it on.' });
  });

  it('a Plenty Connect that can’t add Restock this way yet says what to do instead', async () => {
    const s = fakeConnect();
    await expect(connectJoin(parseJoinLink(s.link())!, { device: 'x', version: '1' }, s.send)).rejects.toMatchObject({ code: 'no-restock', message: /needs an update before Restock can join this way/ });
  });

  it('a used code: the server’s own words', async () => {
    const s = fakeConnect({ restockOn: true });
    await expect(connectJoin(parseJoinLink(s.link('cccccccccccccccccccccccc'))!, { device: 'x', version: '1' }, s.send)).rejects.toMatchObject({ code: 'code', status: 403 });
  });

  it('the wrong key: nothing is sent', async () => {
    const s = fakeConnect({ restockOn: true });
    const l = { ...parseJoinLink(s.link())!, fingerprint: 'A'.repeat(43) };
    await expect(connectJoin(l, { device: 'x', version: '1' }, s.send)).rejects.toBeInstanceOf(ConnectRefused);
    expect(s.seen.filter((x) => x.boxed)).toEqual([]);
  });

  it('another server at that address: nothing is sent', async () => {
    const s = fakeConnect({ restockOn: true, serverId: 'srv_ZZZZZZZZZZZZZZZZ' });
    const l = { ...parseJoinLink(s.link())!, serverId: 'srv_AbCdEfGhIjKlMnOp' };
    await expect(connectJoin(l, { device: 'x', version: '1' }, s.send)).rejects.toThrow(/isn't your Plenty Connect server/);
    expect(s.seen.filter((x) => x.boxed)).toEqual([]);
  });

  it('an answer in the open (something in between) is never used', async () => {
    const s = fakeConnect({ restockOn: true, plainAnswers: true });
    await expect(connectJoin(parseJoinLink(s.link())!, { device: 'x', version: '1' }, s.send)).rejects.toThrow(/Something other than your Plenty Connect server/);
  });

  it('a typed code over plain http is never sent: https only', async () => {
    const s = fakeConnect({ restockOn: true });
    await expect(connectJoin({ code: 'aaaaaaaaaaaaaaaaaaaaaaaa', home: 'http://192.168.1.20:8787' }, { device: 'x', version: '1' }, s.send)).rejects.toThrow(/only joins over https/);
    expect(s.seen.filter((x) => x.boxed)).toEqual([]);
  });

  it('too old to join safely', async () => {
    const s = fakeConnect({ old: true });
    await expect(connectPreview(parseJoinLink(s.link())!, s.send)).rejects.toMatchObject({ code: 'old' });
  });

  it('can’t reach it: plain words', async () => {
    const send: Send = async () => {
      throw new Error('timed out');
    };
    await expect(connectPreview(parseJoinLink(fakeConnect().link())!, send)).rejects.toMatchObject({ code: 'unreachable' });
  });
});
