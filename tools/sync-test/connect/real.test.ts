// 1.3.0: connectJoin.ts against a real Plenty Connect (connect-parity.sh starts it and passes the links in).
import { expect, it } from 'vitest';
import { connectJoin, connectPreview, parseJoinLink, type Send } from '../../../src/lib/connectJoin';

const send: Send = async (o) => {
  const r = await fetch(o.url, { method: o.method, headers: o.headers, body: o.body });
  return { status: r.status, headers: Object.fromEntries(r.headers.entries()), bytes: new Uint8Array(await r.arrayBuffer()) };
};
const on = JSON.parse(process.env.CONNECT_ON ?? '[]') as string[];
const off = JSON.parse(process.env.CONNECT_OFF ?? '[]') as string[];

it.skipIf(!on.length)('joins a real Plenty Connect, and is turned away with Restock off', async () => {
  const l = parseJoinLink(on[2])!;
  expect((await connectPreview(l, send)).house).toBe('Home');
  const j = await connectJoin(l, { device: "Sarah's iPhone", name: 'Sarah', version: '1.3.0' }, send);
  expect(j.restockCode).toMatch(/^restock-server:3\?/);
  expect(j.person).toBe('Sarah');
  await expect(connectJoin(parseJoinLink(off[2])!, { device: 'x', name: 'x', version: '1' }, send)).rejects.toMatchObject({ code: 'off' });
});
