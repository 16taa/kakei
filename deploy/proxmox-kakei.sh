#!/usr/bin/env bash

# Copyright (c) 2026 Kakei
# License: MIT
# Proxmox VE Helper Script for Kakei (community-scripts.org style)
# Tailscale installation is intentionally excluded so users can manage Tailscale per container.

set -Eeuo pipefail

APP="Kakei"
APP_SLUG="kakei"
NSAPP="kakei"

# Default container configuration (overridable via env or Advanced whiptail wizard)
CTID="${CTID:-}"
HN="${HN:-kakei}"
OS_CHOICE="${OS_CHOICE:-debian12}"
CORE_COUNT="${CORE_COUNT:-2}"
RAM_SIZE="${RAM_SIZE:-1024}"
DISK_SIZE="${DISK_SIZE:-4}"
BRG="${BRG:-vmbr0}"
NET_IP="${NET_IP:-dhcp}"
NET_GW="${NET_GW:-}"
VLAN="${VLAN:-}"
UNPRIVILEGED="${UNPRIVILEGED:-1}"
ENABLE_TUN="${ENABLE_TUN:-yes}"
APP_PORT="${APP_PORT:-3000}"
APP_HOST="${APP_HOST:-0.0.0.0}"
TEMPLATE_STORAGE="${TEMPLATE_STORAGE:-}"
CONTAINER_STORAGE="${CONTAINER_STORAGE:-}"
DEFAULT_REPO_URL="https://github.com/16taa/kakei.git"
REPO_URL="${REPO_URL:-}"
SOURCE_TAR="${SOURCE_TAR:-}"
NON_INTERACTIVE="${NON_INTERACTIVE:-0}"
USE_ADVANCED=0

# Colors
YW="\033[33m"
BL="\033[36m"
RD="\033[01;31m"
GN="\033[1;92m"
DGN="\033[32m"
BGN="\033[4;92m"
CL="\033[m"
BOLD="\033[1m"
CM="${GN}✓${CL}"
CROSS="${RD}✗${CL}"
INFO="${BL}ℹ${CL}"

TMP_TAR=""
CREATED_CTID=""

