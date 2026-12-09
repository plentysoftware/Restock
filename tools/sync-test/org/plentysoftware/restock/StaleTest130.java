package org.plentysoftware.restock;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** 1.3.0: Deals.java's last-week specials rule against the same cases as src/lib/staleSpecials.test.ts. */
public class StaleTest130 {
    static int failed = 0;

    static long at(String s) {
        return OffsetDateTime.parse(s).toInstant().toEpochMilli();
    }

    static void check(String what, boolean ok) {
        System.out.println((ok ? "ok   " : "FAIL ") + what);
        if (!ok) failed++;
    }

    static Deals.Reading r(String date, double price, Double was, boolean special) {
        return new Deals.Reading(Instant.ofEpochMilli(at(date)).toString(), price, was, special, false);
    }

    public static void main(String[] args) {
        ZoneId bne = ZoneId.of("Australia/Brisbane");
        ZoneId syd = ZoneId.of("Australia/Sydney");
        long tueEvening = at("2026-12-08T20:00:00+10:00");
        long wed3 = at("2026-12-09T03:00:00+10:00");
        long wed5 = at("2026-12-09T05:00:00+10:00");
        check("before 4 am Wednesday, last week's counts", Deals.specialStillGood("coles", tueEvening, wed3, bne));
        check("after 4 am it doesn't", !Deals.specialStillGood("woolworths", tueEvening, wed5, bne));
        long found = at("2026-12-09T04:10:00+10:00");
        check("this week's counts to the next Wednesday 4 am", Deals.specialStillGood("woolworths", found, at("2026-12-16T03:59:00+10:00"), bne)
            && !Deals.specialStillGood("woolworths", found, at("2026-12-16T04:00:00+10:00"), bne));
        long sat = at("2026-12-05T08:00:00+10:00");
        check("Aldi: 7 days", Deals.specialStillGood("aldi", sat, at("2026-12-12T07:59:00+10:00"), bne)
            && !Deals.specialStillGood("aldi", sat, at("2026-12-12T08:01:00+10:00"), bne)
            && Deals.specialStillGood("aldi", tueEvening, wed5, bne));
        long now = at("2026-12-08T17:30:00Z");
        long tue = at("2026-12-08T09:00:00Z");
        check("daylight saving: the shop's state", !Deals.specialStillGood("woolworths", tue, now, syd) && Deals.specialStillGood("woolworths", tue, now, bne));
        check("week start in Sydney", Deals.specialsCountFrom("coles", at("2026-12-10T00:00:00Z"), syd) == at("2026-12-08T13:00:00Z"));
        check("other shops: no rule", Deals.specialsCountFrom("costco", wed5, bne) == null);
        check("zone from the area", Deals.zoneOfArea("Bohle Plains QLD 4817").equals(bne) && Deals.zoneOfArea("Kingston ACT 2604").equals(syd));

        Deals.Reading full = r("2026-11-25T04:00:00+10:00", 2.5, null, false);
        Deals.Reading old = r("2026-12-02T04:00:00+10:00", 1.5, 2.5, true);
        List<Deals.Reading> out = Deals.withoutStaleSpecials(Arrays.asList(full, old), "woolworths", wed5, bne);
        Deals.Reading last = out.get(out.size() - 1);
        check("last week's special becomes its full price", out.size() == 2 && last.price == 2.5 && !last.special && last.was == null);
        Deals.Reading noWas = r("2026-12-02T04:00:00+10:00", 1.5, null, true);
        check("no was price: the full price before it", Deals.withoutStaleSpecials(Arrays.asList(full, noWas), "coles", wed5, bne).get(1).price == 2.5);
        check("no full price known: left out", Deals.withoutStaleSpecials(new ArrayList<>(Arrays.asList(noWas)), "coles", wed5, bne).isEmpty());
        Deals.Reading fresh = r("2026-12-09T04:05:00+10:00", 1.5, 2.5, true);
        check("this week's left alone", Deals.withoutStaleSpecials(Arrays.asList(full, fresh), "woolworths", wed5, bne).get(1) == fresh);
        Deals.Reading oldFull = r("2026-10-01T04:00:00+10:00", 2.5, null, false);
        check("a full price is never dropped", Deals.withoutStaleSpecials(Arrays.asList(oldFull), "woolworths", wed5, bne).size() == 1);
        if (failed > 0) {
            System.out.println(failed + " failed");
            System.exit(1);
        }
        System.out.println("all passed");
    }
}
