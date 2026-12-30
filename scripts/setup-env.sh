#!/bin/sh
# Run from a fresh Sprig checkout. Build the file privately, then link it
# into place without ever replacing an existing .env or printing its secrets.
set -eu
umask 077
if [ -e .env ] || [ -L .env ]; then
  echo "An .env already exists. Keep it and compare it with .env.example." >&2
  exit 1
fi
test -r .env.example || { echo "Run from the Sprig checkout." >&2; exit 1; }
command -v openssl >/dev/null || { echo "Install OpenSSL or fill .env.example manually." >&2; exit 1; }

key=$(openssl rand -base64 32)
shared=$(openssl rand -hex 32)
password=$(openssl rand -hex 24)
temp=$(mktemp .env.init.XXXXXXXX)
trap 'rm -f "$temp"' EXIT
trap 'exit 1' HUP INT TERM
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in
    APP_ENCRYPTION_KEY=*) line="APP_ENCRYPTION_KEY=$key" ;;
    PLANTS_SHARED_SECRET=*) line="PLANTS_SHARED_SECRET=$shared" ;;
    POSTGRES_PASSWORD=*) line="POSTGRES_PASSWORD=$password" ;;
    DATABASE_URL=*) line="DATABASE_URL=postgres://plants:$password@db:5432/plants" ;;
  esac
  printf '%s\n' "$line"
done < .env.example > "$temp"
ln "$temp" .env
echo "Created .env for a new single-user Compose garden. Keep a private copy."
