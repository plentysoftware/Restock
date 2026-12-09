import { appTooOld, oldServerWords } from '../../lib/minVersion';
import { NotHereBanner } from '../IosWhy';
import { deviceWord, isIos } from '../../lib/platform';
import { useEffect, useRef, useState } from 'react';
import { stage } from '../../lib/settingsDraft';
import { SaveBar, useDraftState, useSettingsDraft } from '../SaveBar';
import { scanBarcode } from '../../lib/barcode';
import { confirmAction } from '../../lib/confirm';
import { getSettings, updateSettings } from '../../lib/db';
import { protection, suggestLocalText, wifiSyncOn } from '../../lib/protection';
import { RestockNative, type ServerCodeCheck, type TakeBack } from '../../lib/sql/native';
import {
  canSync,
  agoText,
  demoSync,
  serverCode,
  serverCodeAddresses,
  serverCodeVersion,
  serverName,
  syncAvailable,
  syncInfo,
  syncNowMessage,
  type SyncInfo,
} from '../../lib/sync';
import { useSettings } from '../../lib/useLive';
import { SECTION_NAMES, SECTIONS, sectionOn, type Section } from '../../shops';
import { PageHero, Brief, Icon, LoadingBar, Sheet, TopBar, More } from '../components';
import { useNav } from '../nav';
import { PhoneBackupCard, RestoreOfferSheet } from './PhoneBackup';
import { restoreOffer, type RestoreOffer } from '../../lib/serverBackup';
import { serverKeepText } from '../../lib/autoDelete';
import { SuggestLocalBackup } from './Backups';
import { askAdult } from './Sync';
import { LeaveServerSheet, ServerCard, ShopDataStays, TAKE_BACK_NOTE } from './SyncServer';
import { signInComputer } from './signInComputer';
import { myRole, type Role } from '../../lib/serverPhones';
import { askHost, CONNECT_FROM, HOST_NAME, keepHost, lastHost, type ServerHost } from '../../lib/serverHost';
import { looksLikeJoinLink } from '../../lib/connectJoin';

