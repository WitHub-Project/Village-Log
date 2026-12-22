#!/usr/bin/env bash
# CI で Playwright のブラウザと、動かすのに要る OS の部品を入れる（OPS-05・ADR 0026）。
#
# ふだんは1分ほどで終わるが、ランナーの apt の配信元（azure.archive.ubuntu.com）が極端に遅い回があり、20分ほど待つことがあった。
# LIMIT 秒で打ち切り、配信元を変えてやり直す。取り終えた部品は残るので、やり直しは続きから進む。
# TRIES 回とも終わらなければ失敗にする。
set -uo pipefail

LIMIT="${LIMIT:-120}"
TRIES="${TRIES:-3}"
MIRRORS="${MIRRORS:-/etc/apt/apt-mirrors.txt}"
PLAYWRIGHT="${PLAYWRIGHT:-./node_modules/.bin/playwright}"
BROWSERS=(chromium webkit firefox)

# apt は root で動くので、打ち切りも root から行う（利用者の権限では止められない）
deps() { sudo env "PATH=$PATH" timeout -k 10 "$LIMIT" "$PLAYWRIGHT" install-deps "${BROWSERS[@]}"; }
download() { timeout -k 10 "$LIMIT" "$PLAYWRIGHT" install "${BROWSERS[@]}"; }

for ((try = 1; try <= TRIES; try++)); do
  if deps && download; then exit 0; fi
  echo "::warning::ブラウザの準備が終わらない（${try}回目・1つ${LIMIT}秒まで）"
  if ((try < TRIES)); then
    # 途中で止めた部品の組み込みを片付け、遅い配信元を外す
    sudo dpkg --configure -a || true
    if [ -f "$MIRRORS" ] && grep -qv 'azure\.archive' "$MIRRORS"; then
      sudo sed -i '/azure\.archive/d' "$MIRRORS"
    fi
  fi
done
echo "::error::ブラウザの準備を${TRIES}回試したが終わらない。時間をおいて実行し直す"
exit 1
