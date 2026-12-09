// 1.2.0: Send feedback is an email to Plenty Software or a GitHub issue; Restock sends nothing itself.
import { describe, expect, it } from 'vitest';
import { version } from '../../package.json';
import { addedLines, deviceText, GITHUB_ISSUES, mailLink, SUPPORT_EMAIL } from './feedback';

const PIXEL = 'Mozilla/5.0 (Linux; Android 15; Pixel 6a Build/AP4A.250105.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

describe('Send feedback', () => {
  it('goes to the support address and the GitHub issues page', () => {
    expect(SUPPORT_EMAIL).toBe('support@plentysoftware.org');
    expect(GITHUB_ISSUES).toBe('https://github.com/plentysoftware/Restock/issues/new/choose');
  });
  it('names the device from what the browser says', () => {
    expect(deviceText(PIXEL)).toBe('Android 15, Pixel 6a');
    expect(deviceText(IPHONE)).toBe('iPhone, iOS 18.1');
    expect(deviceText('Mozilla/5.0 (Linux; Android 14; wv)')).toBe('Android 14');
    expect(deviceText('')).toBe('A web browser');
  });
  it('adds nothing unless the box is ticked, and then only the version and device', () => {
    const plain = mailLink(false, PIXEL);
    expect(plain).toBe(`mailto:support@plentysoftware.org?subject=${encodeURIComponent('Restock feedback')}`);
    expect(plain).not.toContain('body=');
    const withDevice = decodeURIComponent(mailLink(true, PIXEL));
    expect(withDevice).toContain(`Restock ${version}`);
    expect(withDevice).toContain('Android 15, Pixel 6a');
    expect(addedLines(PIXEL)).toEqual([`Restock ${version}`, 'Android 15, Pixel 6a']);
  });
});
