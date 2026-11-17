#!/usr/bin/env bash
# R5: tidak ada LLM di jalur putusan. Grep referensi LLM di kontrak dan lib chain harus kosong.
set -e
cd "$(dirname "$0")/.."
if grep -rniE "api/agent|glm|groq|z\.ai" contracts/src src/lib/chain 2>/dev/null; then
  echo "FAIL: referensi LLM di jalur putusan"; exit 1
fi
echo "OK: tidak ada LLM di jalur putusan"
