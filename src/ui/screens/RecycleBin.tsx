// 1.4.0: Settings → Recycle bin (lib/bin.ts). What was deleted on this phone in the last 30 days: Put back, one at a
// time or all together, or Empty bin to let it all go now.

import { useState } from 'react';
import { BIN_DAYS, BIN_WHERE, binEntries, daysLeft, emptyBin, putBack, type BinEntry } from '../../lib/bin';
import { confirmAction } from '../../lib/confirm';
import { useLive } from '../../lib/useLive';
import { Icon } from '../components';
import { useNav } from '../nav';
import { deviceWord } from '../../lib/platform';

const TILE: Record<BinEntry['kind'], [string, string]> = {
  item: ['pantry', 'green'],
  list: ['list', 'green'],
  card: ['card', 'blue'],
  giftcard: ['card', 'blue'],
  receipt: ['receipt', 'teal'],
  category: ['tag', 'amber'],
};

export function RecycleBin() {
  const nav = useNav();
  const [busy, setBusy] = useState<string>();
  const list = useLive(() => binEntries(), [busy]);

  const back = async (e: BinEntry) => {
    setBusy(e.id);
    try {
      const r = await putBack(e.id);
      nav.toast(r ? `Put back: ${e.name}` : 'That’s already gone from the bin');
    } finally {
      setBusy(undefined);
    }
  };
  const backAll = async () => {
    if (!list?.length) return;
    setBusy('all');
    try {
      for (const e of [...list].reverse()) await putBack(e.id);
      nav.toast(`Put back ${list.length} thing${list.length === 1 ? '' : 's'}`);
    } finally {
      setBusy(undefined);
    }
  };
  const empty = async () => {
    if (!list?.length) return;
    const ok = await confirmAction('Empty the recycle bin?', {
      detail: `${list.length === 1 ? 'The one thing' : `All ${list.length} things`} in it go for good, receipts’ photos too. This can’t be undone.`,
      action: 'Empty bin',
    });
    if (!ok) return;
    setBusy('empty');
    try {
      const n = await emptyBin();
      nav.toast(`Emptied the recycle bin (${n})`);
    } finally {
      setBusy(undefined);
    }
  };

  if (!list) return null;
  return (
    <>
      <div className="eyebrow" id="s-bin" data-search="recycle bin deleted put back restore trash">
        In the bin
      </div>
      {list.length === 0 ? (
        <div className="card">
          <span className="small">Nothing here. When you delete something, it waits here for {BIN_DAYS} days in case you want it back.</span>
        </div>
      ) : (
        <>
          <div className="card flush">
            {list.map((e) => (
              <div key={e.id} className="row bin-row">
                <span className="row-tile" data-tone={TILE[e.kind][1]} aria-hidden="true">
                  <Icon name={TILE[e.kind][0]} size={20} />
                </span>
                <span className="grow">
                  <span className="title">{e.name}</span>
                  <span className="small">
                    {BIN_WHERE[e.kind]} · {daysLeft(e)} day{daysLeft(e) === 1 ? '' : 's'} left
                  </span>
                </span>
                <button className="btn small" disabled={!!busy} onClick={() => void back(e)} aria-label={`Put back ${e.name}`}>
                  <Icon name="refresh" size={16} />
                  {busy === e.id ? 'Putting back…' : 'Put back'}
                </button>
              </div>
            ))}
          </div>
          <div className="bin-actions">
            <button className="btn" disabled={!!busy} onClick={() => void backAll()}>
              <Icon name="refresh" size={18} />
              {busy === 'all' ? 'Putting back…' : 'Put all back'}
            </button>
            <button className="btn danger" disabled={!!busy} onClick={() => void empty()}>
              <Icon name="trash" size={18} />
              Empty bin
            </button>
          </div>
        </>
      )}
      <p className="small group-note">Only what’s deleted on this {deviceWord()} waits here. Put back brings it back on your household’s other phones too.</p>
    </>
  );
}
