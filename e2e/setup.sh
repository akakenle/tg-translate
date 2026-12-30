#!/usr/bin/env bash
# 准备浏览器测试用的两个 Telegram 网页版：下载官方源码（固定版本），Web K 还要打补丁并构建。
# 只在本机跑，不登录、不连 Telegram 服务器。约占 1 GB，只需执行一次。
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p clients

fetch() { # 目录 仓库 提交
  [ -e "clients/$1/.git/FETCH_HEAD" ] && return
  git init -q "clients/$1"
  git -C "clients/$1" fetch -q --depth 1 "$2" "$3"
  git -C "clients/$1" checkout -q FETCH_HEAD
}

# Web A：仓库里自带正式构建，直接用
fetch telegram-tt https://github.com/Ajaxy/telegram-tt.git 205684bc643666f9b8897a705d88a4b00aa69532

# Web K：把「请求服务器」的函数换成返回假数据，再构建
fetch tweb https://github.com/morethanwords/tweb.git d738cc3564703c9073ecb2dbba82802530e76e35
cp telegram-k/mock.ts clients/tweb/src/lib/appManagers/zzMock.ts
git -C clients/tweb apply --check "$PWD/telegram-k/web-k.patch" 2>/dev/null && git -C clients/tweb apply "$PWD/telegram-k/web-k.patch"
cd clients/tweb
[ -d node_modules ] || npx -y pnpm@11.16.0 install --frozen-lockfile --ignore-scripts
npx vite build --outDir ../k-dist --emptyOutDir
echo '准备好了，可以运行 npm run e2e'
