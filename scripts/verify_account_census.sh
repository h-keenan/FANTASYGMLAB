#!/usr/bin/env bash
# Read-only check of the deployed Founder Analytics account census.
# Usage: FOUNDER_JWT=<your founder session access token> scripts/verify_account_census.sh [https://api.fantasygmlab.com]
# Prints aggregate counts only. Compare total_permanent with Supabase Dashboard > Authentication > Users
# (non-anonymous, excluding example.com / yawcompany.com / test-flagged accounts).
set -euo pipefail
BASE="${1:-https://api.fantasygmlab.com}"
curl -fsS -H "Authorization: Bearer ${FOUNDER_JWT:?set FOUNDER_JWT}" "$BASE/v1/founder/analytics?window=30d" |
  python3 -c 'import json,sys; r=json.load(sys.stdin)["report"]; print(json.dumps({"account_census":{k:v for k,v in r["account_census"].items() if k!="daily_history"},"auth_vs_events_reconciliation":r["auth_vs_events_reconciliation"]},indent=2))'
