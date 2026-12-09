#!/bin/bash
# 1.3.0: Deals.java's last-week specials rule (sale week, Aldi's 7 days, the shop's state) against the same
# cases src/lib/staleSpecials.test.ts checks. Needs Java 17+. Run from the repo root: bash tools/sync-test/stale-parity.sh

set -e
cd "$(dirname "$0")/../.."
npx vitest run src/lib/staleSpecials.test.ts >/dev/null
J=android/app/src/main/java/org/plentysoftware/restock
O=$(mktemp -d)
trap 'rm -rf "$O"' EXIT
javac -nowarn -d "$O" tools/sync-test/org/plentysoftware/restock/StaleTest130.java $J/Deals.java
java -cp "$O" org.plentysoftware.restock.StaleTest130
