#!/bin/zsh
set -eu
cd "${0:A:h}"
if [[ -x "/Applications/ChatGPT.app/Contents/Resources/node" ]]; then
  exec /Applications/ChatGPT.app/Contents/Resources/node serve.mjs --open
elif command -v node >/dev/null; then
  exec node serve.mjs --open
else
  echo "未找到 Node.js。可先在 example 目录直接打开独立客户演示。"
  exit 1
fi
