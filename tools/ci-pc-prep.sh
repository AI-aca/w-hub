#!/usr/bin/env bash
# CI(PC 실행기 whub-pc) 작업마다 처음에 한 번: Git Bash 확인 → 임시 폴더를 실행기 안으로 → node_modules 준비.
#   bash tools/ci-pc-prep.sh      (.github/workflows/ci-deploy.yml 의 각 작업이 부른다)
# 새로 내려받지 않는다(npm ci 금지: 원장님 PC 는 백신이 막는다 — AGENTS.md '원장님 PC 에서 일할 때').
# node_modules 는 실행기 폴더의 씨앗(RUNNER_TOOL_CACHE/whub-node_modules/<잠금 파일 해시 16자>/node_modules)에서 복사한다.
# 잠금 파일(package-lock.json)이 바뀌어 씨앗이 없으면 멈추고, 무엇을 하면 되는지 알려 준다.
set -euo pipefail
case "$(uname -s)" in MINGW*|MSYS*) ;; *) echo "::error::Git Bash 가 아닙니다($(uname -s)). 실행기를 start-runner.cmd 로 켜야 bash 가 Git Bash 로 잡힙니다(WSL bash 아님)."; exit 1 ;; esac
if [ -n "${MSYS_NO_PATHCONV+x}" ]; then echo "::error::실행기에 MSYS_NO_PATHCONV 가 켜져 있어 /c/... 경로가 node 에 그대로 넘어갑니다. stop-runner.cmd 뒤 start-runner.cmd 로 다시 켜세요(이 변수를 지움)."; exit 1; fi
: "${RUNNER_TEMP:?PC 실행기(GitHub Actions) 안에서만 씁니다}" "${RUNNER_TOOL_CACHE:?}" "${GITHUB_ENV:?}"
cd "$(dirname "$0")/.."

# 임시 파일(시험 서버 기록·배포 도구 시험의 임시 폴더·브라우저 임시 파일)을 실행기의 작업 임시 폴더에만 쓰게 한다. 작업이 끝나면 실행기가 비운다.
T="$(cygpath -m "$RUNNER_TEMP")"
{ echo "TMPDIR=$T"; echo "TEMP=$T"; echo "TMP=$T"; } >> "$GITHUB_ENV"

LOCK="$(sha256sum package-lock.json | cut -c1-16)"
SEED="$(cygpath -u "$RUNNER_TOOL_CACHE")/whub-node_modules/$LOCK/node_modules"
if [ ! -d "$SEED" ]; then
  echo "::error::node_modules 씨앗이 없습니다(잠금 파일 해시 $LOCK). 잠금 파일이 같은 node_modules 를 이 PC 에서 복사해 두세요: $SEED"
  exit 1
fi
rm -rf node_modules
cp -r "$SEED" node_modules
echo "node_modules: 씨앗 $LOCK 에서 복사. node $(node -v), deno $(node_modules/deno/deno.exe --version | head -1)"
