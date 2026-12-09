// 1.2.0: the top of Settings → Sync server. Two servers to choose from, Plenty Connect (recommended: one server for
// Restock and every Plenty app, with Restock's own server inside it) or a Restock server, and, on an admin phone,
// the admin controls for the one this phone syncs with, one tap away (they were Restock server → Server admin).
//
// A Restock server has no admin app of its own, so its controls are all here, as the server's web page has them.
// 1.3.0: Plenty Connect has none here at all: phones and admin are in the Plenty Connect app and on its web page.

import { useEffect, useState } from 'react';
import { askHost, HOST_NAME, lastHost, type HostSeen, type ServerHost } from '../../lib/serverHost';
import { myRole, type Role } from '../../lib/serverPhones';
import { syncAvailable, type SyncInfo } from '../../lib/sync';
import { isIos } from '../../lib/platform';
import { Icon, LoadingBar } from '../components';
import { useNav } from '../nav';
import { serverSummary } from './Sync';
import { signInComputer } from './signInComputer';

/** What the row under each server says. */
export function serverRowText(kind: ServerHost, info: SyncInfo | undefined, seen: HostSeen | null): string {
  const on = !!info?.server;
  const mine: ServerHost = seen?.host ?? 'restock';
  if (on && mine === kind) return `On · ${serverSummary(info)}`;
  // 1.4.0: the one that's off says which is on (and its page says why)
  if (on) return `Off · using ${mine === 'connect' ? 'Plenty Connect' : 'your Restock server'}`;
  // 1.3.0: not joined: the row is where joining starts (scan its QR code, or type its code)
  if (kind === 'connect') return 'Join Plenty Connect · one server for Restock and every Plenty app';
  return isIos() && info?.paired ? 'Off · this device shares through iCloud' : 'Off · a server for Restock only';
}

export function SyncServers({ info, only }: { info: SyncInfo | undefined; onInfo?: (i: SyncInfo) => void; /** 1.4.0: just this one (Plenty Connect is Settings' first row now) */ only?: ServerHost }) {
  const nav = useNav();
  const [seen, setSeen] = useState<HostSeen | null>(() => (info?.server ? lastHost() : null));
  const [role, setRole] = useState<Role | null>();
  const [working, setWorking] = useState<string>();
  const [error, setError] = useState<string>();
  const joined = !!info?.server && info.serverApi === 3;

  // Asked each time the page opens: what the server is, and whether this phone is one of its admins.
  useEffect(() => {
    if (!joined) return;
    let live = true;
    void askHost().then((h) => live && setSeen(h));
    void myRole().then((r) => live && setRole(r));
    return () => {
      live = false;
    };
  }, [joined]);

  // Not joined: nothing to say about a server, whatever was asked before.
  const shown = joined ? seen : null;
  const mine: ServerHost = shown?.host ?? 'restock';

  const open = (kind: ServerHost) => {
    // Joined: the server's own page (what this phone shares, leaving). Not joined: joining the one picked.
    // 1.4.0: joined to the other one: a page that says why this one's off (it used to jump to the other's page).
    if (info?.server) nav.push(mine === kind || !joined ? { name: 'restockServer' } : { name: 'serverOff', kind });
    else nav.push({ name: 'restockServer', want: kind });
  };

  const serverRow = (kind: ServerHost) => {
    const here = !!info?.server && mine === kind;
    return (
      <button key={kind} className="row" disabled={!syncAvailable() && !info?.server} onClick={() => open(kind)}>
        <span className="row-tile" data-tone={kind === 'connect' ? 'green' : 'slate'} aria-hidden="true">
          <Icon name="server" size={20} />
        </span>
        <span className="grow">
          <span className="title">
            {HOST_NAME[kind]}
            {kind === 'connect' && <span className="tag good rec-tag">Recommended</span>}
          </span>
          <span className="small">
            <span className="sr-only">{here ? 'On. ' : 'Off. '}</span>
            {serverRowText(kind, info, shown)}
          </span>
        </span>
        <Icon name="chevron" size={18} />
      </button>
    );
  };

  const adminRow = (icon: Parameters<typeof Icon>[0]['name'], title: string, onClick: () => void) => (
    <button className="row" onClick={onClick} disabled={!!working}>
      <Icon name={icon} size={18} />
      <span className="grow">
        <span className="title" style={{ fontSize: 15 }}>
          {title}
        </span>
      </span>
      <Icon name="chevron" size={18} />
    </button>
  );

  const scanWeb = async () => {
    setError(undefined);
    try {
      const done = await signInComputer(setWorking);
      if (done) nav.toast(`Signed in on ${done.host}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <>
      <div className="card flush">
        {only !== 'restock' && serverRow('connect')}
        {only !== 'connect' && serverRow('restock')}
      </div>

      {/* 1.3.0: admin controls for a Restock server only; Plenty Connect's are in its own app and web page */}
      {joined && role === 'admin' && mine === 'restock' && (
        <>
          <div className="eyebrow">Admin controls · {HOST_NAME[mine]}</div>
          <div className="card flush">
            {adminRow('phone', 'Phones and admins', () => nav.push({ name: 'serverAdmin', page: 'phones' }))}
            {adminRow('scan', 'Sign in a computer', () => void scanWeb())}
            {adminRow('lock', 'Passphrase', () => nav.push({ name: 'serverAdmin', page: 'passphrase' }))}
            {adminRow('settings', 'Server settings', () => nav.push({ name: 'serverAdmin', page: 'settings' }))}
            {adminRow('download', 'Phone backups', () => nav.push({ name: 'serverAdmin', page: 'backups' }))}
            {adminRow('shield', 'Sign-in requests', () => nav.push({ name: 'serverAdmin' }))}
          </div>
        </>
      )}

      {working && (
        <div className="card" role="status">
          <span className="small">{working}</span>
          <LoadingBar seconds={6} />
        </div>
      )}
      {error && (
        <div className="banner amber" role="alert">
          {error}
        </div>
      )}
    </>
  );
}
