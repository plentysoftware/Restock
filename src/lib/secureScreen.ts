import { useEffect } from 'react';
import { RestockNative } from './sql/native';
import { isNative } from '../stores/http';
import { isIos } from './platform';

// 1.4.0: the Plenty Software Standard §12: screens with card numbers, PINs and barcodes are kept out of screenshots,
// screen recordings and the recent-apps preview (Android's FLAG_SECURE). Counted, so two open at once (Cards, and a
// card's barcode over it) both have to close before it lifts. iPhone: nothing to do here.
let open = 0;
const set = (on: boolean) => {
  if (!isNative() || isIos()) return;
  void RestockNative.setSecure({ on }).catch(() => undefined);
};

export function useSecureScreen(on = true): void {
  useEffect(() => {
    if (!on) return;
    if (open++ === 0) set(true);
    return () => {
      if (--open === 0) set(false);
    };
  }, [on]);
}
