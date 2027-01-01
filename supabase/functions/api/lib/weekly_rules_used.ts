// 실전특강 평가·경보 기준(areas/weekly/actions.ts rulesGet · rulesSave)이 같이 쓰는 것: 칸 이름(틀린 칸 알림) · 기준을 바꾸면 다시 계산되는 기록 수.
import type { Tx } from "./db.ts";
import { resendOf } from "./resend.ts";
import { sha256 } from "./util.ts";
import { hiddenKs } from "./report_trash.ts";
import { pointsOf, RULES_DEF as DEF } from "./weekly_eval.ts";

/** 기준 칸 이름(틀린 칸 알림) — 화면 rules.ts 의 이름과 같게 */
export const RULE_KO: Record<string, string> = { att: "출결", book: "교재", beh: "태도 점수", act: "발표 점수", hw: "과제", test: "위클리테스트", mock: "모의고사",
  abs: "결석", late: "지각", drop: "반 평균 대비 위치 하락", gap: "반 평균보다 낮음", rep: "연속 횟수", days: "대응 기한", p: "노트 미흡 감점" };
/** 기준 칸 이름 하나: 테스트는 셈 방식에 따라(화면 evaltext.ts testWord 와 같은 이름) */
export const ruleKo = (k: string, m: { test_mode?: unknown }): string =>
  k === "test" && m.test_mode === "review" ? "테스트" : RULE_KO[k] ?? k;
/** 기준을 바꾸면 다시 계산되는 기록(주간 기록 · 복습 테스트)이 있는 학기 수 · 학생 수: termId 를 주면 그 학기, 없으면 기준을 따로 정하지 않은 과정의 학기 모두 */
export async function usedBy(tx: Tx, courseId: number, termId: number | null = null): Promise<{ terms: number; students: number }> {
  const only = termId != null ? tx`t.id = ${termId}` : tx`not exists (select 1 from class.term_rules o where o.term_id = t.id)`;
  const [u] = await tx`select count(distinct x.term_id)::int as terms, count(distinct x.student_id)::int as students from (
      select s.term_id, r.student_id from class.records r join class.sessions s on s.id = r.session_id join class.terms t on t.id = s.term_id where t.course_id = ${courseId} and ${only}
      union all select v.term_id, v.student_id from class.review_scores v join class.terms t on t.id = v.term_id where t.course_id = ${courseId} and ${only}) x`;
  return { terms: u?.terms ?? 0, students: u?.students ?? 0 };
}
/** 리포트 기간을 바꾸면 다시 묶이는 것(리포트 기간 저장 전 묻기): 이 학기에 기록이 있는 학생 수 · 손으로 쓴 총평 · 실행 계획 수(글은 남고 기간 번호에 붙어 있음) */
export async function termUsed(tx: Tx, termId: number): Promise<{ students: number; written: number }> {
  const [u] = await tx`select count(distinct x.student_id)::int as students from (
      select r.student_id from class.records r join class.sessions s on s.id = r.session_id where s.term_id = ${termId}
      union all select v.student_id from class.review_scores v where v.term_id = ${termId}) x`;
  const hid = (await hiddenKs(tx, [termId])).map((x) => x.k); // 삭제한(감춘) 리포트의 글은 세지 않음
  const [w] = await tx`select ((select count(*) from class.reports where term_id = ${termId} and k <> all(${hid}::int[])) + (select count(*) from class.report_plans where term_id = ${termId} and k <> all(${hid}::int[])))::int as n`;
  return { students: u?.students ?? 0, written: w?.n ?? 0 };
}
/** 평가·경보 기준 묶음의 값만(비교·바뀐 내역용): 여섯 칸, 키 순서·숫자 모양을 맞춤 */
export function ruleSet(r: Record<string, unknown>) {
  const o = (v: unknown, keys?: string[]) => {
    const src = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    return Object.fromEntries((keys ?? Object.keys(src).sort()).filter((k) => src[k] != null && src[k] !== "").map((k) => [k, Number(src[k])]));
  };
  return {
    weights: o(r.weights, Object.keys(DEF.weights)), hw_scale: o(r.hw_scale, ["A", "B", "C", "D"]), note_penalty: Number(r.note_penalty ?? DEF.note_penalty),
    alert: o(r.alert, ["drop", "gap", "rep", "days"]), mock_default: o(r.mock_default), cat_weights: o(r.cat_weights ?? DEF.cat_weights, ["수학", "과학"]),
    review_n: Number(r.review_n ?? DEF.review_n), mock_mode: String(r.mock_mode ?? DEF.mock_mode), act_mode: String(r.act_mode ?? DEF.act_mode), test_mode: String(r.test_mode ?? DEF.test_mode), points: pointsOf(r.points),
  };
}
/** 기준 저장의 답만 잃고 다시(항목 128): 저장이 끝나면 열쇠에 그 기준의 지문을 남기고, 지금 기준이 내 앞 저장 그대로면(mine) 다른 분이 바꾼 것으로 보지 않는다 */
export async function rulesSent(tx: Tx, ws: string, email: string, body: Record<string, unknown>, cid: number, tid: number | null) {
  const rs = await resendOf(tx, ws, "rulesSave", body.client_key, email, body.was_keys);
  const print = async (r: ReturnType<typeof ruleSet>) => (await sha256(`${cid}|${tid ?? ""}|${JSON.stringify(r)}`)).slice(0, 16);
  return {
    /** 이미 끝난 열쇠(고쳐 다시 보낸 것이 아님): 쓰지 않는다 — 고친 것보다 늦게 닿은 첫 저장이 나중 기준을 덮지 않게 */
    ended: rs.had != null && !rs.fix,
    mine: async (r: ReturnType<typeof ruleSet>) => rs.had != null && rs.had === await print(r),
    /** 열쇠에 남기고 답으로 보낼 기준(out)을 그대로 돌려준다 */
    keep: async <O>(r: ReturnType<typeof ruleSet>, out: O): Promise<O> => { await rs.keep(await print(r)); return out; },
  };
}
