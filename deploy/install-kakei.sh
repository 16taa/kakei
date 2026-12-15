#!/usr/bin/env bash

# Copyright (c) 2026 Kakei
# License: MIT
# In-container installer & updater for Kakei (community-scripts.org style)

set -Eeuo pipefail

export LC_ALL=C.UTF-8
export LANG=C.UTF-8
unset LANGUAGE || true

APP_DIR="${APP_DIR:-/opt/kakei}"
APP_USER="${APP_USER:-kakei}"
APP_PORT="${APP_PORT:-3000}"
APP_HOST="${APP_HOST:-0.0.0.0}"
REPO_URL="${REPO_URL:-}"
SOURCE_ARCHIVE="${SOURCE_ARCHIVE:-/tmp/kakei-source.tar.gz}"
MODE="install"

YW="\033[33m"
BL="\033[36m"
RD="\033[01;31m"
GN="\033[1;92m"
CL="\033[m"
CM="${GN}✓${CL}"
CROSS="${RD}✗${CL}"
INFO="${BL}ℹ${CL}"

msg_info() { echo -e " ${INFO} ${YW}${1}${CL}"; }
msg_ok() { echo -e " ${CM} ${GN}${1}${CL}"; }
msg_error() { echo -e " ${CROSS} ${RD}${1}${CL}" >&2; }

on_error() {
  local exit_code="$?"
  local line_no="${1:-?}"
  msg_error "Install failed on line ${line_no} (exit code ${exit_code})"
  exit "${exit_code}"
}
trap 'on_error $LINENO' ERR

for arg in "$@"; do
  case "${arg}" in
    --update)
      MODE="update"
      ;;
    -h|--help)
      echo "Usage: $0 [--update]"
      exit 0
      ;;
  esac
done

if [[ "${EUID}" -ne 0 && "${MOCK_ROOT:-0}" != "1" ]]; then
  msg_error "root 権限で実行してください。"
  exit 1
fi

msg_info "システムパッケージを確認・導入しています..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl git ca-certificates gnupg sqlite3 >/dev/null
msg_ok "ベースパッケージ確認完了"

# Install Node.js 22 if missing or older than v22
need_node22=0
if ! command -v node >/dev/null 2>&1; then
  need_node22=1
else
  node_major="$(node -v | sed -E 's/^v([0-9]+).*/\1/')"
  if [[ -z "${node_major}" || "${node_major}" -lt 22 ]]; then
    need_node22=1
  fi
fi

if [[ "${need_node22}" -eq 1 ]]; then
  msg_info "Node.js 22 LTS をインストールしています..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
msg_ok "Node.js 準備完了 ($(node -v))"

if ! id -u "${APP_USER}" >/dev/null 2>&1; then
  msg_info "実行ユーザー '${APP_USER}' を作成しています..."
  useradd --system --create-home --home-dir "${APP_DIR}" --shell /usr/sbin/nologin "${APP_USER}"
  msg_ok "ユーザー '${APP_USER}' を作成しました"
fi

mkdir -p "${APP_DIR}" "${APP_DIR}/data"

# Backup SQLite database automatically before updating
if [[ -f "${APP_DIR}/data/kakei.db" ]]; then
  mkdir -p "${APP_DIR}/data/backups"
  backup_file="${APP_DIR}/data/backups/kakei-$(date +%Y%m%d-%H%M%S).db"
  sqlite3 "${APP_DIR}/data/kakei.db" ".backup '${backup_file}'"
  msg_ok "既存データベースをバックアップしました: ${backup_file}"
fi

# Deploy or update application files while preserving .env and data/
if [[ -f "${SOURCE_ARCHIVE}" ]]; then
  msg_info "ソースアーカイブを展開しています..."
  tar -xzf "${SOURCE_ARCHIVE}" -C "${APP_DIR}" --exclude='.env' --exclude='data'
  rm -f "${SOURCE_ARCHIVE}"
  msg_ok "ソース展開完了"
