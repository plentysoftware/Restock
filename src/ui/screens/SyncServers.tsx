// 1.2.0: the top of Settings → Sync server. Two servers to choose from, Plenty Connect (recommended: one server for
// Restock and every Plenty app, with Restock's own server inside it) or a Restock server, and, on an admin phone,
// the admin controls for the one this phone syncs with, one tap away (they were Restock server → Server admin).
//
// A Restock server has no admin app of its own, so its controls are all here, as the server's web page has them.
// Plenty Connect has its own app and web page, so Restock only offers the light ones for Restock there: its phones
// (add one, or stop one syncing) and this phone stopping. Everything else for Restock is on Plenty Connect's page.

import { useEffect, useState } from 'react';
import { askHost, HOST_NAME, lastHost, type HostSeen, type ServerHost } from '../../lib/serverHost';
import { myRole, type Role } from '../../lib/serverPhones';
import { serverName, syncAvailable, type SyncInfo } from '../../lib/sync';
import { isIos } from '../../lib/platform';
import { Icon, LoadingBar } from '../components';
import { useNav } from '../nav';
import { serverSummary } from './Sync';
import { LeaveServerSheet } from './SyncServer';
import { signInComputer } from './signInComputer';

/** What the row under each server says. */
export function serverRowText(kind: ServerHost, info: SyncInfo | undefined, seen: HostSeen | null): string {
  const on = !!info?.server;
  const mine: ServerHost = seen?.host ?? 'restock';
  if (on && mine === kind) return `On · ${serverSummary(info)}`;
  if (on) return `Off · this phone syncs with your ${HOST_NAME[mine]}`;
  if (kind === 'connect') return 'Off · one server for Restock and every Plenty app';
  return isIos() && info?.paired ? 'Off · this device shares through iCloud' : 'Off · a server for Restock only';
}

export function SyncServers({ info, onInfo }: { info: SyncInfo | undefined; onInfo: (i: SyncInfo) => void }) {
  const nav = useNav();
  const [seen, setSeen] = useState<HostSeen | null>(() => (info?.server ? lastHost() : null));
  const [role, setRole] = useState<Role | null>();
  const [leaving, setLeaving] = useState(false);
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
    if (joined || info?.server) nav.push({ name: 'restockServer' });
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

  const adminRow = (icon: Parameters<typeof Icon>[0]['name'], title: string, onClick: () => void, danger?: boolean) => (
    <button className="row" onClick={onClick} disabled={!!working}>
      <Icon name={icon} size={18} />
      <span className="grow">
        <span className="title" style={{ fontSize: 15, ...(danger ? { color: 'var(--red-ink)' } : {}) }}>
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
        {serverRow('connect')}
        {serverRow('restock')}
      </div>

      {joined && role === 'admin' && (
        <>
          <div className="eyebrow">Admin controls · {HOST_NAME[mine]}</div>
          {mine === 'restock' ? (
            <div className="card flush">
              {adminRow('phone', 'Phones and admins', () => nav.push({ name: 'serverAdmin', page: 'phones' }))}
              {adminRow('scan', 'Sign in a computer', () => void scanWeb())}
              {adminRow('lock', 'Passphrase', () => nav.push({ name: 'serverAdmin', page: 'passphrase' }))}
              {adminRow('settings', 'Server settings', () => nav.push({ name: 'serverAdmin', page: 'settings' }))}
              {adminRow('download', 'Phone backups', () => nav.push({ name: 'serverAdmin', page: 'backups' }))}
              {adminRow('shield', 'Sign-in requests', () => nav.push({ name: 'serverAdmin' }))}
            </div>
          ) : (
            <>
              <div className="card flush">
                {adminRow('phone', 'Phones syncing Restock', () => nav.push({ name: 'serverAdmin', page: 'phones' }))}
                {adminRow('close', 'Stop syncing this phone', () => setLeaving(true), true)}
              </div>
              <p className="small group-note">
                Add a phone, or stop one syncing, from its row. Restock&rsquo;s settings, shop data and backups are on Plenty Connect&rsquo;s page or app, under Restock.
              </p>
            </>
          )}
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
      {leaving && info && (
        <LeaveServerSheet
          info={info}
          onClose={() => setLeaving(false)}
          onDone={(i) => {
            setLeaving(false);
            onInfo(i);
            nav.toast(`This phone has left ${serverName(info)}`);
          }}
        />
      )}
    </>
  );
}
