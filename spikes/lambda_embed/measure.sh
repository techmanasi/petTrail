#!/usr/bin/env bash
# Invokes a Lambda N times in parallel and prints Lambda's REPORT line for each call,
# plus the handler's own timings. Parallel calls force new instances (cold starts / restores).
#
# Usage: bash measure.sh <function[:version-or-alias]> <payload.json> [parallel=1]
# Example:
#   bash measure.sh pettrail-embed-torch payload.json 1        # $LATEST, one call
#   bash measure.sh pettrail-embed-torch:live payload.json 5   # SnapStart alias, 5 restores
set -euo pipefail
FN="$1"; PAYLOAD="$2"; N="${3:-1}"
OUT="$(mktemp -d)"
for i in $(seq 1 "$N"); do
  aws lambda invoke --function-name "$FN" --log-type Tail \
    --cli-binary-format raw-in-base64-out --payload "fileb://$PAYLOAD" \
    "$OUT/resp$i.json" > "$OUT/meta$i.json" &
done
wait
for i in $(seq 1 "$N"); do
  python3 - "$OUT/meta$i.json" "$OUT/resp$i.json" <<'PY'
import base64, json, re, sys
meta = json.load(open(sys.argv[1]))
log = base64.b64decode(meta.get("LogResult", "")).decode(errors="replace")
report = next((l for l in log.splitlines() if l.startswith("REPORT")), "REPORT line not in tail")
fields = dict(re.findall(r"(Init Duration|Restore Duration|Billed Restore Duration|Duration|Billed Duration|Max Memory Used): ([\d.]+ \w+)", report))
resp = json.load(open(sys.argv[2]))
keep = {k: resp.get(k) for k in ("format", "first_request_on_instance", "restored_from_snapshot",
                                 "init_ms_in_this_process", "fetch_ms", "embed_ms", "dim")}
if "errorMessage" in resp:
    keep = {"error": resp["errorMessage"]}
print(json.dumps({**fields, **keep}))
PY
done
cp "$OUT/resp1.json" response.json
echo "first response saved to ./response.json (for parity_check.py --lambda-response)"
