// 주간 기록의 빈 과제 칸을 기본값으로 읽는다(원장님 답 12-31 "아무 내용도 없는 거는 기본값으로" · "기본이 B입니다" · "결석했으면 과제도 D입니다. 안한겁니다").
//   저장하지 않고 셈과 화면에서만 친다 — 결석을 넣고 풀면 저절로 D 와 넣은 값(없으면 B)으로 바뀌고, 저장된 과제는 그대로 남는다.
//   한 수업 칸(회차 × 반)에 기록이 하나라도 있을 때만: 그날 그 반이던 학생(휴회 빼고) 모두. 아무것도 넣지 않은 수업은 세지 않는다.
//   복습 테스트 점수나 옮겨 온 횟수만 있는 학생도 석차에 들므로 채운다(also — 기준은 lib/week_has.ts 하나).
//   이 학기에 기록이 하나도 없는 학생(넣었다가 모두 비워 빈 줄만 남은 학생 포함)은 채우지 않는다 — '기록 없음'(석차에서 뺌) 그대로.
//   출결 · 교재 · 태도 · 노트의 빈칸은 셈이 이미 출석 · 가져옴 · 0회로 읽고, 테스트 빈칸은 안 본 것이라 여기서 채우지 않는다.
import { FILLED } from "./week_has.ts";

/** 한 칸의 과제: 결석이면 D, 비었으면 B, 아니면 넣은 값(화면 web class/week_state.ts hwOf 와 같은 규칙) */
export const hwOf = (hw: string | null | undefined, att: string | null | undefined): string => (att === "결석" ? "D" : hw || "B");

interface Rec { session_id: number; class_id: number; student_id: string; subject_id: number | null; hc: boolean; att: string | null; book: boolean | null; beh: number | null; nt: number | null; hw: string | null; act_g: string | null; act: number | null; test: number | null;
  /** 기록 줄이 없어 기본값으로만 만든 줄 — 과제 셈에만 들고 '기록 있음'으로는 세지 않는다 */
  auto?: true }
interface Day { classOn: (sid: string, d: string) => number | null; /** 그날의 과학 반(0060) */ sciOn?: (sid: string, d: string) => number | null; pausedOn: (sid: string, d: string) => boolean }
/** 학기 기록에 과제 기본값을 채운다. cells = 학기 수업 칸, students = 과정 수강생, sci = 과학 반으로 보는 과목(0060 — 따로 두지 않는 과정은 빔), also = 주간 기록 줄이 없어도 기록이 있는 학생(week_has.ts otherHas) */
export function withDefaults<R extends Rec>(records: R[], cells: readonly { session_id: number; class_id: number; subject_id: number | null; on_date: string }[], students: readonly string[], day: Day, sci?: ReadonlySet<number>, also: Iterable<string> = []): R[] {
  const key = (s: number, k: number) => `${s}|${k}`, on = new Map<string, Set<string>>(), has = new Set<string>(also);
  for (const r of records) if (FILLED(r)) { const k = key(r.session_id, r.class_id); has.add(r.student_id); if (!on.has(k)) on.set(k, new Set()); }
  const at = new Map(cells.map((c) => [c.session_id, c.on_date]));
  const out = records.map((r) => {
    const s = on.get(key(r.session_id, r.class_id));
    if (!s || !has.has(r.student_id)) return r;
    s.add(r.student_id);
    return day.pausedOn(r.student_id, at.get(r.session_id) ?? "") ? r : { ...r, hw: hwOf(r.hw, r.att) };
  });
  // 날마다 반 → 그날 있던 학생(휴회 뺌)을 한 번만 셈. 과학 과목은 과학 반으로 따로
  const days = new Map<string, Map<number, string[]>>();
  const roster = (d: string, bySci: boolean) => {
    const on = bySci && day.sciOn ? day.sciOn : day.classOn, key = bySci ? `${d}|sci` : d;
    let m = days.get(key);
    if (!m) {
      days.set(key, m = new Map());
      for (const id of students) if (has.has(id)) { const k = on(id, d); if (k != null && !day.pausedOn(id, d)) m.set(k, [...(m.get(k) ?? []), id]); }
    }
    return m;
  };
  for (const c of cells) {
    const had = c.subject_id == null ? undefined : on.get(key(c.session_id, c.class_id));
    if (had) for (const id of roster(c.on_date, c.subject_id != null && !!sci?.has(c.subject_id)).get(c.class_id) ?? []) if (!had.has(id))
      out.push({ session_id: c.session_id, class_id: c.class_id, student_id: id, subject_id: c.subject_id, hc: true, att: null, book: null, beh: null, nt: null, hw: "B", act_g: null, act: null, test: null, auto: true } as R);
  }
  return out;
}
