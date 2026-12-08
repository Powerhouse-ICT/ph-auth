#!/bin/sh
# The package is public. Fail if anything shipped (dist/, README) carries a
# GUID other than the all-zero placeholder (a tenant or client id) or an IPv4
# CIDR range other than the documentation ranges (RFC 5737).
set -eu

found=0

guids=$(grep -rEoh '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}' dist README.md 2>/dev/null \
  | grep -v '^00000000-0000-0000-0000-0000000000[0-9]\{2\}$' || true)
if [ -n "$guids" ]; then
  echo "FAIL: GUID-like ids in shipped files (tenant/client ids must never be published):"
  echo "$guids" | sort -u
  found=1
fi

cidrs=$(grep -rEoh '\b[0-9]{1,3}(\.[0-9]{1,3}){3}/[0-9]{1,2}\b' dist README.md 2>/dev/null \
  | grep -Ev '^(192\.0\.2|198\.51\.100|203\.0\.113)\.' || true)
if [ -n "$cidrs" ]; then
  echo "FAIL: IPv4 ranges in shipped files (use RFC 5737 documentation ranges only):"
  echo "$cidrs" | sort -u
  found=1
fi

if [ "$found" -eq 0 ]; then
  echo "ok: no tenant/client ids or real IP ranges in dist/ or README.md"
fi
exit "$found"
