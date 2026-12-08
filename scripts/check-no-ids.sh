#!/bin/sh
# The package is public. Fail if anything shipped (dist/, README) carries a
# GUID other than the all-zero placeholder (a tenant or client id), or an IP
# address or range (v4 or v6, host or CIDR) outside the documentation ranges
# (RFC 5737, RFC 3849).
set -eu

found=0

guids=$(grep -rEoh '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}' dist README.md 2>/dev/null \
  | grep -v '^00000000-0000-0000-0000-0000000000[0-9]\{2\}$' || true)
if [ -n "$guids" ]; then
  echo "FAIL: GUID-like ids in shipped files (tenant/client ids must never be published):"
  echo "$guids" | sort -u
  found=1
fi

# Any IPv4 literal, bare host or range, outside the documentation ranges (and loopback/any).
ipv4=$(grep -rEoh '\b[0-9]{1,3}(\.[0-9]{1,3}){3}(/[0-9]{1,2})?\b' dist README.md 2>/dev/null \
  | grep -Ev '^(192\.0\.2|198\.51\.100|203\.0\.113)\.|^127\.0\.0\.1$|^0\.0\.0\.0$' || true)
if [ -n "$ipv4" ]; then
  echo "FAIL: IPv4 addresses in shipped files (use RFC 5737 documentation ranges only):"
  echo "$ipv4" | sort -u
  found=1
fi

# Any IPv6 literal with a hex group before "::" or 3+ groups, outside 2001:db8::/32 (RFC 3849).
ipv6=$(grep -rEoh '\b[0-9a-fA-F]{1,4}(:[0-9a-fA-F]{1,4}){2,7}(::[0-9a-fA-F:]*)?(/[0-9]{1,3})?|\b[0-9a-fA-F]{1,4}(:[0-9a-fA-F]{1,4})*::([0-9a-fA-F]{1,4}(:[0-9a-fA-F]{1,4})*)?(/[0-9]{1,3})?' dist README.md 2>/dev/null \
  | grep -Eiv '^2001:0?db8(:|$)' | grep -Ev '^[0-9]{1,2}:[0-9]{2}(:[0-9]{2})?$' || true)
if [ -n "$ipv6" ]; then
  echo "FAIL: IPv6 addresses in shipped files (use 2001:db8::/32 documentation ranges only):"
  echo "$ipv6" | sort -u
  found=1
fi

if [ "$found" -eq 0 ]; then
  echo "ok: no tenant/client ids or real IP ranges in dist/ or README.md"
fi
exit "$found"
