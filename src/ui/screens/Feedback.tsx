import { useState } from 'react';
import { addedLines, GITHUB_ISSUES, mailLink, SUPPORT_EMAIL } from '../../lib/feedback';
import { Icon, PageHero, TopBar } from '../components';

// 1.2.0: Settings → Send feedback, the same two choices as every Plenty app (PLENTY-STANDARD §7): email Plenty Software
// from your own email app, or report it on GitHub. Restock itself sends nothing.

export function FeedbackScreen() {
  const [withDevice, setWithDevice] = useState(false);
  return (
    <div className="screen">
      <TopBar title="Send feedback" />
      <PageHero icon="pencil" tone="teal" lead="Send feedback" sub="Tell us what you think. Good or bad, it helps make Restock better." />

      <div className="card flush">
        <a className="row" href={mailLink(withDevice)}>
          <span className="row-tile" data-tone="teal" aria-hidden="true">
            <Icon name="pencil" size={20} />
          </span>
          <span className="grow">
            <span className="title">Email Plenty Software</span>
            <span className="small">{SUPPORT_EMAIL}, from your own email app</span>
          </span>
          <Icon name="external" size={18} />
        </a>
        <a className="row" href={GITHUB_ISSUES} target="_blank" rel="noreferrer">
          <span className="row-tile" data-tone="slate" aria-hidden="true">
            <Icon name="bug" size={20} />
          </span>
          <span className="grow">
            <span className="title">Report on GitHub</span>
            <span className="small">A public issue on Restock&rsquo;s GitHub page</span>
          </span>
          <Icon name="external" size={18} />
        </a>
      </div>

      <div className="card flush">
        <label className="check">
          <input type="checkbox" className="switch" checked={withDevice} onChange={(e) => setWithDevice(e.target.checked)} />
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <span className="title" style={{ fontSize: 15 }}>
              Add Restock&rsquo;s version and device to the email
            </span>
            <span className="small">{withDevice ? `Adds: ${addedLines().join(' · ')}` : 'Off · nothing is added. It helps when something isn’t working.'}</span>
          </span>
        </label>
      </div>

      <p className="small group-note">Restock doesn&rsquo;t send anything itself: you see the whole email before it goes. Nothing about your pantry, lists, cards or shops is ever added.</p>
    </div>
  );
}
