#!/usr/bin/env bash
# Roda no servidor. Troca a versão no ar pela que está em $BASE/nova e volta à
# anterior se a nova não responder. Os dados ficam em $BASE/data, fora das versões.
set -euo pipefail

BASE="${BASE:-/root/calcescala}"
PORT="${PORT:-3007}"
TEST_PORT="${TEST_PORT:-3907}"

responde() {
  for _ in $(seq 1 20); do
    if curl -fsS "http://127.0.0.1:$1/api/health" >/dev/null 2>&1; then return 0; fi
    sleep 0.5
  done
  return 1
}

iniciar() {
  DATA_DIR="$BASE/data" STATIC_DIR="$BASE/atual/dist" PORT="$PORT" NODE_ENV=production \
    pm2 start "$BASE/atual/server.mjs" --name calcescala --interpreter "$BASE/atual/node"
}

echo "Testando a versão nova com um banco vazio, sem tocar na que está no ar"
chmod +x "$BASE/nova/node"
TEST_DATA="$(mktemp -d)"
DATA_DIR="$TEST_DATA" STATIC_DIR="$BASE/nova/dist" PORT="$TEST_PORT" NODE_ENV=production \
  "$BASE/nova/node" "$BASE/nova/server.mjs" >"$TEST_DATA/log" 2>&1 &
TEST_PID=$!
if ! responde "$TEST_PORT"; then
  cat "$TEST_DATA/log"
  kill "$TEST_PID" 2>/dev/null || true
  rm -rf "$TEST_DATA"
  echo "A versão nova não iniciou. A que está no ar não foi alterada."
  exit 1
fi
kill "$TEST_PID"
wait "$TEST_PID" 2>/dev/null || true
rm -rf "$TEST_DATA"

echo "Trocando a versão"
pm2 delete calcescala >/dev/null 2>&1 || true
if [ -f "$BASE/data/calcescala.db" ]; then
  # Com o sistema parado, a cópia do banco e do WAL é íntegra.
  mkdir -p "$BASE/data/antes-da-publicacao"
  rm -f "$BASE/data/antes-da-publicacao/"*
  cp -p "$BASE/data/calcescala.db"* "$BASE/data/antes-da-publicacao/"
fi
rm -rf "$BASE/anterior"
if [ -d "$BASE/atual" ]; then mv "$BASE/atual" "$BASE/anterior"; fi
mv "$BASE/nova" "$BASE/atual"
iniciar

if ! responde "$PORT"; then
  pm2 logs calcescala --lines 40 --nostream || true
  echo "A versão nova não respondeu. Voltando à anterior."
  pm2 delete calcescala >/dev/null 2>&1 || true
  rm -rf "$BASE/com-falha"
  mv "$BASE/atual" "$BASE/com-falha"
  if [ -d "$BASE/anterior" ]; then
    mv "$BASE/anterior" "$BASE/atual"
    iniciar
  elif [ -d "$BASE/dist" ]; then
    # Primeira publicação com servidor: volta ao site antigo, só de arquivos.
    pm2 start serve --name calcescala -- -s "$BASE/dist" -l "$PORT"
  fi
  pm2 save
  exit 1
fi

pm2 save
echo "Publicação concluída em $(date)"
