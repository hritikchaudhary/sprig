#!/bin/sh
# Fresh installs only. An upgrade must retain the original keys and volumes.
set -eu
umask 077

stop() {
  echo "$1" >&2
  exit 1
}

[ "$#" -eq 0 ] && [ -r scripts/setup-env.sh ] && [ -r docker-compose.yml ] &&
  [ -r .env.example ] || stop "Run sh scripts/setup.sh from a fresh Sprig checkout."
if [ -e .env ] || [ -L .env ]; then
  stop ".env already exists. Keep it. See docs/operations.md for upgrades and retries."
fi

# Compose shell overrides take precedence over .env, even for DATABASE_URL.
# Don't let a fresh install use another service's configuration.
if env | grep -Eq '^(DATABASE_URL|POSTGRES_[A-Z_]+|COMPOSE_[A-Z_]+|SPRIG_[A-Z_]+|NEXT_PUBLIC_[A-Z_]+)='; then
  stop "Use a clean shell without DATABASE_URL, POSTGRES_*, COMPOSE_*, SPRIG_* or NEXT_PUBLIC_* overrides."
fi
for override in compose.yaml compose.yml docker-compose.yaml compose.override.y*ml docker-compose.override.y*ml; do
  if [ -e "$override" ] || [ -L "$override" ]; then
    stop "An extra Compose file is present. Use a fresh checkout or follow docs/operations.md."
  fi
done
command -v openssl >/dev/null || stop "Install OpenSSL and try again."
command -v docker >/dev/null || stop "Install Docker with the Compose plugin and try again."
socket=${DOCKER_HOST:-}
if [ -z "$socket" ] || [ -n "${DOCKER_CONTEXT:-}" ]; then
  socket=$(docker context inspect --format '{{(index .Endpoints "docker").Host}}') ||
    stop "Select a local Docker context and try again."
fi
case "$socket" in
  unix:///*|npipe:///*) ;;
  *) stop "Select a local Docker socket. Fresh setup will not run on a remote Docker host." ;;
esac
docker info >/dev/null || stop "Start Docker and try again."
docker buildx version >/dev/null || stop "Install the Docker Buildx plugin and try again."
docker compose version >/dev/null || stop "Install the Docker Compose plugin and try again."
docker compose up --help | grep -Eq -- '--wait([[:space:]]|$)' ||
  stop "Update the Docker Compose plugin to a version that supports up --wait."

suffix=$(openssl rand -hex 8)
project=sprig-$suffix
volumes=$(docker volume ls -q)
if printf '%s\n' "$volumes" | grep -Fx -e "$project-db" -e "$project-images" >/dev/null; then
  stop "A generated volume name is already in use. No changes made. Try again."
fi

# Prepare a complete private file before linking it into place. A simultaneous
# invocation cannot replace the winning configuration.
work=$(mktemp -d .env.init.XXXXXXXX)
trap 'rm -f "$work/.env" "$work/.env.example"; rmdir "$work"' EXIT
trap 'exit 1' HUP INT TERM
cp .env.example "$work/"
(cd "$work" && sh ../scripts/setup-env.sh) >/dev/null
cat >>"$work/.env" <<SETTINGS

# Keep these identifiers with the backup. They select this installation's data.
COMPOSE_PROJECT_NAME=$project
SPRIG_DB_VOLUME=$project-db
SPRIG_DATA_VOLUME=$project-images
SPRIG_DB_CONTAINER=$project-db
SPRIG_CONTAINER=$project-app
SPRIG_IMAGE=$project:local
SETTINGS

for volume in "$project-db" "$project-images"; do
  docker volume create "$volume" >/dev/null || stop "Could not create $volume. Check Docker storage and try again."
done
ln "$work/.env" .env || stop "Could not create .env. Check the checkout and keep any existing configuration."
echo "Created .env and two new volumes. Keep a private backup of .env."
echo "Building Sprig and starting PostgreSQL. The first build can take several minutes."
docker compose --file docker-compose.yml --env-file .env up -d --build --wait ||
  stop "Setup stopped. Keep .env and both volumes. Fix the error, then retry with docker compose up -d --build --wait."
echo "Open http://localhost:3010 in a browser on this computer. Single-user mode has no login."
