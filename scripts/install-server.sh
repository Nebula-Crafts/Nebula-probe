#!/usr/bin/env bash
set -euo pipefail

# Nebula-probe Server One-Click Installer (all configuration options can be skipped)
REPO="Nebula-Crafts/Nebula-probe"
INSTALL_DIR="${NEBULA_DIR:-/opt/nebula-probe}"
PORT="${PORT:-3000}"
DATA_DIR="${DATA_DIR:-./data}"
NON_INTERACTIVE=false
ACTION="install"

usage() {
  cat <<EOF
Usage: $0 [install|update|uninstall|logs] [options]
Options (all optional; omit to use defaults and auto-generated secrets):
  --dir <path>       Install directory (default: /opt/nebula-probe)
  --port <port>      Listen port (default: 3000)
  --data-dir <path>  SQLite data volume path (default: ./data)
  --yes              Skip interactive prompts
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    install|update|uninstall|logs) ACTION="$1"; shift ;;
    --dir) INSTALL_DIR="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --data-dir) DATA_DIR="$2"; shift 2 ;;
    --yes|-y) NON_INTERACTIVE=true; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage; exit 1 ;;
  esac
done

require_docker() {
  command -v docker >/dev/null 2>&1 || { echo "Docker is required. Install Docker first." >&2; exit 1; }
  docker compose version >/dev/null 2>&1 || { echo "Docker Compose v2 plugin is required." >&2; exit 1; }
}

rand_hex() {
  if command -v openssl >/dev/null 2>&1; then openssl rand -hex 32
  else head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

case "$ACTION" in
  uninstall)
    cd "$INSTALL_DIR" 2>/dev/null && docker compose down || true
    echo "Nebula-probe container stopped. Data preserved in ${INSTALL_DIR}/${DATA_DIR}."
    exit 0
    ;;
  logs)
    cd "$INSTALL_DIR" && docker compose logs -f
    exit 0
    ;;
  update)
    require_docker
    cd "$INSTALL_DIR"
    docker compose pull && docker compose up -d
    echo "Nebula-probe updated."
    exit 0
    ;;
esac

require_docker
if [[ "$NON_INTERACTIVE" == "false" && -t 0 ]]; then
  read -r -p "Listen port [${PORT}] (Enter to skip): " input_port || true
  [[ -n "${input_port:-}" ]] && PORT="$input_port"
fi

mkdir -p "$INSTALL_DIR"
cd "$INSTALL_DIR"

if [[ ! -f .env ]]; then
  cat > .env <<EOF
PORT=${PORT}
DATA_DIR=${DATA_DIR}
JWT_SECRET=$(rand_hex)
AGENT_SECRET=$(rand_hex)
PROBE_CONCURRENCY=50
PROBE_TICK_MS=1000
EOF
  chmod 600 .env
fi

if [[ ! -f docker-compose.yml ]]; then
  curl -fsSL "https://raw.githubusercontent.com/${REPO}/main/docker-compose.yml" -o docker-compose.yml
fi

docker compose pull && docker compose up -d
echo "Nebula-probe is running at http://127.0.0.1:${PORT} (default login: admin / admin123)"
