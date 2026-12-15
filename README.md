# Kakei — セルフホスト型スマート家計簿

Proxmox VE の **LXC コンテナ** や軽量な Linux サーバー上で動かせる、個人向けのセルフホスト型家計簿ウェブアプリです。  
データはすべて自宅サーバー内の **SQLite** に保存し、インターネットには一切公開せず、スマホ・PC間でログイン同期できます。

---

## 主な機能

- **スマホ最優先＋PCレスポンシブUI**：片手で押しやすい電卓入力キーパッド、モバイル下部ナビ、PCサイドバー、ライト／ダーク／自動テーマ対応、PWA対応（ホーム画面追加可）
- **カメラでレシート読み込み（Gemini API）**：スマホのカメラ撮影や画像選択で、店名・日付・税込合計金額・カテゴリ・支払い方法を自動抽出（レシート画像はサーバーに保存しません）
- **明細 CSV インポート**：クレジットカードや銀行などの利用明細 CSV（Shift-JIS / UTF-8）を自動判別、半角カナ正規化、店名によるカテゴリ自動分類、引き落とし月・日付調整、重複自動スキップ
- **ログイン＆複数端末同期**：パスワードは `scrypt` ハッシュ、Cookie セッション管理。設定画面からログイン中の端末一覧確認・遠隔切断が可能（無操作30分で1分前警告後に自動ログアウト）
- **分析・予算・固定費管理**：月次収支サマリー、カテゴリ別円グラフ、6ヶ月推移グラフ、リスト＆カレンダー履歴、固定費ワンタップ計上、CSV / JSON バックアップ

---

## Proxmox VE 自動デプロイスクリプト（community-scripts.org 風・推奨）

Proxmox VE ホスト上で `whiptail` 対話ウィザード（Default / Advanced Settings）を使って LXC コンテナ作成〜Node.js 22 導入〜Kakei ビルド〜`systemd` 起動まで一括で実行できるスクリプトを同梱しています。  
※ **Tailscale 本体のインストール・ログインは行いません**（ただし、後でコンテナ内に Tailscale を導入しやすいよう `/dev/net/tun` 透過設定を自動で追加できます）。

**Proxmox VE ホスト（root）のシェルで実行（対話ウィザード起動）：**

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/16taa/kakei/main/deploy/proxmox-kakei.sh)"
```

**対話画面なしでデフォルト設定（Debian 12 / 2vCPU / 1GB RAM / 4GB Disk / TUN有効）で作成する場合：**

```bash
NON_INTERACTIVE=1 bash -c "$(curl -fsSL https://raw.githubusercontent.com/16taa/kakei/main/deploy/proxmox-kakei.sh)"
```

- **コンテナ作成後のアップデート**：コンテナ内で `kakei-update` を実行（またはホストから `pct exec <CTID> -- kakei-update`）すると、`data/kakei.db` を自動バックアップした上で GitHub（`16taa/kakei`）から最新版を取得し、再ビルド＆再起動します。
- **HTTPS 化（後から Tailscale を導入する場合）**：コンテナへ Tailscale を導入したあと、`tailscale serve --bg 3000` を実行するとスマホのカメラ機能が有効になります。

---

## 手動で Proxmox VE LXC へデプロイする場合（ネイティブ Node.js 22）

軽量な LXC コンテナ（Debian 12 / Ubuntu 24.04）では、Docker を挟まずに **Node.js 22 + systemd** で直接動かすのが最も省リソースです（ビルド時以外はネイティブC++コンパイル不要・メモリ消費数十MB）。

### 1. LXC コンテナの準備
- **推奨リソース**: 1〜2 vCPU / RAM 512MB〜1GB / Disk 4GB〜 / Unprivileged LXC
- LXC 内で Node.js 22 をインストールしておきます（外部からの HTTPS アクセスを使う場合は Tailscale 等の VPN / リバースプロキシを併用します）。

```bash
# Node.js 22 のインストール例（Debian / Ubuntu）
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs git
node -v  # v22.x であることを確認
```

### 2. アプリの配置とビルド

```bash
sudo useradd --system --create-home --shell /usr/sbin/nologin kakei || true
sudo mkdir -p /opt/kakei
sudo chown -R "$USER":"$USER" /opt/kakei

# 本リポジトリを /opt/kakei へ配置（git clone または scp 等）
cd /opt/kakei
npm ci
npm run build

cp .env.example .env
mkdir -p data
```

`.env` を必要に応じて編集します（`HOST=127.0.0.1` にすると Tailscale 経由のみ許可できます。LAN直アクセスも使う場合は `HOST=0.0.0.0` のままにします）。

```env
PORT=3000
HOST=127.0.0.1
DATA_DIR=/opt/kakei/data
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.8-flash
SESSION_TTL_DAYS=30
SESSION_IDLE_MINUTES=30
```

権限をサービスユーザーに付与し、`systemd` サービスを起動します。

```bash
sudo chown -R kakei:kakei /opt/kakei
sudo cp /opt/kakei/deploy/kakei.service /etc/systemd/system/kakei.service
sudo systemctl daemon-reload
sudo systemctl enable --now kakei
sudo systemctl status kakei
```

### 3. Tailscale Serve で HTTPS 化する（スマホカメラ対応に必須）

スマホブラウザでカメラを起動するには **HTTPS** 接続が必要です。Tailscale を入れている LXC 上で以下を実行するだけで、ルーターのポート開放ゼロ・正規の HTTPS 証明書付きで自宅外からもアクセスできます。

```bash
sudo tailscale serve --bg 3000
tailscale serve status
```

表示された `https://<マシン名>.<tailnet>.ts.net` にスマホや PC からアクセスしてください。  
iPhone（Safari → 共有 → ホーム画面に追加）や Android（Chrome → ホーム画面に追加）からアプリのように起動できます。

---

## Docker Compose を使う場合

同じ LXC（または別 VM）で Docker を使う場合：

```bash
cp .env.example .env
mkdir -p data
docker compose up -d --build
# その後、ホスト側で tailscale serve --bg 3000 を実行
```

---

## Gemini API キーの設定

1. **Google AI Studio** で Gemini API キーを発行します（※Paid API Key を利用すると、送信したレシート画像は Google のモデル学習に使用されません）。
2. 発行したキーを以下のどちらかに設定します：
   - **Kakei の「設定・同期 → レシート読込（Gemini API）」画面**から入力して保存（おすすめ）
   - またはサーバーの `.env` の `GEMINI_API_KEY=...` に記載して `sudo systemctl restart kakei`

---

## 明細 CSV の取り込み方法

1. クレジットカードや銀行などの明細 CSV ファイルをダウンロードします（ヘッダ行あり、または `日付,店名,金額` 形式のヘッダなし CSV に対応）。
2. Kakei の「ホーム」または「設定」から **「CSV取込」** を開き、ファイルをドロップ／選択します。
3. 文字コード（Shift-JIS / UTF-8）の変換とカテゴリ自動判定が行われます。引き落としタイミングに合わせて **「利用日のまま」「翌月にずらす」「引き落とし日を指定」** を選択でき、行ごとの日付微調整にも対応しています（同じ明細を再取込しても重複は自動でスキップされます）。

---

## バックアップ方法

家計簿データはすべて `DATA_DIR/kakei.db`（例: `/opt/kakei/data/kakei.db`）の単一 SQLite ファイルに入っています。  
アプリ内の「設定 → JSONバックアップ／CSVエクスポート」で随時ダウンロードできるほか、Proxmox 側の LXC スナップショットや `sqlite3 /opt/kakei/data/kakei.db ".backup '/backup/kakei.db'"` でも安全にバックアップできます。
