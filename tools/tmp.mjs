// 임시 자리 공용 규칙(항목 117): 도구·시험이 만드는 임시 파일은 사용자 임시 폴더 아래 whub-<쓰임>-… 한 곳에만 둔다.
//   Windows: 바탕은 물려받은 TMPDIR 이 아니라 사용자 임시 폴더(%LOCALAPPDATA%\Temp, 곧 %TEMP%). Git Bash 의 TMPDIR 은 다른 프로그램의 폴더일 수 있다.
//   그 밖(CI 리눅스 등): 지금처럼 os.tmpdir()(/tmp).
// 셸은 tests/local/tmp.sh 의 whub_tmp 를 쓴다(같은 규칙). 새 코드가 tmpdir()·mktemp 를 직접 쓰면 tools/tmp-check.mjs 가 막는다.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** 임시 바탕 폴더(이 아래에 whub- 로 시작하는 폴더를 만든다) */
export function whubTmpBase(env = process.env, platform = process.platform) {
  if (platform === "win32" && env.LOCALAPPDATA) return join(env.LOCALAPPDATA, "Temp");
  return tmpdir();
}

/** whub-<쓰임>-XXXXXX 폴더를 새로 만들어 경로를 돌려준다. 쓰임은 영문·숫자·- 만 */
export function whubTmp(use) {
  if (!/^[a-z0-9-]+$/.test(use)) throw new Error(`임시 폴더 쓰임 이름은 영문 소문자·숫자·- 만: ${use}`);
  return mkdtempSync(join(whubTmpBase(), `whub-${use}-`));
}

/** 지금 프로세스의 TMPDIR·TEMP·TMP 를 whub- 폴더로 돌린다(자식 프로세스·os.tmpdir()·Deno 임시 파일이 그 아래에 생기게).
 *  이미 whub- 폴더(또는 그 아래)를 가리키면 그대로 둔다. 돌린 폴더(또는 그대로 둔 폴더)를 돌려준다 */
export function useWhubTmp(use, env = process.env) {
  const cur = env.TEMP ?? env.TMPDIR ?? "";
  if (/[\\/]whub-[^\\/]+([\\/]|$)/.test(cur)) return cur;
  const dir = whubTmp(use);
  env.TMPDIR = env.TEMP = env.TMP = dir;
  return dir;
}
