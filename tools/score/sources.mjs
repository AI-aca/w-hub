// 세부 점수표(항목 171) 출처 읽기 — 저장소 밖 두 곳(총괄 홈 reports 파일 · 총괄 메시지). 경로는 저장소에 적지 않고 돌릴 때 정한다.
//   REPORTS: WHUB_REPORTS, 없으면 집 폴더/.orca/bots/w-hub/reports · 메시지: orca orchestration inbox --run <RUN>
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

export const REPORTS = process.env.WHUB_REPORTS || resolve(homedir(), ".orca/bots/w-hub/reports");
export const RUN = "run_9b2655634181";
let inbox = null;
/** 총괄 메시지 본문(없으면 null) */
export function msgBody(id) {
  inbox ??= JSON.parse(execSync(`orca orchestration inbox --run ${RUN} --full --json --limit 5000`, { encoding: "utf8", maxBuffer: 256 << 20 }));
  return ((inbox.result ?? inbox).messages ?? []).find((m) => m.id === id)?.body ?? null;
}
/** 요구 점검 목록 줄 번호(파일에서 셈 — '| 번호 |' 로 시작하는 줄) */
export function ownerRowNos(rel) {
  return readFileSync(resolve(REPORTS, rel), "utf8").split(/\r?\n/).flatMap((l) => { const m = /^\|\s*(\d+)\s*\|/.exec(l); return m ? [Number(m[1])] : []; });
}