/**
 * Settings → Sync server → Restock server (0.9.3), and 0.9.4's server-first households: the
 * server is the house, and phones join it (docs/server-v3-design.md). Here a phone joins its server
 * (scan the code from the server's Add a phone page), picks what it shares, and can leave. An owner
 * phone on a 0.9.3-style server hands its household to the server from here.
 */

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const addressText = (a?: string | null) => (a ?? '').replace(/^https?:\/\//i, '').replace(/\/+$/, '');

// ---------- what this phone shares ----------

interface Shares {
  tabs: Section[];
  receipts: boolean;
  cards: boolean;
}

const sharesOf = (i: SyncInfo | undefined): Shares => ({
  tabs: (i?.myTabs ?? ['pantry']).filter((t) => SECTIONS.includes(t)),
  receipts: !!i?.shareReceipts,
  cards: !!i?.shareCards,
});

type Kind = 'pantry' | 'keg' | 'pharmacy' | 'receipts' | 'cards';

const ROWS: { kind: Kind; title: string; sub: string }[] = [
  { kind: 'pantry', title: 'Groceries', sub: 'Pantry and shopping list (General, Baby and Pets too), ticks too, with their prices and alerts' },
  { kind: 'keg', get title() { return SECTION_NAMES.keg; }, sub: 'Off unless you want the house to see it' },
  { kind: 'pharmacy', get title() { return SECTION_NAMES.pharmacy; }, sub: 'Off unless you want the house to see it' },
  { kind: 'receipts', title: 'Receipts', sub: 'What you spent, and the photos. Off unless you want the house to see them' },
  { kind: 'cards', title: 'Loyalty cards', sub: 'Flybuys, Everyday Rewards and the like, so anyone in the house can scan them. Gift cards stay on this phone unless you turn on sharing them too (Resync, on this page).' },
];

const THINGS: Record<Kind, string> = { pantry: 'groceries', keg: 'Bottle shop', pharmacy: 'Chemist', receipts: 'receipts', cards: 'loyalty cards' };

const isOn = (v: Shares, k: Kind) => (k === 'receipts' ? v.receipts : k === 'cards' ? v.cards : v.tabs.includes(k));

function withKind(v: Shares, k: Kind, on: boolean): Shares {
  if (k === 'receipts') return { ...v, receipts: on };
  if (k === 'cards') return { ...v, cards: on };
  return { ...v, tabs: on ? SECTIONS.filter((t) => t === k || v.tabs.includes(t)) : v.tabs.filter((t) => t !== k) };
}

/** Asked before Keg, Pharmacy, receipts or cards go to everyone on the server. */
async function askToShare(k: Kind): Promise<boolean> {
  if (k === 'keg' && !(await askAdult())) return false;
  if (k === 'pantry') return true;
  const detail =
    k === 'receipts'
      ? 'Everyone on this server will see your receipts and their photos, and what you spent. Share them?'
      : k === 'cards'
        ? 'Everyone on this server gets your Flybuys and Everyday Rewards numbers, so they can scan them at the checkout. Share them?'
        : 'Everyone on this server will see what you buy here. Share it?';
  return confirmAction(`Share ${THINGS[k]} with the house?`, { detail, action: 'Share it', danger: false });
}

/**
 * Turning something off later: what it already shared stays on the server (D11), and for Keg,
 * Pharmacy, receipts and cards there's an unticked "Also take what this phone shared off the server".
 */
function TurnOffSheet({ kind, onClose, onDone }: { kind: Kind; onClose: () => void; onDone: (takeBack: boolean) => void }) {
  const [takeBack, setTakeBack] = useState(false);
  const thing = THINGS[kind];
  const offer = kind !== 'pantry';
  return (
    <Sheet title={`Stop sharing ${thing}?`} onClose={onClose}>
      <p className="small" style={{ margin: 0 }}>
        From now on this phone keeps its {thing} to itself.{' '}
        {offer && !isIos()
          ? `What it already shared of its ${thing} stays on the server for the house, unless you tick the box below.`
          : 'What it already shared stays on the server for the house.'}
      </p>
      <div className="card" style={{ gap: 8 }}>
        <ShopDataStays />
      </div>
      {offer && !isIos() && (
        <div className="card flush">
          <label className="check">
            <input type="checkbox" checked={takeBack} onChange={(e) => setTakeBack(e.target.checked)} />
            <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <span className="title" style={{ fontSize: 15 }}>
                Also take what this phone shared off the server
              </span>
              <span className="small">{TAKE_BACK_NOTE}</span>
            </span>
          </label>
        </div>
      )}
      <button className="btn primary block" onClick={() => onDone(takeBack)}>
        Stop sharing {thing}
      </button>
      <button className="btn block" onClick={onClose}>
        Cancel
      </button>
    </Sheet>
  );
}

/**
 * What this phone shares with the server: Groceries, Keg, Pharmacy, Receipts and Loyalty cards.
 * Joining: just the choices. Later: turning one off asks first (TurnOffSheet).
 */
function SharesPicker({ value, onChange, joining }: { value: Shares; onChange: (v: Shares, takeBack?: TakeBack) => void; joining?: boolean }) {
  const nav = useNav();
  const [off, setOff] = useState<Kind>();
  const flip = async (k: Kind, on: boolean) => {
    const next = withKind(value, k, on);
    if (!next.tabs.length) return nav.toast('Share at least one tab, or leave the server.');
    if (on) {
      if (await askToShare(k)) onChange(next);
    } else if (joining) onChange(next);
    else setOff(k);
  };
  return (
    <>
      <div className="card flush">
        {ROWS.map((r) => (
          <label key={r.kind} className="check">
            <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <span className="title" style={{ fontSize: 15 }}>
                {r.title}
              </span>
              <span className="small">{r.sub}</span>
            </span>
            <input type="checkbox" className="switch" checked={isOn(value, r.kind)} onChange={(e) => void flip(r.kind, e.target.checked)} />
          </label>
        ))}
      </div>
      {off && (
        <TurnOffSheet
          kind={off}
          onClose={() => setOff(undefined)}
          onDone={(takeBack) => {
            const k = off;
            setOff(undefined);
            onChange(withKind(value, k, false), takeBack && k !== 'pantry' ? (k as TakeBack) : undefined);
          }}
        />
      )}
    </>
  );
}

/** Saves what this phone shares (and takes back), then syncs: the server and the house see it. */
async function saveShares(v: Shares, takeBack: TakeBack | TakeBack[] | undefined, before: SyncInfo | undefined): Promise<SyncInfo> {
  const keep = (before?.takeBack ?? []).filter((t) => (t === 'receipts' ? !v.receipts : t === 'cards' ? !v.cards : !v.tabs.includes(t as Section)));
  const more = Array.isArray(takeBack) ? takeBack : takeBack ? [takeBack] : [];
  return RestockNative.syncSetServer({
    tabs: v.tabs,
    receipts: v.receipts,
    cards: v.cards,
    takeBack: [...new Set([...keep, ...more])],
  });
}

/** 0.9.5 (save): whether a kind is still shared (then it isn't taken back). */
const stillShared = (v: Shares, t: TakeBack) => (t === 'receipts' ? v.receipts : t === 'cards' ? v.cards : v.tabs.includes(t as Section));

/** This phone's tabs on, for what it now shares (so a shared Keg or Pharmacy tab shows here too). */
async function showSharedTabs(v: Shares) {
  const s = await getSettings();
  const turnOn = v.tabs.filter((t) => t !== 'pantry' && !sectionOn(s, t));
  if (turnOn.length) await updateSettings({ sections: { ...s.sections, ...Object.fromEntries(turnOn.map((t) => [t, true])) } }, { local: true });
}

// ---------- 2 · joining: label and what this phone shares ----------

function JoinedPage({ joined, info, onDone }: { joined: { label?: string | null; houseName?: string | null }; info: SyncInfo; onDone: (i: SyncInfo, msg: string) => void }) {
  const [label, setLabel] = useState(info.serverLabel ?? 'Home');
  // 0.20.0: loyalty cards are shared unless turned off here (they were off unless turned on).
  const [shares, setShares] = useState<Shares>({ tabs: ['pantry'], receipts: false, cards: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const house = joined.houseName ?? info.household ?? 'your server';
  const go = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await RestockNative.syncSetServer({ label: label.trim() || 'Home', tabs: shares.tabs, receipts: shares.receipts, cards: shares.cards, takeBack: [] });
      await showSharedTabs(shares);
      const r = await RestockNative.syncNow();
      onDone(r, syncNowMessage(r));
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };
  return (
    <>
      <div className="banner green" role="status">
        <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {/* A flex item: kept at its own size beside the words (it shrank to a dot before). */}
          <span style={{ display: 'flex', flexShrink: 0 }}>
            <Icon name="check" size={22} stroke={3} />
          </span>
          <span>
            Code scanned. This phone was added as <strong>{joined.label ?? info.name ?? 'this phone'}</strong> on <strong>{house}</strong>.
          </span>
        </span>
      </div>
      <div className="card" style={{ gap: 8 }}>
        <label className="field" style={{ margin: 0 }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>What to call it on this phone</span>
          <input className="input" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <span className="small">Just a name for you. A phone belongs to one house at a time.</span>
      </div>
      <div className="eyebrow">What this phone shares</div>
      <SharesPicker value={shares} onChange={setShares} joining />
      {error && (
        <div className="banner amber" role="alert">
          {error}
        </div>
      )}
      <button className="btn primary block" disabled={busy || !syncAvailable()} onClick={() => void go()}>
        {busy ? 'Syncing…' : 'Join and sync'}
      </button>
      {busy && <LoadingBar seconds={8} />}
      <p className="small" style={{ textAlign: 'center', margin: 0 }}>
        Change any of this later in Sync.
      </p>
    </>
  );
}

// ---------- a phone already in a household meets a server (section 7) ----------

type HouseChoice = { check: ServerCodeCheck; code: string; where: string; /** 1.3.0: the Restock inside Plenty Connect */ connect?: boolean };

function HouseChoiceSheet({ choice, onClose, onPick }: { choice: HouseChoice; onClose: () => void; onPick: (how: 'bring' | 'leave') => void }) {
  const c = choice.check;
  const hh = c.household ?? 'your household';
  const server = c.house ? `${c.house}'s server` : `the server at ${choice.where}`;
  // The server says whether its house is still empty; one that doesn't say is tried (it refuses if not).
  const bring = c.empty !== false && !!c.isOwner;
  return (
    <Sheet title={bring ? `Bring ${hh} onto your server?` : `Join ${server}?`} onClose={onClose}>
      {bring ? (
        <>
          <p className="small" style={{ margin: 0 }}>
            The server is new, so {hh} can move onto it as it is: its phones, list, pantry and prices. The server becomes the house and does the owner
            phone's job. The other phones are asked to connect next time they sync with this one.
          </p>
          <button className="btn primary block" onClick={() => onPick('bring')}>
            Bring {hh} onto the server
          </button>
          <button className="btn block" onClick={() => onPick('leave')}>
            Leave {hh} and join with this phone's things
          </button>
        </>
      ) : c.empty !== false && !c.isOwner && (c.members ?? 1) > 1 ? (
        <>
          <p className="small" style={{ margin: 0 }}>
            Bring your household onto this server from {c.owner ? `${c.owner}'s phone` : 'the owner phone'}, or leave {hh} and start the server's house
            with this phone's things.
          </p>
          <button className="btn block" onClick={() => onPick('leave')}>
            Leave {hh} and join
          </button>
        </>
      ) : (
        <>
          <p className="small" style={{ margin: 0 }}>
            This phone will leave {hh} and its things will join {server}. Where both have something, the server's copy wins. Nothing is deleted on{' '}
            {hh}'s other phones.
          </p>
          <button className="btn primary block" onClick={() => onPick('leave')}>
            Leave {hh} and join
          </button>
        </>
      )}
      <button className="btn block" onClick={onClose}>
        Cancel
      </button>
    </Sheet>
  );
}

// ---------- 3 · joined (v3): the house's card ----------

function HouseCard({ info, onInfo }: { info: SyncInfo; onInfo: (i: SyncInfo) => void }) {
  const nav = useNav();
  const [sharing, setSharing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [working, setWorking] = useState<string>();
  const [error, setError] = useState<string>();
  const label = serverName(info);
  const keep = info.serverRow?.keepMonths;
  // 0.18.0: an admin phone looks after the server's phones here (null: a server from before 0.18.0).
  const [role, setRole] = useState<Role | null>();
  useEffect(() => {
    let live = true;
    void myRole().then((r) => live && setRole(r));
    return () => {
      live = false;
    };
  }, []);
  const phones = (info.members ?? []).filter((m) => !m.device.startsWith('srv-')).length;
  // 1.3.0: on Plenty Connect, phones and admin are Plenty Connect's (its app and web page), never here
  const connect = lastHost()?.host === 'connect';
  const [busy, setBusy] = useState(false);
  const syncNow = async () => {
    setBusy(true);
    try {
      const r = await RestockNative.syncNow();
      onInfo(r);
      nav.toast(syncNowMessage(r));
    } catch (e) {
      nav.toast(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const openConnect = async () => {
    const web = info.serverReached ?? info.serverHome ?? info.serverAway ?? undefined;
    const r = await RestockNative.openPlentyConnect({ ...(web ? { web } : {}) }).catch(() => ({ opened: 'none' as const }));
    if (r.opened === 'none') nav.toast("Couldn't open Plenty Connect. Open its page in your browser.");
  };

  const scanWeb = async () => {
    setError(undefined);
    try {
      const done = await signInComputer(setWorking);
      if (done) nav.toast(`Signed in on ${done.host}`);
    } catch (e) {
      setError(errText(e));
    }
  };

  const moved = [info.serverPrices ? plural(info.serverPrices, 'older price') : '', info.serverPhotos ? plural(info.serverPhotos, 'receipt photo') : '']
    .filter(Boolean)
    .join(' and ');
  return (
    <>
      <div className="card" style={{ gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="sync-house-ic">
            <Icon name="home" size={20} />
          </span>
          <span style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
            <strong style={{ fontSize: 17 }}>{label}</strong>
            <span className="small">
              {connect ? 'Plenty Connect' : 'Your Restock server'}
              {info.household ? `, ${info.household}` : ''}
              {phones && !connect ? ` · ${plural(phones, 'phone')}` : ''}
            </span>
          </span>
        </div>
        <span className="small" role="status">
          {info.serverError ??
            (info.serverAt
              ? `Synced ${agoText(info.serverAt)}${info.serverReached && info.serverReached === info.serverAway ? ' (away address)' : ''}.`
              : 'Connected. Syncing in the background.')}
        </span>
        <span className="small">
          At home: {addressText(info.serverHome) || 'not set'}
          {info.serverAway ? ` · Away: ${addressText(info.serverAway)}` : ''}
        </span>
        <span className="small">
          {serverKeepText(keep)}{' '}
          {isIos()
            ? `This ${deviceWord()} keeps its own price history and sends the last 60 days' prices to the house.`
            : `This phone keeps your "Keep price history for" and moves older prices there${moved ? `: ${moved} so far` : ''}.`}
        </span>
        {/* 1.3.0: Sync now and Resync are here (they were along the top of Settings → Sync server) */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn small primary" disabled={busy || !syncAvailable()} onClick={() => void syncNow()}>
            <Icon name="refresh" size={16} /> {busy ? 'Syncing…' : 'Sync now'}
          </button>
          <button className="btn small" disabled={busy || !syncAvailable()} onClick={() => nav.push({ name: 'resync' })}>
            Resync…
          </button>
          <button className="btn small" aria-expanded={sharing} onClick={() => setSharing((s) => !s)}>
            What this phone shares
          </button>
          {/* signing a computer in to Restock's own page: a Restock server only (Plenty Connect has its own sign-in) */}
          {!connect && (
            <button className="btn small" disabled={!!working} onClick={() => void scanWeb()}>
              <Icon name="scan" size={16} /> Sign in on a computer
            </button>
          )}
        </div>
        {working && (
          <div role="status" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="small">{working}</span>
            <LoadingBar seconds={8} />
          </div>
        )}
        {error && (
          <div className="banner amber" role="alert">
            {error}
          </div>
        )}
      </div>

      {sharing && <SharesEditor info={info} onInfo={onInfo} />}

      {connect ? (
        // 1.3.0: no phones list and no admin here: Plenty Connect looks after its phones
        <>
          <div className="eyebrow">Phones and admin</div>
          <div className="card" style={{ gap: 8 }}>
            <span className="small">Phones and admin are on your Plenty Connect server: its web page, or the Plenty Connect app.</span>
            <button className="btn small" style={{ alignSelf: 'flex-start' }} onClick={() => void openConnect()}>
              Open Plenty Connect
            </button>
          </div>
        </>
      ) : role === 'admin' ? (
        <>
          <div className="eyebrow">You're an admin</div>
          <div className="card flush">
            {/* 1.3.0: adding a phone and the phones list, for this server's admins */}
            <button className="row" onClick={() => nav.push({ name: 'serverAdmin', page: 'phones' })}>
              <Icon name="phone" size={18} />
              <span className="grow">
                <span className="title" style={{ fontSize: 15 }}>
                  Add a phone
                </span>
                <span className="small">{phones ? `${plural(phones, 'phone')} on ${label}` : `Phones on ${label}`}</span>
              </span>
              <Icon name="chevron" size={18} />
            </button>
            <button className="row" onClick={() => nav.push({ name: 'serverAdmin' })}>
              <Icon name="shield" size={18} />
              <span className="grow">
                <span className="title" style={{ fontSize: 15 }}>
                  Admin controls
                </span>
                <span className="small">Phones and admins, the passphrase, backups and server settings</span>
              </span>
              <Icon name="chevron" size={18} />
            </button>
          </div>
        </>
      ) : (
        <p className="small" style={{ margin: 0 }}>
          {role === null ? "Phones are added and removed on the server's page." : "Phones and tablets are added and removed on the server's page, or by an admin."}
        </p>
      )}

      {/* 0.18.4: this phone's backup on the server (PhoneBackup.tsx) */}
      <div className="eyebrow">Backup</div>
      <PhoneBackupCard />

      <div className="card flush" hidden={isIos() && !canSync('wifi')}>
        <button className="row" onClick={() => nav.push({ name: 'sync' })}>
          <Icon name="wifi" size={18} />
          <span className="grow">
            <span className="title" style={{ fontSize: 15 }}>
              Phone sharing (optional)
            </span>
            <span className="small">
              {!wifiSyncOn(info) ? 'Off. Phones swapping changes straight to each other on your Wi-Fi, if you set it up.' : 'On. This phone swaps changes with other phones on your Wi-Fi.'}
            </span>
          </span>
          <Icon name="chevron" size={18} />
        </button>
      </div>

      <div className="eyebrow">{connect ? 'Stop syncing' : 'Leave this server'}</div>
      <div className="card flush">
        <button className="row" onClick={() => setLeaving(true)}>
          <Icon name="close" size={18} />
          <span className="grow">
            <span className="title" style={{ fontSize: 15, color: 'var(--red-ink)' }}>
              {connect ? 'Stop syncing Restock with Plenty Connect' : 'Leave this server'}
            </span>
            <span className="small">
              {connect
                ? `Only Restock stops: your other Plenty apps stay joined. This ${deviceWord()} keeps everything it has now, and nothing is deleted on Plenty Connect. You'll be asked to confirm.`
                : `This phone keeps everything it has now and stops syncing with ${label}. Nothing is deleted on the server. You'll be asked to confirm.`}
            </span>
          </span>
        </button>
      </div>
      {leaving && (
        <LeaveServerSheet
          info={info}
          onClose={() => setLeaving(false)}
          onDone={(i) => {
            setLeaving(false);
            onInfo(i);
            nav.toast(`This phone has left ${label}`);
          }}
        />
      )}
    </>
  );
}

/**
 * What this phone shares, changed later. 0.9.5 (save): held until Save settings, with the "Also
 * take it off the server" question still asked when a switch goes off; both are done on Save.
 */
function SharesEditor({ info, onInfo }: { info: SyncInfo; onInfo: (i: SyncInfo) => void }) {
  const nav = useNav();
  const draft = useDraftState();
  const [value, setValue] = useState<Shares>(sharesOf(info));
  const takeBacks = useRef<Set<TakeBack>>(new Set());
  useEffect(() => {
    setValue(sharesOf(info));
    takeBacks.current.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info.myTabs?.join(), info.shareReceipts, info.shareCards, draft.epoch]);
  const change = async (v: Shares, takeBack?: TakeBack) => {
    setValue(v);
    for (const t of [...takeBacks.current]) if (stillShared(v, t)) takeBacks.current.delete(t);
    if (takeBack) takeBacks.current.add(takeBack);
    const tbs = [...takeBacks.current];
    await stage(
      'shares',
      v,
      async () => {
        const i = await saveShares(v, tbs, info);
        await showSharedTabs(v);
        onInfo(i);
        if (tbs.length) nav.toast('Saved. It comes off the server at the next sync');
      },
      sharesOf(info),
    );
  };
  return (
    <>
      <div className="eyebrow">What this phone shares</div>
      <SharesPicker value={value} onChange={(v, t) => void change(v, t)} />
      <p className="small group-note">Not shared stays on this phone only.{' '}<More title="Turning sharing off"><p>Not shared stays on this phone only. Turning something off keeps what it already shared on the server, unless you also take it off there.</p></More></p>
    </>
  );
}

// ---------- the screen ----------

/** 0.18.3: codes already joined with from the first screen (never tried twice). */
const USED_CODES = new Set<string>();

/** 1.3.0: Plenty Connect's address and code, typed (for a phone that can't scan). https only. */
function TypeCodeSheet({ onClose, onJoin }: { onClose: () => void; onJoin: (address: string, code: string) => void }) {
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  return (
    <Sheet title="Type the address and code" onClose={onClose}>
      <span className="small">Both are on Plenty Connect&rsquo;s page or in its app, under Add a phone. Without a QR code, Restock only joins over https (your away-from-home address).</span>
      <label className="field">
        <span>Plenty Connect&rsquo;s address</span>
        <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://connect.example.com" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
      </label>
      <label className="field">
        <span>Code</span>
        <input value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
      </label>
      <button className="btn primary block" disabled={!address.trim() || !code.trim()} onClick={() => onJoin(address, code)}>
        Join
      </button>
    </Sheet>
  );
}

/** 1.3.0: a code for someone new: their name, as the household will see it. */
function NameSheet({ house, onDone }: { house: string; onDone: (name: string | undefined) => void }) {
  const [name, setName] = useState('');
  return (
    <Sheet title="Your name" onClose={() => onDone(undefined)}>
      <span className="small">This code is for someone new on {house || 'Plenty Connect'}. Your name, as the household will see it.</span>
      <label className="field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="given-name" />
      </label>
      <button className="btn primary block" disabled={!name.trim()} onClick={() => onDone(name.trim())}>
        Next
      </button>
    </Sheet>
  );
}

export function RestockServerScreen({
  code: scanned,
  fromSetup,
  want,
  connectLink,
  family,
}: {
  code?: string;
  fromSetup?: boolean;
  /** 1.2.0: the one picked on the Sync server page */ want?: ServerHost;
  /** 1.3.0: a Plenty Connect QR code scanned on the first screen, joined straight away */ connectLink?: string;
  /** 1.3.0 (Android): join through this Plenty app on the phone, which is joined ("Use Plenty Connect?") */ family?: string;
} = {}) {
  useSettingsDraft(); // 0.9.5 (save): what this phone shares waits for Save settings
  const nav = useNav();
  const settings = useSettings();
  const [info, setInfo] = useState<SyncInfo>();
  const [joined, setJoined] = useState<{ label?: string | null; houseName?: string | null } | undefined>(() => demoSync()?._joined);
  const [choice, setChoice] = useState<HouseChoice>();
  // 0.18.4: joined with a code that replaces a lost phone: put its backup back first (PhoneBackup.tsx).
  const [offer, setOffer] = useState<{ offer: RestoreOffer; next: () => void }>();
  const [working, setWorking] = useState<string>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let live = true;
    const load = () => void syncInfo().then((i) => live && setInfo(i));
    load();
    const t = setInterval(load, 5000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  const p = settings && info ? protection(settings.autoBackup.enabled, info) : undefined;

  const run = async (what: string, job: () => Promise<void>) => {
    setError(undefined);
    setWorking(what);
    try {
      await job();
    } catch (e) {
      setError(errText(e));
    } finally {
      setWorking(undefined);
    }
  };

  const join3 = (code: string, how: 'join' | 'bring' | 'leave', connect = false) =>
    run(how === 'bring' ? 'Bringing your household onto the server…' : how === 'leave' ? 'Leaving your household, then joining the server…' : 'Joining your server…', async () => {
      const r = await RestockNative.syncJoinServer3({ code, how, ...(connect ? { connect: true } : {}) });
      if (r.notEmpty) {
        // The server already has a house: this phone can leave its household and join that instead.
        const c = await RestockNative.syncCheckServer({ code });
        setChoice({ check: { ...c, empty: false }, code, where: serverCodeAddresses(code)[0] ?? 'your server', connect });
        return;
      }
      setInfo(r);
      void askHost(); // 1.2.0: Plenty Connect or a Restock server, for the Sync server page
      if (r.member) {
        // The household already lives on this server: connected as the member it is, sharing what it shares.
        const s = await RestockNative.syncNow();
        setInfo(s);
        nav.toast('Connected to your server');
        return;
      }
      if (how === 'bring') {
        // The household's own sharing carries on; a sync now lets the server see it.
        const s = await RestockNative.syncNow();
        setInfo(s);
        // 0.15.0: an iPhone or iPad's household (phones on the Wi-Fi, or iCloud) doesn't pass the news on
        // by itself: each other phone joins the server with its own Add a phone code.
        nav.toast(isIos() ? 'Your household is on the server now. Add each other phone from the server\'s Add a phone page.' : syncNowMessage(s));
      } else {
        const next = fromSetup
          ? () => {
              // 0.18.3: joined from the first screen: Home, with the first price check on its way (it had
              // stayed on this screen). What the phone shares is here, in Settings → Sync server, when wanted.
              nav.pop();
              nav.setTab('home');
              nav.toast(`Joined ${r.houseName ?? 'your server'}. What this phone shares: Settings → Other ways to sync → Restock server.`);
            }
          : () => setJoined({ label: r.label, houseName: r.houseName });
        const o = await restoreOffer();
        if (o) setOffer({ offer: o, next });
        else next();
      }
    });

  const scan = async () => {
    setError(undefined);
    const out = await scanBarcode("Scan the code on your server's Add a phone page", {
      accept: serverCode,
      qr: true,
      wrong: "That isn't a Restock server code. On a computer, sign in to your server's page and choose Add a phone.",
      typeHint: 'Or paste the code',
    });
    if (!out.ok) return;
    await joinWith(out.code);
  };

  // ---------- 1.3.0: Plenty Connect, joined like every Plenty app ----------

  /** Plenty Connect's QR code (from its page or app), or, still, a code from its Restock page (1.2.0's way). */
  const scanConnect = async () => {
    setError(undefined);
    const out = await scanBarcode("Scan the QR code from Plenty Connect's page or app", {
      accept: (t: string) => (looksLikeJoinLink(t) ? t.trim() : serverCode(t)),
      qr: true,
      wrong: "That isn't a Plenty Connect code. On Plenty Connect's page or app, choose Add a phone, then scan its QR code.",
      typeHint: 'Or paste the code',
    });
    if (!out.ok) return;
    if (looksLikeJoinLink(out.code)) await joinConnect({ link: out.code });
    else await joinWith(out.code);
  };

  /**
   * Joins Plenty Connect, then the Restock inside it with the code Plenty Connect hands over. `pkg`: through a
   * Plenty app on this phone that's joined (no QR code, no preview: that app vouches for the server).
   */
  async function joinConnect(src: { link?: string; address?: string; code?: string; pkg?: string }) {
    setError(undefined);
    let pv: Awaited<ReturnType<typeof RestockNative.connectPreview>> | undefined;
    if (!src.pkg) {
      try {
        setWorking('Checking the code…');
        pv = await RestockNative.connectPreview(src);
      } catch (e) {
        setError(errText(e));
        return;
      } finally {
        setWorking(undefined);
      }
    }
    let name: string | undefined;
    if (pv && !pv.person) {
      name = await new Promise<string | undefined>((resolve) => setAskName({ house: pv!.house, resolve }));
      if (!name) return;
    }
    if (pv) {
      const sure = await confirmAction(`Join ${pv.house || 'Plenty Connect'}${pv.person ? ` as ${pv.person}` : ''}?`, {
        detail:
          `At home: ${addressText(pv.home) || 'not set'}${pv.away ? ` · Away: ${addressText(pv.away)}` : ''}. ` +
          `Restock joins Plenty Connect as this ${deviceWord()}, and syncs with the Restock inside it. Next you pick what it shares; until then only groceries. Only join a Plenty Connect you or your household run.`,
        action: 'Join',
        danger: false,
      });
      if (!sure) return;
    }
    let j: Awaited<ReturnType<typeof RestockNative.connectJoin>>;
    try {
      setWorking('Joining Plenty Connect…');
      j = await RestockNative.connectJoin({ ...src, ...(name ? { name } : {}) });
    } catch (e) {
      setError(errText(e));
      return;
    } finally {
      setWorking(undefined);
    }
    keepHost({ host: 'connect' });
    await joinWith(j.restockCode, { connect: true, confirmed: true });
  }

  // 1.3.0: a Plenty Connect QR code scanned on the first screen, or "Use Plenty Connect?" there: once.
  useEffect(() => {
    const key = connectLink ?? (family ? `family:${family}` : undefined);
    if (!key || USED_CODES.has(key) || !info || info.server) return;
    USED_CODES.add(key);
    void joinConnect(connectLink ? { link: connectLink } : { pkg: family });
    // Once, when the server's details arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectLink, family, info]);

  // 1.3.0 (Android): another Plenty app on this phone is joined: offer to join through it, no QR code
  const [familyOffer, setFamilyOffer] = useState<{ app: string; house?: string | null; person?: string | null }>();
  const [typing, setTyping] = useState(false);
  const [askName, setAskName] = useState<{ house: string; resolve: (name: string | undefined) => void }>();
  useEffect(() => {
    if (info?.server || isIos() || !syncAvailable()) return;
    let live = true;
    void RestockNative.connectFamily()
      .then((f) => live && f.app && setFamilyOffer({ app: f.app, house: f.house, person: f.person }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [info?.server]);

  // 0.15.0: a code scanned on the first screen (Join a home server) is used straight away, once.
  // 0.18.3: once for the whole app (the screen can open twice), not once per screen.
  useEffect(() => {
    if (!scanned || USED_CODES.has(scanned) || !info) return;
    USED_CODES.add(scanned);
    void joinWith(scanned);
    // Once, when the server's details arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanned, info]);

  async function joinWith(code: string, opts: { connect?: boolean; confirmed?: boolean } = {}) {
    const out = { code };
    const where = serverCodeAddresses(out.code);
    // 0.15.0: a 0.9.3-style server's code: that server needs updating first.
    if (serverCodeVersion(out.code) === 2) return setError('That code is from an older Restock server. Update the server to this version first, then make a new code on its Add a phone page.');
    let check: ServerCodeCheck;
    try {
      setWorking('Checking the code…');
      check = await RestockNative.syncCheckServer({ code: out.code });
    } catch (e) {
      setError(errText(e));
      return;
    } finally {
      setWorking(undefined);
    }
    // 0.20.3: a server from before 0.20.0 isn't joined (as it turns away phones that old).
    if (check.version && appTooOld(check.version)) return setError(oldServerWords(check.version));
    const at = where[0] ?? 'your server';
    // 1.2.0: Plenty Connect or a Restock server: the same joining, named for what it is
    if (check.host) keepHost({ host: check.host });
    const kind = check.host === 'connect' ? 'Plenty Connect' : 'server';
    if (check.inHousehold && check.sameHouse) {
      return run('Connecting to your server…', async () => {
        setInfo(await RestockNative.syncJoinHouse());
        nav.toast('Connected to your server');
      });
    }
    if (check.inHousehold) return setChoice({ check, code: out.code, where: at, connect: !!opts.connect });
    // 1.3.0: already asked (joining Plenty Connect said who and where)
    if (opts.confirmed) return join3(out.code, 'join', !!opts.connect);
    const sure = await confirmAction(`Join ${check.house ? `${check.house}'s ${kind}` : `the ${kind} at ${at}`}?`, {
      detail:
        (where[1] ? `Away from home: ${where[1]}. ` : '') +
        `This phone joins the ${kind === 'server' ? "server's" : "Plenty Connect's"} house. Next you pick what it shares; until then only groceries. Only join a ${kind === 'server' ? 'server' : 'Plenty Connect'} you or your household run.`,
      action: 'Join',
      danger: false,
    });
    if (sure) await join3(out.code, 'join');
  }

  const connectHouse = () =>
    run('Connecting to your server…', async () => {
      setInfo(await RestockNative.syncJoinHouse());
      void askHost();
      nav.toast('Connected to your server');
    });

  const v3 = !!info?.server && info.serverApi === 3;
  // 1.2.0: the joined server's kind, or (not joined yet) the one picked on the Sync server page
  const connect = info?.server ? lastHost()?.host === 'connect' : want === 'connect';
  return (
    <div className="screen">
      <TopBar title={joined ? 'Join your server' : v3 ? serverName(info) : HOST_NAME[connect ? 'connect' : 'restock']} />
      <PageHero
        icon="server"
        tone={connect ? 'green' : 'slate'}
        lead={joined ? 'Join your server' : v3 ? serverName(info) : HOST_NAME[connect ? 'connect' : 'restock']}
        sub={
          connect
            ? 'Plenty Connect: your household’s own server for every Plenty app, with Restock inside it. It keeps your household in sync, at home and away.'
            : 'Your own Restock server: a computer at home that keeps your household in sync, at home and away.'
        }
      />

      {!syncAvailable() && <NotHereBanner title="The Restock server works in the Android app" />}

      {info?.notice === 'server-removed' && (
        <div className="banner amber" role="status">
          <strong>This phone was taken off your server</strong>
          <span style={{ fontSize: 13 }}>It kept everything it had. To come back, scan a new code from the server's Add a phone page.</span>
          <button className="btn small" style={{ alignSelf: 'flex-start' }} onClick={() => void RestockNative.syncDismissNotice().then(() => syncInfo().then(setInfo))}>
            OK
          </button>
        </div>
      )}

      {offer && (
        <RestoreOfferSheet
          offer={offer.offer}
          onDone={() => {
            const next = offer.next;
            setOffer(undefined);
            void syncInfo().then(setInfo);
            next();
          }}
        />
      )}

      {info && joined && (
        <JoinedPage
          joined={joined}
          info={info}
          onDone={(i, msg) => {
            setJoined(undefined);
            setInfo(i);
            nav.toast(msg);
          }}
        />
      )}

      {info && !joined && v3 && <HouseCard info={info} onInfo={setInfo} />}

      {info && !joined && info.server && !v3 && (
        <>
          <ServerCard info={info} busy={false} onInfo={setInfo} />
        </>
      )}

      {info && !joined && !info.server && (
        <>
          {info.serverOffer && (
            <div className="banner green" role="status" style={{ gap: 8 }}>
              <strong>Your household now lives on {info.household ? `${info.household}'s` : 'its'} server</strong>
              <span style={{ fontSize: 13 }}>Connect this phone? It keeps sharing what it shares now, and syncs at home and away.</span>
              <button className="btn small primary" style={{ alignSelf: 'flex-start' }} disabled={!!working} onClick={() => void connectHouse()}>
                Connect this phone
              </button>
            </div>
          )}
          {connect ? (
            <>
              {/* 1.3.0 (Android): another Plenty app here is joined: Restock joins through it, as the same person */}
              {familyOffer && (
                <div className="card" style={{ gap: 8 }}>
                  <strong style={{ fontSize: 17 }}>Use Plenty Connect?</strong>
                  <span className="small">
                    {familyOffer.person ? `${familyOffer.person}, this phone is on ` : 'This phone is on '}
                    {familyOffer.house ? `${familyOffer.house}'s Plenty Connect` : 'Plenty Connect'}. Restock joins it too, as you, with no QR code.
                  </span>
                  <button className="btn primary" disabled={!!working} onClick={() => void joinConnect({ pkg: familyOffer.app })}>
                    {/* 1.4.0: "Join Home as Declan", as the handover has it */}
                    {familyOffer.house ? `Join ${familyOffer.house}${familyOffer.person ? ` as ${familyOffer.person}` : ''}` : 'Use Plenty Connect'}
                  </button>
                </div>
              )}
              <div className="card" style={{ gap: 8 }}>
                {/* 1.4.0: with another Plenty app joined, scanning is the second choice */}
                {!familyOffer && (
                  <span className="eyebrow" style={{ margin: 0 }}>
                    Recommended
                  </span>
                )}
                <strong style={{ fontSize: 17 }}>{familyOffer ? 'Use a QR code instead' : 'Join Plenty Connect'}</strong>
                <span className="small">
                  One server for Restock and every Plenty app. Phones join it, and it syncs around the clock, at home and away.{' '}
                  <More title="Plenty Connect">
                    <p>
                      Plenty Connect runs Restock&rsquo;s own server inside it, so Restock does everything here that it does with a Restock server: sync, Home
                      Assistant and each phone&rsquo;s backup. It needs Plenty Connect {CONNECT_FROM} or newer, with Restock turned on. Everything between this
                      {' '}{deviceWord()} and the server is encrypted, even at home. Still no account, and the makers of Restock never see any of it.
                    </p>
                  </More>
                </span>
                <button className={`btn${familyOffer ? '' : ' primary'}`} disabled={!syncAvailable() || !!working} onClick={() => void scanConnect()}>
                  <Icon name="scan" size={18} /> Scan the QR code
                </button>
                <button className="btn" disabled={!syncAvailable() || !!working} onClick={() => setTyping(true)}>
                  Type the address and code
                </button>
                <span className="small">
                  <Brief title="Getting a code">
                    An admin makes one on Plenty Connect&rsquo;s page or in the Plenty Connect app: Add a phone. Each code works once. (A code from
                    Plenty Connect&rsquo;s Restock page, Add a phone, still works too.)
                  </Brief>
                </span>
              </div>
            </>
          ) : (
          <div className="card" style={{ gap: 8 }}>
            {/* 0.13.2: not "Recommended" any more: it's for households that run a server */}
            <span className="eyebrow" style={{ margin: 0 }}>
              If you run one
            </span>
            <strong style={{ fontSize: 17 }}>Your Restock server</strong>
            <span className="small">Your server is the house: phones join it. It syncs around the clock, at home and away.{' '}<More title="A Restock server"><p>Your server is the house: phones join it. It syncs around the clock, at home and away, keeps a year of prices and receipts (you choose how
              long on its page), and can keep each phone's backup. It runs on a NAS, mini PC, Raspberry Pi or Home Assistant. Still no account, and the makers of Restock never see any of it.</p></More></span>
            <button className="btn primary" disabled={!syncAvailable() || !!working} onClick={() => void scan()}>
              <Icon name="scan" size={18} /> Scan the code from your server's Add a phone page
            </button>
            <span className="small"><Brief title="Getting a code">On a computer, open your server's page, sign in and choose Add a phone. Each code works once, for 10 minutes.</Brief></span>
          </div>
          )}
          {/* 0.14.0: the server is another copy, never the only one. */}
          <div className="card" style={{ gap: 6 }}>
            <strong>Your data stays on this {deviceWord()} too</strong>
            <span className="small">The server is one more copy, not the only one.{' '}<More title="Your data stays here"><p>The server is one more copy, not the only one. Your pantry, lists, cards and settings stay here in full, with as much price history as
              "Keep price history for" says (8 weeks unless you change it). Leaving the server, or being taken off it, deletes nothing here: you can
              still export it, import it or send it to another phone.</p></More></span>
          </div>
          <div className="card" style={{ gap: 6 }}>
            <strong>Don't have a server yet?</strong>
            {connect ? (
              <span className="small">
                Plenty Connect runs on a NAS or home server with Docker:{' '}
                <a href="https://github.com/plentysoftware/plenty-connect" target="_blank" rel="noreferrer">
                  how to set up Plenty Connect
                </a>
                .
              </span>
            ) : (
              <span className="small">
                One <code>docker run</code> command sets it up on a NAS or home server, or install it as an app in Home Assistant:{' '}
                <a href="https://github.com/plentysoftware/restock-server" target="_blank" rel="noreferrer">
                  how to set up a Restock server
                </a>
                .
              </span>
            )}
          </div>
        </>
      )}

      {working && (
        <div role="status" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="small">{working}</span>
          <LoadingBar seconds={10} />
        </div>
      )}
      {error && (
        <div className="banner amber" role="alert">
          {error}
        </div>
      )}

      {p?.server && p.suggestLocal && !joined && <SuggestLocalBackup text={suggestLocalText(p)} />}

      <SaveBar onlyWhenChanged />
      {typing && (
        <TypeCodeSheet
          onClose={() => setTyping(false)}
          onJoin={(address, code) => {
            setTyping(false);
            void joinConnect({ address, code });
          }}
        />
      )}
      {askName && (
        <NameSheet
          house={askName.house}
          onDone={(name) => {
            askName.resolve(name);
            setAskName(undefined);
          }}
        />
      )}
      {choice && (
        <HouseChoiceSheet
          choice={choice}
          onClose={() => setChoice(undefined)}
          onPick={(how) => {
            const c = choice;
            setChoice(undefined);
            void join3(c.code, how, !!c.connect);
          }}
        />
      )}
    </div>
  );
}
