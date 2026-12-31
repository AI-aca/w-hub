// 반 이력 도구(순수 함수): lib/class_on.ts(주간 기록 화면과 같은 classOn·pausedOn·joinedOn)를 학생 번호로 부른다.
// 평가·시험·결과(areas/weekly/dashboard.ts examWorld)가 쓴다. 짜임 문서 6절.
import { classFor, classOn, joinedOn, type Member, pausedOn } from "./class_on.ts";

/** 반 이력(lib/class_on.ts — 주간 기록 화면과 같은 함수)을 학생 번호로 부르는 도구. 수강 등록이 없는 학생(특강 밖 응시자)은 반 없음 */
export function trackOf(mem: Map<string, Member>) {
  return {
    classOn: (sid: string, d: string): number | null => { const x = mem.get(sid); return x ? classOn(x.e, x.moves, d) : null; },
    /** 그날 과학 과목의 반(과학 반 — 비면 지금 반) */
    sciOn: (sid: string, d: string): number | null => { const x = mem.get(sid); return x ? classFor(x, d, true) : null; },
    /** 그날 과학 반이 지금 반과 다를 때만 싣는 칸(글로 '수학 W1 · 과학 W2'를 적는 자리) */
    sciMark: (sid: string, d: string): { sci_class_id?: number } => { const x = mem.get(sid), k = x?.sci?.length ? classFor(x, d, true) : null; return k != null && k !== classOn(x!.e, x!.moves, d) ? { sci_class_id: k } : {}; },
    /** 과학 반 이력이 있는 학생이 하나라도 있는가(없으면 과학 반을 따로 셀 일이 없다) */
    split: [...mem.values()].some((x) => !!x.sci?.length),
    pausedOn: (sid: string, d: string): boolean => { const x = mem.get(sid); return x ? pausedOn(x.e, x.moves, d) : false; },
    /** 그 날 반에 옮겨 온 표시('10-18 W2에서') */
    movedIn: (sid: string, d: string): { on_date: string; from_class: number | null } | null => {
      const x = mem.get(sid);
      const c = x ? classOn(x.e, x.moves, d) : null;
      const j = x && c != null ? joinedOn(x.moves, c, d) : null;
      return j ? { on_date: j.on_date, from_class: j.from_class } : null;
    },
  };
}

/** 반 칸 하나: 날짜 · 반 · 과목 */
export interface SubCell { on_date: string; class_id: number; subject_id: number | null }
/** 학생이 듣는 과목(기록이 없어도 0점 항목으로 세는 과목). cells = 학기 수업 칸(날짜 차례), upto = 그 날까지, today = 오늘.
 *  학기 처음부터(또는 처음 들어온) 반: 그 반 시간표의 과목 모두(전과 같음).
 *  옮겨 간 반: 옮긴 뒤 그 반에 있는 동안 그 과목 수업 날이 한 번이라도 지난 과목만(원장님 답 12-24, 항목 185 — 옮긴 그날 새 과목이 0점으로 들어가 점수가 내려가던 것).
 *  과학 과목(isSci)은 과학 반 시간표에서 같은 규칙으로 본다(0061 — 과학 반이 비면 지금 반과 같음).
 *  그 과목에 기록을 넣었으면 수업 당일에도 셈이 기록으로 센다(weekly_eval evaluate) */
export function subjectsOn(track: Pick<ReturnType<typeof trackOf>, "classOn"> & Partial<Pick<ReturnType<typeof trackOf>, "sciOn">>, sid: string, cells: readonly SubCell[], upto: string, today: string, isSci?: (sub: number) => boolean): number[] {
  if (isSci && track.sciOn) {
    // 과학 과목만 과학 반으로 한 번 더 센다(첫 반 · 옮겨 간 반 규칙이 저마다)
    return [...subjectsOn(track, sid, cells, upto, today).filter((x) => !isSci(x)), ...subjectsOn({ classOn: track.sciOn }, sid, cells, upto, today).filter(isSci)];
  }
  const L = cells.filter((x) => x.on_date <= upto), out = new Set<number>(), at = new Map<string, number | null>();
  const on = (d: string) => { if (!at.has(d)) at.set(d, track.classOn(sid, d)); return at.get(d)!; };
  // 첫 반 = 학기 첫 수업 날의 반. 그날 반이 없었으면 처음으로 반이 생긴 수업 날의 반, 수업 날에 한 번도 없었으면 지금(그 날) 반
  const first = L.map((x) => on(x.on_date)).find((k) => k != null) ?? on(upto);
  for (const x of L) if (x.subject_id != null && (x.class_id === first || (x.on_date < today && x.class_id === on(x.on_date)))) out.add(x.subject_id);
  return [...out];
}
