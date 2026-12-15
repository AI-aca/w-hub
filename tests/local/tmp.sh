# 임시 자리 공용 규칙(항목 117, source 해서 쓴다): 도구·시험이 만드는 임시 파일은 사용자 임시 폴더 아래 whub-<쓰임>-… 한 곳에만 둔다.
#   Windows(Git Bash): 바탕은 물려받은 TMPDIR 이 아니라 사용자 임시 폴더(%LOCALAPPDATA%\Temp, 곧 %TEMP%) — Git Bash 의 TMPDIR 은 다른 프로그램의 폴더일 수 있다.
#   그 밖(CI 리눅스 등): 지금처럼 ${TMPDIR:-/tmp}.
# node 는 tools/tmp.mjs(같은 규칙). 새 코드가 mktemp 를 직접 쓰면 tools/tmp-check.mjs 가 막는다.
#
#   whub_tmp <쓰임>      whub-<쓰임>-XXXXXX 폴더를 만들어 경로를 찍는다(Windows 는 C:/… 꼴 — node·deno 가 그대로 읽음)
#   whub_tmp_use <쓰임>  위 폴더를 만들어 TMPDIR·TEMP·TMP 를 그곳으로 돌리고 WHUB_TMP 에 적는다(이 셸과 자식 프로세스)

whub_tmp_base() {
  case "$(uname -s)" in
    MINGW*|MSYS*|CYGWIN*) [ -n "${LOCALAPPDATA:-}" ] && { cygpath -u "$LOCALAPPDATA/Temp"; return; } ;;
  esac
  echo "${TMPDIR:-/tmp}"
}

whub_tmp() {
  case "${1:-}" in ""|*[!a-z0-9-]*) echo "whub_tmp: 쓰임 이름은 영문 소문자·숫자·- 만: '${1:-}'" >&2; return 2 ;; esac
  local d
  d="$(mktemp -d "$(whub_tmp_base)/whub-$1-XXXXXX")" || return 1
  case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) d="$(cygpath -m "$d")" ;; esac
  echo "$d"
}

whub_tmp_use() {
  WHUB_TMP="$(whub_tmp "$1")" || return 1
  export WHUB_TMP TMPDIR="$WHUB_TMP" TEMP="$WHUB_TMP" TMP="$WHUB_TMP"
}
