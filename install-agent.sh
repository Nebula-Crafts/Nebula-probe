#!/usr/bin/env bash
set -euo pipefail

# Nebula-probe Agent One-Click Installer (only --server and --token required; all other options can be skipped)
REPO="Nebula-Crafts/Nebula-probe"
BIN_NAME="nebula-agent"
BIN_PATH="/usr/local/bin/${BIN_NAME}"
CONFIG_DIR="/etc/nebula-agent"
CONFIG_FILE="${CONFIG_DIR}/config.yaml"
SERVICE_FILE="/etc/systemd/system/${BIN_NAME}.service"

ACTION="install"
SERVER=""
TOKEN=""
INTERVAL="1"
PROXY=""
WEB_LOGS=""
GH_PROXY=""

usage() {
  cat <<EOF
Usage: $0 [install|update|uninstall|status] [options]
Required for install:
  --server <url>       Nebula-probe server URL (e.g. https://probe.example.com)
  --token <token>      Agent token generated in the panel
Optional (can be skipped):
  --interval <sec>     Telemetry interval in seconds (default: 1)
  --web-logs <paths>   Comma-separated Nginx/Caddy/Apache access log paths (auto-detected if omitted)
  --proxy <url>        HTTP proxy for server reporting
  --github-proxy <url> Optional GitHub release download prefix
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    install|update|uninstall|status) ACTION="$1"; shift ;;
    --server) SERVER="$2"; shift 2 ;;
    --token) TOKEN="$2"; shift 2 ;;
    --interval) INTERVAL="$2"; shift 2 ;;
    --web-logs) WEB_LOGS="$2"; shift 2 ;;
    --proxy) PROXY="$2"; shift 2 ;;
    --github-proxy) GH_PROXY="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage; exit 1 ;;
  esac
done

SUDO=""
[[ "${EUID:-0}" -ne 0 ]] && command -v sudo >/dev/null 2>&1 && SUDO="sudo"

detect_target() {
  local os arch
  case "$(uname -s)" in
    Linux) os="linux" ;;
    Darwin) os="darwin" ;;
    *) echo "Unsupported OS: $(uname -s)" >&2; exit 1 ;;
  esac
  case "$(uname -m)" in
    x86_64|amd64) arch="amd64" ;;
    aarch64|arm64) arch="arm64" ;;
    *) echo "Unsupported arch: $(uname -m)" >&2; exit 1 ;;
  esac
  echo "${BIN_NAME}-${os}-${arch}"
}

download_binary() {
  local asset url tmp
  asset="$(detect_target)"
  url="${GH_PROXY}https://github.com/${REPO}/releases/latest/download/${asset}"
  tmp="$(mktemp)"
  echo "Downloading ${url}..."
  curl -fsSL "$url" -o "$tmp"
  chmod +x "$tmp"
  $SUDO mv "$tmp" "$BIN_PATH"
}

case "$ACTION" in
  status)
    command -v systemctl >/dev/null 2>&1 && systemctl status "$BIN_NAME" --no-pager || "$BIN_PATH" version
    exit 0
    ;;
  uninstall)
    if command -v systemctl >/dev/null 2>&1; then
      $SUDO systemctl disable --now "$BIN_NAME" 2>/dev/null || true
      $SUDO rm -f "$SERVICE_FILE"
      $SUDO systemctl daemon-reload
    fi
    $SUDO rm -f "$BIN_PATH"
    echo "${BIN_NAME} uninstalled. Config kept in ${CONFIG_DIR}."
    exit 0
    ;;
  update)
    download_binary
    command -v systemctl >/dev/null 2>&1 && $SUDO systemctl restart "$BIN_NAME" || true
    echo "${BIN_NAME} updated."
    exit 0
    ;;
esac

if [[ -z "$SERVER" || -z "$TOKEN" ]]; then
  echo "Error: --server and --token are required for install." >&2
  usage
  exit 1
fi

download_binary

$SUDO mkdir -p "$CONFIG_DIR"
tmp_cfg="$(mktemp)"
{
  echo "server: \"${SERVER}\""
  echo "token: \"${TOKEN}\""
  echo "interval: ${INTERVAL}"
  [[ -n "$PROXY" ]] && echo "proxy: \"${PROXY}\""
  if [[ -n "$WEB_LOGS" ]]; then
    echo "web_logs:"
    IFS=',' read -ra LOGS <<< "$WEB_LOGS"
    for p in "${LOGS[@]}"; do echo "  - \"${p}\""; done
  fi
} > "$tmp_cfg"
$SUDO mv "$tmp_cfg" "$CONFIG_FILE"
$SUDO chmod 600 "$CONFIG_FILE"

if command -v systemctl >/dev/null 2>&1; then
  tmp_unit="$(mktemp)"
  cat > "$tmp_unit" <<EOF
[Unit]
Description=Nebula-probe Monitoring Agent
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=${BIN_PATH} start --config ${CONFIG_FILE}
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
  $SUDO mv "$tmp_unit" "$SERVICE_FILE"
  $SUDO systemctl daemon-reload
  $SUDO systemctl enable --now "$BIN_NAME"
  echo "${BIN_NAME} installed and running via systemd."
else
  echo "${BIN_NAME} installed at ${BIN_PATH}. Start manually: ${BIN_PATH} start --config ${CONFIG_FILE}"
fi
