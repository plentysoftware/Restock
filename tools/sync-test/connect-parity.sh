#!/bin/bash
# 1.3.0: joining Plenty Connect, Android (ConnectJoin.java) and iPhone (src/lib/connectJoin.ts), against a real
# Plenty Connect checkout (one that answers Restock's join with a Restock code). Needs Java 17+ and org.json.
# Run from the repo root:  PLENTY_CONNECT=~/plenty-connect ORGJSON=~/json.jar bash tools/sync-test/connect-parity.sh

set -e
cd "$(dirname "$0")/../.."
: "${PLENTY_CONNECT:?Set PLENTY_CONNECT to a plenty-connect checkout}"
: "${ORGJSON:?Set ORGJSON to the org.json jar (https://github.com/stleary/JSON-java)}"
J=android/app/src/main/java/org/plentysoftware/restock
O=$(mktemp -d)
pids=()
trap 'kill ${pids[@]} 2>/dev/null; rm -rf "$O"' EXIT
node --disable-warning=ExperimentalWarning tools/sync-test/connect/start-connect.mjs on > "$O/on.json" & pids+=($!)
node --disable-warning=ExperimentalWarning tools/sync-test/connect/start-connect.mjs off > "$O/off.json" & pids+=($!)
for i in $(seq 1 40); do [ -s "$O/on.json" ] && [ -s "$O/off.json" ] && break; sleep 0.5; done
javac -nowarn -d "$O/classes" -cp "$ORGJSON" -sourcepath android/app/src/main/java tools/sync-test/org/plentysoftware/restock/TestDb.java tools/sync-test/org/plentysoftware/restock/ConnectJoinTest130.java $J/ConnectJoin.java $J/SyncEngine.java $J/SyncHousehold.java $J/SyncWire.java $J/SyncFolder.java $J/SyncDav.java $J/Shops.java $J/Net.java
link() { python3 -c "import json,sys;print(json.load(open(sys.argv[1]))[int(sys.argv[2])])" "$1" "$2"; }
java -cp "$O/classes:$ORGJSON" org.plentysoftware.restock.ConnectJoinTest130 "$(link "$O/on.json" 0)" restock
java -cp "$O/classes:$ORGJSON" org.plentysoftware.restock.ConnectJoinTest130 "$(link "$O/on.json" 1)" badkey
java -cp "$O/classes:$ORGJSON" org.plentysoftware.restock.ConnectJoinTest130 "$(link "$O/off.json" 0)" off
CONNECT_ON="$(cat "$O/on.json")" CONNECT_OFF="$(cat "$O/off.json")" npx vitest run --config tools/sync-test/vitest.config.ts tools/sync-test/connect/real.test.ts
