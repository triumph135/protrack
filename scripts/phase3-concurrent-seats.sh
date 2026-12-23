#!/usr/bin/env bash
# Local-only. Two sessions try to take the last paid seat at the same time.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB_NAME="${PROTRACK_DB:-protrack}"
PSQL=(psql -v ON_ERROR_STOP=1 -d "${DB_NAME}")

if [[ "$(id -un)" == "postgres" ]]; then
  RUN=()
else
  RUN=(sudo -u postgres)
fi

cleanup() {
  "${RUN[@]}" "${PSQL[@]}" >/dev/null <<'SQL' || true
update public.billing_settings set enforcement_mode = 'off';
delete from public.user_invitations
where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5'
  and email in ('race-a@example.test', 'race-b@example.test');
SQL
}
trap cleanup EXIT

"${RUN[@]}" "${PSQL[@]}" >/dev/null <<'SQL'
update public.billing_settings set enforcement_mode = 'on';
delete from public.user_invitations
where tenant_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5'
  and email in ('race-a@example.test', 'race-b@example.test');
SQL

invite_sql() {
  local email="$1"
  cat <<SQL
begin;
insert into public.user_invitations (
  tenant_id, email, role, permissions, invited_by, invite_type, status, expires_at
) values (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
  '${email}',
  'entry',
  '{}'::jsonb,
  '11111111-1111-4111-8111-1111111111e1',
  'email',
  'pending',
  now() + interval '7 days'
);
select pg_sleep(0.4);
commit;
SQL
}

set +e
invite_sql 'race-a@example.test' | "${RUN[@]}" "${PSQL[@]}" >/tmp/phase3-race-a.txt 2>&1 &
pid_a=$!
invite_sql 'race-b@example.test' | "${RUN[@]}" "${PSQL[@]}" >/tmp/phase3-race-b.txt 2>&1 &
pid_b=$!
wait "$pid_a"
status_a=$?
wait "$pid_b"
status_b=$?
set -e

successes=0
[[ "$status_a" -eq 0 ]] && successes=$((successes + 1))
[[ "$status_b" -eq 0 ]] && successes=$((successes + 1))

reserved="$("${RUN[@]}" "${PSQL[@]}" -Atc "select public.billing_paid_seats_reserved('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5')")"
used="$("${RUN[@]}" "${PSQL[@]}" -Atc "select public.billing_paid_seats_used('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5')")"

if [[ "$successes" -ne 1 ]]; then
  echo "concurrent last-seat invites: expected exactly 1 success, got ${successes}"
  echo "--- race a (${status_a}) ---"
  cat /tmp/phase3-race-a.txt
  echo "--- race b (${status_b}) ---"
  cat /tmp/phase3-race-b.txt
  exit 1
fi

if [[ $((used + reserved)) -gt 6 ]]; then
  echo "concurrent last-seat invites: committed seats ${used}+${reserved} exceeded limit 6"
  exit 1
fi

echo "concurrent last-seat invites: PASS"