elif [[ -n "${REPO_URL}" ]]; then
  if [[ -d "${APP_DIR}/.git" ]]; then
    msg_info "Git リポジトリを更新しています..."
    git -c safe.directory="${APP_DIR}" -C "${APP_DIR}" pull --ff-only
  else
    msg_info "Git リポジトリをクローンしています..."
    tmp_clone="$(mktemp -d /tmp/kakei-clone-XXXXXX)"
    git clone "${REPO_URL}" "${tmp_clone}"
    tar -C "${tmp_clone}" --exclude='data' --exclude='.env' -cf - . | tar -C "${APP_DIR}" -xf -
    rm -rf "${tmp_clone}"
  fi
  msg_ok "ソースコード取得完了"
elif [[ "${MODE}" == "update" && -d "${APP_DIR}/.git" ]]; then
  msg_info "Git リポジトリから最新版を取得しています..."
  git -c safe.directory="${APP_DIR}" -C "${APP_DIR}" pull --ff-only
  msg_ok "ソースコード更新完了"
elif [[ ! -f "${APP_DIR}/package.json" ]]; then
  msg_error "ソースコードが見つかりません (${SOURCE_ARCHIVE} または REPO_URL が必要です)。"
  exit 1
fi

msg_info "依存パッケージのインストールとビルドを実行しています..."
cd "${APP_DIR}"
if [[ -f "${APP_DIR}/package-lock.json" ]]; then
  npm ci --no-audit --no-fund
else
  npm install --no-audit --no-fund
fi
npm run build
msg_ok "ビルド完了"

if [[ ! -f "${APP_DIR}/.env" ]]; then
  msg_info ".env 設定ファイルを作成しています..."
  cat > "${APP_DIR}/.env" <<EOF
PORT=${APP_PORT}
HOST=${APP_HOST}
DATA_DIR=${APP_DIR}/data
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.8-flash
SESSION_TTL_DAYS=30
SESSION_IDLE_MINUTES=30
EOF
  msg_ok ".env を作成しました"
else
  # Read existing PORT for healthcheck if already configured
  existing_port="$(grep -E '^PORT=' "${APP_DIR}/.env" | tail -n 1 | cut -d '=' -f 2 | tr -d '[:space:]' || true)"
  if [[ -n "${existing_port}" ]]; then
    APP_PORT="${existing_port}"
  fi
fi

chown -R "${APP_USER}:${APP_USER}" "${APP_DIR}"
chmod 600 "${APP_DIR}/.env"

NODE_BIN="$(command -v node)"
msg_info "systemd サービスを登録・起動しています..."
cat > /etc/systemd/system/kakei.service <<EOF
[Unit]
Description=Kakei Personal Household Budget Web App
After=network.target

[Service]
Type=simple
User=${APP_USER}
Group=${APP_USER}
WorkingDirectory=${APP_DIR}
EnvironmentFile=-${APP_DIR}/.env
Environment=NODE_ENV=production
ExecStart=${NODE_BIN} --no-warnings=ExperimentalWarning ${APP_DIR}/dist/server/index.js
Restart=always
RestartSec=5
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF

# Install container-side convenience updater in /usr/bin so pct exec / pct enter find it in default PATH
cat > /usr/bin/kakei-update <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"
export LC_ALL=C.UTF-8
export LANG=C.UTF-8
unset LANGUAGE || true
if [[ -d /opt/kakei/.git ]]; then
  git -c safe.directory=/opt/kakei -C /opt/kakei pull --ff-only
fi
exec bash /opt/kakei/deploy/install-kakei.sh --update "$@"
EOF
chmod +x /usr/bin/kakei-update
ln -sf /usr/bin/kakei-update /usr/local/bin/kakei-update

systemctl daemon-reload
systemctl enable kakei.service >/dev/null 2>&1
systemctl restart kakei.service

msg_info "ヘルスチェックを待機しています..."
healthy=0
for _ in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" >/dev/null 2>&1; then
    healthy=1
    break
  fi
  sleep 1
done

if [[ "${healthy}" -eq 1 ]]; then
  msg_ok "Kakei サービスが正常に起動しました (port ${APP_PORT})"
else
  msg_error "ヘルスチェックに失敗しました。ログを確認してください: journalctl -u kakei -n 50 --no-pager"
  exit 1
fi

rm -f /tmp/install-kakei.sh
