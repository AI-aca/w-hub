// 모의고사 한 회를 실전특강 시험 계산(lib/exam_calc.ts examStats)이 받는 칸 · 점수 · 환산 비율로 바꾼다(순수 함수, DB 없음 — 읽기는 lib/class_mock.ts).
import { calc, type MockExam, ratioOk } from "./mock_calc.ts";
import type { EPart, EScore } from "./exam_calc.ts";

/** 잘못 저장된 환산 비율 글(예: '수학 "0"', 없으면 빈 목록). 저장 검사 · 모의고사 화면과 같은 규칙(ratioOk) */
export const badConv = (conv: { math?: unknown; sci?: unknown } | null | undefined): string[] =>
  ([["수학", conv?.math ?? "1.2"], ["과학", conv?.sci ?? "2/3"]] as [string, unknown][]).filter(([, v]) => !ratioOk(v)).map(([n, v]) => `${n} "${String(v)}"`);

/** 모의고사 한 회(계산 파일 입력 모양)를 칸·점수로. idBase: 칸 번호 시작(회차마다 겹치지 않게). sids: 응시 줄 차례의 학생 번호(보존용 기록 = null) */
export function mockParts(me: MockExam, sids: (string | null)[], idBase: number) {
  const k = calc({ ...me, students: me.students.map((s, i) => ({ ...s, name: s.name || `#${i}` })) });
  const parts: EPart[] = [];
  const at: { cat: "m" | "s"; i: number; id: number }[] = [];
  const add = (cat: "m" | "s", areas: string[], max: number[]) => areas.forEach((label, i) => {
    if (!(max[i] > 0)) return; // 문항이 없는 칸은 셈에 넣지 않는다(만점 0)
    const id = idBase + parts.length + 1;
    parts.push({ id, key: 0, label, category: cat === "m" ? "수학" : "과학", max: max[i], sort: parts.length });
    at.push({ cat, i, id });
  });
  add("m", k.mA, k.max.m);
  add("s", k.sA, k.max.s);
  const scores: EScore[] = [];
  k.rows.forEach((r, j) => {
    const sid = sids[j];
    if (!sid) return;
    for (const a of at) {
      const v = a.cat === "m" ? r.m[a.i] : r.s[a.i];
      if (v != null) scores.push({ part_id: a.id, student_id: sid, score: v, state: "응시", class_id: null });
    }
  });
  const bad = badConv(me.config.conv);
  return { parts, scores, conv: bad.length ? null : { km: k.km, ks: k.ks }, bad }; // 비율이 잘못되면 환산을 내지 않는다(exam_calc)
}
