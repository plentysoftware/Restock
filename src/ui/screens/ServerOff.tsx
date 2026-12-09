// 1.4.0: a server this phone doesn't use, explained where it's tapped (it used to jump to the other one's page).
// Restock syncs with Plenty Connect or a Restock server, never both: the one that's off says why, and one button
// goes to the one that's on (where Leave is).

import { Icon, PageHero, TopBar } from '../components';
import { useNav } from '../nav';

export function ServerOffScreen({ kind }: { kind: 'connect' | 'restock' }) {
  const nav = useNav();
  const connect = kind === 'connect';
  const title = connect ? 'Plenty Connect' : 'Restock server';
  return (
    <div className="screen">
      <TopBar title={title} />
      <PageHero icon="server" tone={connect ? 'green' : 'slate'} lead={title} sub="Turned off on this phone." />
      <div className="card" style={{ gap: 10 }}>
        <p style={{ margin: 0 }}>
          <strong>Turned off.</strong>{' '}
          {connect ? 'This phone syncs with your Restock server.' : 'This phone syncs with Plenty Connect, which has Restock built in.'}
        </p>
        <p className="small" style={{ margin: 0 }}>
          {connect
            ? 'Restock can use Plenty Connect or a Restock server, not both at once. To use Plenty Connect instead, leave your Restock server first.'
            : 'Restock can use Plenty Connect or a Restock server, not both at once. To use your own Restock server instead, leave Plenty Connect first.'}
        </p>
        <button className="btn primary" onClick={() => nav.push({ name: 'restockServer' })}>
          <Icon name="server" size={18} />
          {connect ? 'Go to your Restock server' : 'Go to Plenty Connect'}
        </button>
      </div>
    </div>
  );
}
