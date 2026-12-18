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
/** 요구 점검 목록 줄 — 번호 · '본 결과' 칸(파일에서 셈: '| 번호 |' 표 줄과 '번호. (날짜)' 목록 줄 — 총괄 msg_bb1aafde0e68 가 1: 54번이 목록 줄로 덧붙음) */
export function ownerRows(rel) {
  return readFileSync(resolve(REPORTS, rel), "utf8").split(/\r?\n/).flatMap((l, i) => {
    const t = /^\|\s*(\d+)\s*\|/.exec(l);
    if (t) { const c = l.split("|"); return [{ no: Number(t[1]), line: i + 1, seen: (c[c.length - 2] ?? "").trim() }]; }
    const li = /^(\d+)\.\s*\(\d{4}-\d{2}-\d{2}\)/.exec(l);
    if (li) { const k = l.indexOf("본 결과:"); return [{ no: Number(li[1]), line: i + 1, seen: k >= 0 ? l.slice(k + 6).trim() : "" }]; }
    return [];
  });
}
export const ownerRowNos = (rel) => ownerRows(rel).map((r) => r.no);
/** 요구 목록 '본 결과' 칸의 갈래(글자는 총괄 홈 파일에만 — 공개 저장소에는 갈래만) */
export const seenKind = (t) => { const x = t.trim(); return /어김/.test(x) ? "어김" : /안 풀림/.test(x) ? "안 풀림" : /^판정 안 함/.test(x) ? "판정 안 함" : /판정 안 함/.test(x) ? "일부 판정 안 함" : /안 봄/.test(x) ? "안 봄" : /불합격/.test(x) ? "불합격 적힘" : /^[—-]?$/.test(x) ? "본 결과 없음" : "그 밖(총괄 홈 파일)"; };
export const BAD_SEEN = ["어김", "안 풀림", "판정 안 함", "일부 판정 안 함", "불합격 적힘"];
