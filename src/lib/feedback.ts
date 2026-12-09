import { version } from '../../package.json';
import { isIos } from './platform';

// 1.2.0: Settings → Send feedback, as in every Plenty app (PLENTY-STANDARD §7): an email to Plenty Software from the
// person's own email app, or an issue on GitHub. Restock sends nothing itself (the inbox on restock-prices it used
// before is gone). A tick box adds Restock's version and the device, and shows exactly what it adds first.

export const SUPPORT_EMAIL = 'support@plentysoftware.org';
export const GITHUB_ISSUES = 'https://github.com/plentysoftware/Restock/issues/new/choose';

/** The device, from what the browser says about itself: "Android 15, Pixel 6a" or "iPhone, iOS 18.1". */
export function deviceText(ua: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): string {
  const android = /Android\s+([\d.]+)(?:;\s*([^;)]+))?/.exec(ua);
  if (android) {
    const model = (android[2] ?? '').replace(/\s+Build\/.*$/, '').trim();
    return model && !/^(wv|K|Linux|U)$/i.test(model) ? `Android ${android[1]}, ${model}` : `Android ${android[1]}`;
  }
  const ios = /(iPhone|iPad)[^)]*?OS\s+(\d+(?:_\d+)*)/.exec(ua);
  if (ios) return `${ios[1]}, iOS ${ios[2].replace(/_/g, '.')}`;
  if (/Macintosh/.test(ua) && isIos()) return 'iPad';
  return 'A web browser';
}

/** Exactly what the tick box adds to the email. */
export function addedLines(ua?: string): string[] {
  return [`Restock ${version}`, deviceText(ua)];
}

/** The mailto: link: the subject, and the added lines only if the person ticked the box. */
export function mailLink(withDevice: boolean, ua?: string): string {
  const body = withDevice ? `\n\n\n--\n${addedLines(ua).join('\n')}` : '';
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Restock feedback')}${body ? `&body=${encodeURIComponent(body)}` : ''}`;
}