header_info() {
  if [[ -t 1 ]] && command -v clear >/dev/null 2>&1 && [[ "${NON_INTERACTIVE}" != "1" ]]; then
    clear || true
  fi
  cat <<'EOF'
    __ __         __         _
   / //_/ ____ _ / /__ ___  (_)
  / ,<   / __ `// //_// _ \/ /
 / /| | / /_/ // ,<  /  __/ /
/_/ |_| \__,_//_/|_| \___/_/   Proxmox VE LXC Helper

EOF
}

msg_info() {
  echo -e " ${INFO} ${YW}${1}${CL}"
}

msg_ok() {
  echo -e " ${CM} ${GN}${1}${CL}"
}

msg_warn() {
  echo -e " ${YW}! ${1}${CL}"
}

msg_error() {
  echo -e " ${CROSS} ${RD}${1}${CL}" >&2
}

cleanup() {
  if [[ -n "${TMP_TAR}" && -f "${TMP_TAR}" ]]; then
    rm -f "${TMP_TAR}"
  fi
}

on_error() {
  local exit_code="$?"
  local line_no="${1:-?}"
  msg_error "Line ${line_no}: command exited with status ${exit_code}"
  if [[ -n "${CREATED_CTID}" ]]; then
    msg_warn "Container ${CREATED_CTID} was created before failure. Inspect or remove with: pct destroy ${CREATED_CTID} --purge"
  fi
  exit "${exit_code}"
}

trap cleanup EXIT
trap 'on_error $LINENO' ERR

usage() {
  cat <<EOF
Usage: $(basename "$0") [OPTIONS]

Proxmox VE ホスト上で Kakei 用 LXC コンテナを作成・デプロイします。
コンテナ内で実行した場合は、既存の Kakei をアップデートします。
（※Tailscale 自体の導入・設定はスキップし、/dev/net/tun の透過設定のみ行います）

Options:
  -d, --default     対話ウィザードを省略し、デフォルト（または環境変数）設定で作成
  -a, --advanced    詳細設定ウィザードを起動
  -h, --help        このヘルプを表示

Environment Overrides:
  CTID                作成するコンテナID（省略時は次の空きID）
  HN                  ホスト名 (default: kakei)
  OS_CHOICE           debian12 | ubuntu2404 (default: debian12)
  CORE_COUNT          vCPU数 (default: 2)
  RAM_SIZE            メモリ MiB (default: 1024)
  DISK_SIZE           ディスク GB (default: 4)
  BRG                 ネットワークブリッジ (default: vmbr0)
  NET_IP              dhcp または CIDR (例: 192.168.1.50/24)
  NET_GW              ゲートウェイ (固定IP時)
  VLAN                VLANタグ (任意)
  UNPRIVILEGED        1 (非特権, default) | 0 (特権)
  ENABLE_TUN          yes (/dev/net/tun透過を有効化, default) | no
  APP_PORT            待ち受けポート (default: 3000)
  TEMPLATE_STORAGE    テンプレート保存先ストレージ (例: local)
  CONTAINER_STORAGE   コンテナrootfs保存先ストレージ (例: local-lvm)
  REPO_URL            GitリポジトリURL（スクリプト単体実行時）
  SOURCE_TAR          配布用 .tar.gz パス（任意）
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -d|--default)
      NON_INTERACTIVE=1
      shift
      ;;
    -a|--advanced)
      USE_ADVANCED=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      msg_error "Unknown option: $1"
      usage
      exit 1
      ;;
  esac
done

# If executed inside an existing Kakei LXC container (no pct binary), run in-place update
if ! command -v pct >/dev/null 2>&1; then
  if [[ -x "/opt/kakei/deploy/install-kakei.sh" ]]; then
    header_info
    msg_info "Kakei コンテナ内を検出しました。アップデートを実行します..."
    exec bash /opt/kakei/deploy/install-kakei.sh --update
  fi
  msg_error "Proxmox VE ホスト（pct コマンドがある環境）で実行してください。"
  exit 1
fi

for cmd in pvesm pveam pvesh; do
  if ! command -v "${cmd}" >/dev/null 2>&1; then
    msg_error "Proxmox コマンド '${cmd}' が見つかりません。Proxmox VE ホスト上で実行してください。"
    exit 1
  fi
done

if [[ "${EUID}" -ne 0 && "${MOCK_ROOT:-0}" != "1" ]]; then
  msg_error "Proxmox VE ホスト上で root 権限（sudo または root）で実行してください。"
  exit 1
fi

header_info

get_next_ctid() {
  local next_id
  next_id="$(pvesh get /cluster/nextid 2>/dev/null || true)"
  if [[ "${next_id}" =~ ^[0-9]+$ ]]; then
    echo "${next_id}"
  else
    echo "100"
  fi
}

select_storage() {
  local content_type="$1"
  local label="$2"
  local preset="$3"

  if [[ -n "${preset}" ]]; then
    echo "${preset}"
    return 0
  fi

  local -a names=()
  local -a types=()
  while read -r s_name s_type s_status _; do
    [[ -z "${s_name}" ]] && continue
    if [[ "${s_status}" == "active" ]]; then
      names+=("${s_name}")
      types+=("${s_type}")
    fi
  done < <(pvesm status -content "${content_type}" | awk 'NR>1 {print $1, $2, $3}')

  if [[ "${#names[@]}" -eq 0 ]]; then
    msg_error "'${content_type}' を保存可能なアクティブなストレージが見つかりません。"
    exit 1
  fi

  if [[ "${#names[@]}" -eq 1 ]]; then
    echo "${names[0]}"
    return 0
  fi

  if [[ "${NON_INTERACTIVE}" != "1" ]] && command -v whiptail >/dev/null 2>&1; then
    local -a menu_args=()
    for i in "${!names[@]}"; do
      local status="OFF"
      [[ "$i" -eq 0 ]] && status="ON"
      menu_args+=("${names[$i]}" "${types[$i]}" "${status}")
    done
    local chosen
    chosen="$(whiptail --backtitle "Proxmox VE Helper Scripts - ${APP}" \
      --title "${label}" \
      --radiolist "使用するストレージを選択してください:" 16 58 6 \
      "${menu_args[@]}" 3>&1 1>&2 2>&3)" || exit 1
    echo "${chosen}"
    return 0
  fi

  # Non-interactive fallback: prefer local-lvm / local-zfs / local
  for preferred in local-lvm local-zfs local; do
    for n in "${names[@]}"; do
      if [[ "${n}" == "${preferred}" ]]; then
        echo "${n}"
        return 0
      fi
    done
  done
  echo "${names[0]}"
}

run_advanced_wizard() {
  local default_ctid="${CTID:-$(get_next_ctid)}"

  CTID="$(whiptail --backtitle "Proxmox VE Helper Scripts - ${APP}" --title "CT ID" \
    --inputbox "コンテナ ID を指定してください" 9 54 "${default_ctid}" 3>&1 1>&2 2>&3)" || exit 1

  HN="$(whiptail --backtitle "Proxmox VE Helper Scripts - ${APP}" --title "ホスト名" \
    --inputbox "ホスト名を指定してください" 9 54 "${HN}" 3>&1 1>&2 2>&3)" || exit 1

  OS_CHOICE="$(whiptail --backtitle "Proxmox VE Helper Scripts - ${APP}" --title "OS テンプレート" \
    --radiolist "ベース OS を選択してください:" 12 56 2 \
    "debian12" "Debian 12 (Bookworm) - 推奨・軽量" "$( [[ "${OS_CHOICE}" == "debian12" ]] && echo ON || echo OFF )" \
    "ubuntu2404" "Ubuntu 24.04 LTS (Noble)" "$( [[ "${OS_CHOICE}" == "ubuntu2404" ]] && echo ON || echo OFF )" \
    3>&1 1>&2 2>&3)" || exit 1

  CORE_COUNT="$(whiptail --backtitle "Proxmox VE Helper Scripts - ${APP}" --title "CPU コア数" \
    --inputbox "割り当てる vCPU コア数" 9 54 "${CORE_COUNT}" 3>&1 1>&2 2>&3)" || exit 1

  RAM_SIZE="$(whiptail --backtitle "Proxmox VE Helper Scripts - ${APP}" --title "メモリ (MiB)" \
    --inputbox "割り当てる RAM 容量 (MiB)" 9 54 "${RAM_SIZE}" 3>&1 1>&2 2>&3)" || exit 1

  DISK_SIZE="$(whiptail --backtitle "Proxmox VE Helper Scripts - ${APP}" --title "ディスク (GB)" \
    --inputbox "割り当てるルートディスク容量 (GB)" 9 54 "${DISK_SIZE}" 3>&1 1>&2 2>&3)" || exit 1

  BRG="$(whiptail --backtitle "Proxmox VE Helper Scripts - ${APP}" --title "ネットワークブリッジ" \
    --inputbox "使用するブリッジ名" 9 54 "${BRG}" 3>&1 1>&2 2>&3)" || exit 1

  NET_IP="$(whiptail --backtitle "Proxmox VE Helper Scripts - ${APP}" --title "IPv4 設定" \
    --inputbox "dhcp または固定IP/CIDR（例: 192.168.1.50/24）" 9 56 "${NET_IP}" 3>&1 1>&2 2>&3)" || exit 1

  if [[ "${NET_IP}" != "dhcp" ]]; then
    NET_GW="$(whiptail --backtitle "Proxmox VE Helper Scripts - ${APP}" --title "ゲートウェイ IPv4" \
      --inputbox "デフォルトゲートウェイ IP を入力してください" 9 56 "${NET_GW}" 3>&1 1>&2 2>&3)" || exit 1
  else
    NET_GW=""
  fi

  VLAN="$(whiptail --backtitle "Proxmox VE Helper Scripts - ${APP}" --title "VLAN タグ" \
    --inputbox "VLAN タグ（不要な場合は空のまま Enter）" 9 54 "${VLAN}" 3>&1 1>&2 2>&3)" || exit 1

  if whiptail --backtitle "Proxmox VE Helper Scripts - ${APP}" --title "コンテナ権限" \
    --yesno "Unprivileged（非特権）コンテナとして作成しますか？（推奨: Yes）" 9 62; then
    UNPRIVILEGED=1
  else
    UNPRIVILEGED=0
  fi

  if whiptail --backtitle "Proxmox VE Helper Scripts - ${APP}" --title "Tailscale 用 TUN デバイス設定" \
    --yesno "後でコンテナ内に Tailscale を導入しやすいよう、LXC 設定へ /dev/net/tun 透過を追加しますか？\n（※Tailscale 本体のインストールは行いません）" 11 66; then
    ENABLE_TUN="yes"
  else
    ENABLE_TUN="no"
  fi

  APP_PORT="$(whiptail --backtitle "Proxmox VE Helper Scripts - ${APP}" --title "待ち受けポート" \
    --inputbox "Kakei Web アプリの待ち受けポート番号" 9 54 "${APP_PORT}" 3>&1 1>&2 2>&3)" || exit 1
}

if [[ "${NON_INTERACTIVE}" != "1" ]] && command -v whiptail >/dev/null 2>&1; then
  if ! whiptail --backtitle "Proxmox VE Helper Scripts - ${APP}" --title "${APP} LXC" \
    --yesno "新しい ${APP} LXC コンテナを作成します。続行しますか？" 9 56; then
    msg_warn "ユーザーによりキャンセルされました。"
    exit 0
  fi

  if [[ "${USE_ADVANCED}" -eq 0 ]]; then
    mode_choice="$(whiptail --backtitle "Proxmox VE Helper Scripts - ${APP}" --title "設定モード" \
      --menu "作成方法を選択してください:" 13 62 2 \
      "1" "Default Settings (Debian 12 / 2vCPU / 1GB RAM / 4GB / TUN有効)" \
      "2" "Advanced Settings (CTID・OS・リソース・IP等を個別指定)" \
      3>&1 1>&2 2>&3)" || exit 0
    [[ "${mode_choice}" == "2" ]] && USE_ADVANCED=1
  fi

  if [[ "${USE_ADVANCED}" -eq 1 ]]; then
    run_advanced_wizard
  fi
fi

if [[ -z "${CTID}" ]]; then
  CTID="$(get_next_ctid)"
fi

if pct status "${CTID}" >/dev/null 2>&1; then
  msg_error "CTID ${CTID} はすでに存在します。別の CTID を指定してください。"
  exit 1
fi

# Locate source code before creating container (safe under set -u even when invoked via bash -c "$(curl ...)")
SCRIPT_PATH="${BASH_SOURCE[0]:-}"
SCRIPT_DIR=""
CANDIDATE_ROOT=""
if [[ -n "${SCRIPT_PATH}" && -f "${SCRIPT_PATH}" ]]; then
  SCRIPT_DIR="$(cd "$(dirname "${SCRIPT_PATH}")" && pwd)"
  CANDIDATE_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
fi

SOURCE_MODE=""
if [[ -n "${SOURCE_TAR}" ]]; then
  if [[ ! -f "${SOURCE_TAR}" ]]; then
    msg_error "指定された SOURCE_TAR が見つかりません: ${SOURCE_TAR}"
    exit 1
  fi
  SOURCE_MODE="tar"
elif [[ -n "${REPO_URL}" ]]; then
  SOURCE_MODE="git"
elif [[ -n "${CANDIDATE_ROOT}" && -f "${CANDIDATE_ROOT}/package.json" && -d "${CANDIDATE_ROOT}/server" && -d "${CANDIDATE_ROOT}/client" ]]; then
  SOURCE_MODE="local"
else
  REPO_URL="${DEFAULT_REPO_URL}"
  SOURCE_MODE="git"
fi

TEMPLATE_STORAGE="$(select_storage "vztmpl" "テンプレート用ストレージ" "${TEMPLATE_STORAGE}")"
CONTAINER_STORAGE="$(select_storage "rootdir" "コンテナ用ストレージ" "${CONTAINER_STORAGE}")"

msg_info "設定サマリー: CTID=${CTID}, Hostname=${HN}, OS=${OS_CHOICE}, CPU=${CORE_COUNT}, RAM=${RAM_SIZE}MiB, Disk=${DISK_SIZE}GB, TUN=${ENABLE_TUN}"
msg_info "ストレージ: Template=${TEMPLATE_STORAGE}, RootFS=${CONTAINER_STORAGE}"

msg_info "LXC テンプレート一覧を更新しています..."
pveam update >/dev/null 2>&1 || true

case "${OS_CHOICE}" in
  debian12)
    TEMPLATE_PREFIX="debian-12-standard_"
    ;;
  ubuntu2404)
    TEMPLATE_PREFIX="ubuntu-24.04-standard_"
    ;;
  *)
    msg_error "未対応の OS_CHOICE です: ${OS_CHOICE} (debian12 または ubuntu2404)"
    exit 1
    ;;
esac

TEMPLATE_NAME="$(pveam available -section system | awk '{print $2}' | grep -E "^${TEMPLATE_PREFIX}" | sort -V | tail -n 1 || true)"
if [[ -z "${TEMPLATE_NAME}" ]]; then
  msg_error "'${TEMPLATE_PREFIX}' に一致するテンプレートが pveam で見つかりませんでした。"
  exit 1
fi

if ! pveam list "${TEMPLATE_STORAGE}" | awk '{print $1}' | grep -qF "${TEMPLATE_NAME}"; then
  msg_info "テンプレートをダウンロード中: ${TEMPLATE_NAME}"
  pveam download "${TEMPLATE_STORAGE}" "${TEMPLATE_NAME}"
fi
msg_ok "テンプレート準備完了: ${TEMPLATE_NAME}"

NET0="name=eth0,bridge=${BRG}"
if [[ "${NET_IP}" == "dhcp" ]]; then
  NET0="${NET0},ip=dhcp"
else
  NET0="${NET0},ip=${NET_IP}"
  if [[ -n "${NET_GW}" ]]; then
    NET0="${NET0},gw=${NET_GW}"
  fi
fi
if [[ -n "${VLAN}" ]]; then
  NET0="${NET0},tag=${VLAN}"
fi

msg_info "LXC コンテナ (${CTID}) を作成しています..."
pct create "${CTID}" "${TEMPLATE_STORAGE}:vztmpl/${TEMPLATE_NAME}" \
  -hostname "${HN}" \
  -cores "${CORE_COUNT}" \
  -memory "${RAM_SIZE}" \
  -swap 512 \
  -rootfs "${CONTAINER_STORAGE}:${DISK_SIZE}" \
  -net0 "${NET0}" \
  -unprivileged "${UNPRIVILEGED}" \
  -features "nesting=1" \
  -onboot 1 \
  -tags "${NSAPP};community-script" >/dev/null
CREATED_CTID="${CTID}"
msg_ok "LXC コンテナ ${CTID} を作成しました"

if [[ "${ENABLE_TUN}" == "yes" ]]; then
  LXC_CONF="${PVE_LXC_CONF_DIR:-/etc/pve/lxc}/${CTID}.conf"
  if [[ -f "${LXC_CONF}" ]]; then
    if ! grep -qF "c 10:200 rwm" "${LXC_CONF}"; then
      printf '\nlxc.cgroup2.devices.allow: c 10:200 rwm\n' >> "${LXC_CONF}"
    fi
    if ! grep -qF "/dev/net/tun" "${LXC_CONF}"; then
      printf 'lxc.mount.entry: /dev/net/tun dev/net/tun none bind,create=file\n' >> "${LXC_CONF}"
    fi
    msg_ok "Tailscale 用 /dev/net/tun 透過設定を ${LXC_CONF} に追加しました"
  else
    msg_warn "LXC 設定ファイル (${LXC_CONF}) が見つからないため TUN 設定をスキップしました"
  fi
fi

msg_info "LXC コンテナを起動しています..."
pct start "${CTID}"

CONTAINER_IP=""
for _ in $(seq 1 30); do
  raw_ips="$(pct exec "${CTID}" -- hostname -I 2>/dev/null || true)"
  for ip in ${raw_ips}; do
    if [[ "${ip}" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ && "${ip}" != "127.0.0.1" ]]; then
      CONTAINER_IP="${ip}"
      break 2
    fi
  done
  sleep 1
done

if [[ -n "${CONTAINER_IP}" ]]; then
  msg_ok "コンテナ起動・ネットワーク確認済み (IP: ${CONTAINER_IP})"
else
  msg_warn "IPv4 アドレス取得待機がタイムアウトしました。セットアップは続行します。"
fi

# Deliver app source & run installer inside container
if [[ "${SOURCE_MODE}" == "local" ]]; then
  msg_info "Kakei ソースコードをコンテナへ転送しています..."
  TMP_TAR="$(mktemp /tmp/kakei-src-XXXXXX.tar.gz)"
  tar --exclude='node_modules' --exclude='dist' --exclude='data' --exclude='.git' --exclude='.env' \
    -czf "${TMP_TAR}" -C "${CANDIDATE_ROOT}" .
  pct push "${CTID}" "${TMP_TAR}" /tmp/kakei-source.tar.gz
  pct push "${CTID}" "${SCRIPT_DIR}/install-kakei.sh" /tmp/install-kakei.sh
  msg_ok "ソースコード転送完了"
  pct exec "${CTID}" -- env LC_ALL=C.UTF-8 LANG=C.UTF-8 APP_PORT="${APP_PORT}" APP_HOST="${APP_HOST}" bash /tmp/install-kakei.sh
elif [[ "${SOURCE_MODE}" == "tar" ]]; then
  msg_info "指定アーカイブをコンテナへ転送しています..."
  pct push "${CTID}" "${SOURCE_TAR}" /tmp/kakei-source.tar.gz
  if [[ -n "${SCRIPT_DIR}" && -f "${SCRIPT_DIR}/install-kakei.sh" ]]; then
    pct push "${CTID}" "${SCRIPT_DIR}/install-kakei.sh" /tmp/install-kakei.sh
    pct exec "${CTID}" -- env LC_ALL=C.UTF-8 LANG=C.UTF-8 APP_PORT="${APP_PORT}" APP_HOST="${APP_HOST}" bash /tmp/install-kakei.sh
  else
    pct exec "${CTID}" -- env LC_ALL=C.UTF-8 LANG=C.UTF-8 bash -c "mkdir -p /tmp/kakei-boot && tar -xzf /tmp/kakei-source.tar.gz -C /tmp/kakei-boot && APP_PORT='${APP_PORT}' APP_HOST='${APP_HOST}' bash /tmp/kakei-boot/deploy/install-kakei.sh && rm -rf /tmp/kakei-boot"
  fi
else
  msg_info "Git リポジトリからセットアップを実行します: ${REPO_URL}"
  if [[ -n "${SCRIPT_DIR}" && -f "${SCRIPT_DIR}/install-kakei.sh" ]]; then
    pct push "${CTID}" "${SCRIPT_DIR}/install-kakei.sh" /tmp/install-kakei.sh
    pct exec "${CTID}" -- env LC_ALL=C.UTF-8 LANG=C.UTF-8 APP_PORT="${APP_PORT}" APP_HOST="${APP_HOST}" REPO_URL="${REPO_URL}" bash /tmp/install-kakei.sh
  else
    pct exec "${CTID}" -- env LC_ALL=C.UTF-8 LANG=C.UTF-8 bash -c "DEBIAN_FRONTEND=noninteractive apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git ca-certificates >/dev/null && rm -rf /tmp/kakei-boot && git clone '${REPO_URL}' /tmp/kakei-boot && APP_PORT='${APP_PORT}' APP_HOST='${APP_HOST}' REPO_URL='${REPO_URL}' bash /tmp/kakei-boot/deploy/install-kakei.sh && rm -rf /tmp/kakei-boot"
  fi
fi

echo ""
echo -e "${GN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${CL}"
echo -e " ${CM} ${BOLD}${APP} LXC のデプロイが完了しました！${CL}"
echo -e "${GN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${CL}"
echo -e "  ${INFO} コンテナ ID    : ${BL}${CTID}${CL} (${HN})"
if [[ -n "${CONTAINER_IP}" ]]; then
  echo -e "  ${INFO} アクセス URL   : ${BGN}http://${CONTAINER_IP}:${APP_PORT}${CL}"
fi
echo -e "  ${INFO} SQLite DB      : /opt/kakei/data/kakei.db"
echo -e "  ${INFO} 環境変数設定   : /opt/kakei/.env"
echo -e "  ${INFO} アップデート   : pct exec ${CTID} -- kakei-update"
echo -e "  ${INFO} Tailscale      : 未導入（/dev/net/tun 設定=${ENABLE_TUN}）"
echo -e "                   導入後にコンテナ内で 'tailscale serve --bg ${APP_PORT}' を実行してください。"
echo -e "${GN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${CL}"
