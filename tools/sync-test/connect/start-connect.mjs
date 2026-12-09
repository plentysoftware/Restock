// 1.3.0: starts a Plenty Connect (a checkout at PLENTY_CONNECT) on this computer for connect-parity.sh, with Restock
// on or off, and prints four join links (JSON). Stays up until it's stopped.
const dir = process.env.PLENTY_CONNECT;
const { startServer, webOf } = await import(`${dir}/test/secure-lib.mjs`);
const T = await startServer({ host: '127.0.0.1:1' });
const web = webOf(T);
await web('PUT', '/api/v1/web/addresses', { home: `127.0.0.1:${new URL(T.base).port}` });
await web('PUT', '/api/v1/web/apps/restock', { on: process.argv[2] !== 'off' });
const links = [];
for (let i = 0; i < 4; i++) links.push((await web('POST', '/api/v1/web/invite', {})).json.link);
console.log(JSON.stringify(links));
setInterval(() => {}, 1000);
