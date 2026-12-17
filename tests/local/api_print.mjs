// 시험 서버(tests/local/serve.ts)가 띄울 때 읽은 서버 함수 코드의 지문. 화면 시험을 시작할 때(tests/e2e/api_fresh.ts) 지금 코드의 지문과 견준다.
//   serve.ts 는 띄울 때 한 번 코드를 읽고 다시 읽지 않는다. 띄워 둔 채 가지를 바꾸거나 병합하면 새 서버 동작을 모르는 낡은 서버가 답해
//   "알 수 없는 요청입니다" 같은 실패가 화면 시험 곳곳에 흩어져 나온다(이 PC 에서만 나는 실패 — analysis.spec 137줄 옆 창 [닫기] 둘, 2026-12-18).
//   Deno(serve.ts)와 Node(Playwright) 가 같은 파일을 읽어 같은 값을 내게 node: 모듈만 쓴다.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createHash } from "node:crypto";

const ROOT = join(import.meta.dirname, "..", "..");
const DIRS = ["supabase/functions/api"];

/** 서버 함수 폴더의 .ts 파일 이름·내용 지문(sha256 앞 16자). 줄바꿈(CRLF/LF)은 같게 본다 */
export function apiPrint() {
  const files = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".ts")) files.push(p);
    }
  };
  for (const d of DIRS) walk(join(ROOT, d));
  const h = createHash("sha256");
  for (const f of files.map((p) => [relative(ROOT, p).split("\\").join("/"), p]).sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    h.update(f[0]).update("\0").update(readFileSync(f[1], "utf8").replace(/\r\n/g, "\n")).update("\0");
  }
  return h.digest("hex").slice(0, 16);
}
