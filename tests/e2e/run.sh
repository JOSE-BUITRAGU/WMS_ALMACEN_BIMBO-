#!/usr/bin/env bash
# Levanta una instancia PocketBase 0.22 efímera (pb_data temporal), aplica las
# migraciones del repo, crea un superuser y ejecuta la suite e2e (wms_e2e.mjs).
# Uso local:  bash tests/e2e/run.sh
# En CI:      idem (descarga el binario si no está).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
BACKEND="$REPO_ROOT/backend"
readonly PB_VERSION="0.22.47"
readonly PB_LINUX_AMD64_SHA256="a2099ec2b79842549656d696d6684cc49f7cc3dca83a4fe5b18c2c2fd817b172"
PORT="${PORT:-8090}"
PB_URL="http://127.0.0.1:${PORT}"
export SU_EMAIL="${SU_EMAIL:-superuser@test.local}"
export SU_PASS="${SU_PASS:-Test1234!}"

cd "$BACKEND"

# Temporales fuera del repo; el trap también cubre fallos de descarga/hash.
TMP_ROOT="$(mktemp -d)"
DATA_DIR="$TMP_ROOT/pb_data"
PB_ZIP="$TMP_ROOT/pocketbase.zip"
PB_PID=""
cleanup() {
  [ -n "$PB_PID" ] && kill "$PB_PID" >/dev/null 2>&1 || true
  rm -rf "$TMP_ROOT" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# 1. Binario (descarga si falta o no coincide, sólo Linux x86_64).
CURRENT_VERSION="$(./pocketbase --version 2>/dev/null || true)"
if [ ! -x ./pocketbase ] || [[ "$CURRENT_VERSION" != *"$PB_VERSION"* ]]; then
  echo "Descargando PocketBase ${PB_VERSION}..."
  curl --fail --show-error --silent --location -o "$PB_ZIP" \
    "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_amd64.zip"
  printf '%s  %s\n' "$PB_LINUX_AMD64_SHA256" "$PB_ZIP" | sha256sum --check --status
  unzip -o "$PB_ZIP" pocketbase -d "$TMP_ROOT" >/dev/null
  install -m 0755 "$TMP_ROOT/pocketbase" "$BACKEND/pocketbase"
fi

# 2. Directorio de datos temporal (fuera del repo, se borra al salir).
mkdir -p "$DATA_DIR"

# 3. Migraciones + superuser. migrationsDir/hooksDir se pasan explícitos porque
#    al relocalizar pb_data con --dir, PocketBase los resolvería junto al data
#    dir temporal y no encontraría los del repo.
./pocketbase --dir "$DATA_DIR" --migrationsDir "$BACKEND/pb_migrations" migrate up
./pocketbase --dir "$DATA_DIR" admin create "$SU_EMAIL" "$SU_PASS" >/dev/null 2>&1 || true

# 4. Servir en segundo plano.
./pocketbase --dir "$DATA_DIR" --migrationsDir "$BACKEND/pb_migrations" --hooksDir "$BACKEND/pb_hooks" \
  serve --http "127.0.0.1:${PORT}" >"$DATA_DIR/serve.log" 2>&1 &
PB_PID=$!

# 5. Esperar health.
for _ in $(seq 1 40); do
  if curl -sf "${PB_URL}/api/health" >/dev/null 2>&1; then break; fi
  sleep 0.5
done
if ! curl -sf "${PB_URL}/api/health" >/dev/null 2>&1; then
  echo "PocketBase no respondió en ${PB_URL}"; tail -20 "$DATA_DIR/serve.log" || true; exit 2
fi

# 6. Ejecutar suite e2e.
PB_URL="$PB_URL" node "$SCRIPT_DIR/wms_e2e.mjs"
