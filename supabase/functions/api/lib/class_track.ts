// 반 이력 도구(순수 함수): lib/class_on.ts(주간 기록 화면과 같은 classOn·pausedOn·joinedOn)를 학생 번호로 부른다.
// 평가·시험·결과(areas/weekly/dashboard.ts examWorld)가 쓴다. 짜임 문서 6절.
import { classOn, joinedOn, liveMoves, type Member, pausedOn } from "./class_on.ts";

/** 반 이력(lib/class_on.ts — 주간 기록 화면과 같은 함수)을 학생 번호로 부르는 도구. 수강 등록이 없는 학생(특강 밖 응시자)은 반 없음 */
export function trackOf(mem: Map<string, Member>) {
  /** 그 날(upto)까지 있었던 반. 뒤에 옮긴 반은 넣지 않는다 — 이미 끝난 기간의 리포트에 나중 반의 과목이 0점으로 끼지 않게. upto 가 없으면 지난 반 모두 */
  const classesOf = (sid: string, upto = "9999-12-31"): number[] => {
    const x = mem.get(sid);
    if (!x) return [];
    const s = new Set<number>(), L = liveMoves(x.moves).sort((a, b) => a.on_date.localeCompare(b.on_date) || a.id - b.id);
    const next = L.find((m) => m.on_date > upto); // 그 날 뒤 첫 줄: 그 줄의 옛 반 = 그 날의 반(입반이면 null = 아직 반에 없음)
    const cur = next ? next.from_class : x.e.class_id;
    if (cur != null) s.add(cur);
    for (const m of L) { if (m.on_date > upto) break; if (m.from_class != null) s.add(m.from_class); if (m.to_class != null) s.add(m.to_class); }
    return [...s];
  };
  return {
    classOn: (sid: string, d: string): number | null => { const x = mem.get(sid); return x ? classOn(x.e, x.moves, d) : null; },
    pausedOn: (sid: string, d: string): boolean => { const x = mem.get(sid); return x ? pausedOn(x.e, x.moves, d) : false; },
    classesOf,
    /** 그 날 반에 옮겨 온 표시('10-18 W2에서') */
    movedIn: (sid: string, d: string): { on_date: string; from_class: number | null } | null => {
      const x = mem.get(sid);
      const c = x ? classOn(x.e, x.moves, d) : null;
      const j = x && c != null ? joinedOn(x.moves, c, d) : null;
      return j ? { on_date: j.on_date, from_class: j.from_class } : null;
    },
  };
}
