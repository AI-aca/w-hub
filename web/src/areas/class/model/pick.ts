// 실전특강 다시 짜기 — 화면이 고른 것(학기·반·과목·주): 기본값 · 바로잡기 · 주 넘기기 · 주소 글 · 늦게 온 응답 버리기. 순수 함수.
//   기본(짜임 문서 1절): 처음엔 내가 맡은 반·과목, 주는 오늘이 든 주(주 사이면 막 지난 주, 학기 전이면 첫 주).
//   목록에서 빠진 값(숨긴 반·지운 주차 등)은 버리고 기본으로 — 없는 번호로 서버를 부르지 않는다.
import type { Week } from "./types.ts";

export interface Pick { termId: number; classId: number; subjectId: number; weekId: number }
export interface PickSrc {
  classes: { id: number; active?: boolean }[]; subjects: { id: number; active?: boolean }[]; weeks: Week[];
  /** 내가 맡은 반·과목(입력 현황 cols 가운데 staff_id = me_staff) — 앞의 것부터 */
  mine?: { class_id: number; subject_id: number }[];
}

/** 오늘이 든 주. 주 사이(앞 주 끝 ~ 다음 주 시작 전)면 막 지난 주, 학기 전이면 수업이 있는 첫 주. 수업이 하나도 없으면 첫 주, 주차가 없으면 null */
export function weekFor(weeks: Week[], today: string): number | null {
  const dated = weeks.filter((w) => w.from != null);
  const begun = dated.filter((w) => w.from! <= today);
  return (begun.at(-1) ?? dated[0] ?? weeks[0])?.id ?? null;
}

const live = <T extends { id: number; active?: boolean }>(xs: T[]) => xs.filter((x) => x.active !== false);

/** 고른 값을 목록에 맞춘다. 반·과목이 둘 다 비었거나 틀리면 내 칸(mine)의 첫 짝, 없으면 목록 첫째. 주는 틀리면 weekFor. 값이 없으면 0 */
export function fixPick(p: Partial<Pick>, src: PickSrc, today: string, termId: number): Pick {
  const cs = live(src.classes), ss = live(src.subjects);
  const okC = cs.some((c) => c.id === p.classId), okS = ss.some((s) => s.id === p.subjectId);
  let classId = okC ? p.classId! : 0, subjectId = okS ? p.subjectId! : 0;
  if (!okC || !okS) {
    const m = (src.mine ?? []).find((x) => (okC ? x.class_id === classId : cs.some((c) => c.id === x.class_id)) && (okS ? x.subject_id === subjectId : ss.some((s) => s.id === x.subject_id)));
    if (m) { classId = m.class_id; subjectId = m.subject_id; }
  }
  if (!classId) classId = cs[0]?.id ?? 0;
  if (!subjectId) subjectId = ss[0]?.id ?? 0;
  const weekId = src.weeks.some((w) => w.id === p.weekId) ? p.weekId! : weekFor(src.weeks, today) ?? 0;
  return { termId: p.termId === termId ? p.termId : termId, classId, subjectId, weekId };
}

/** 앞(-1)·뒤(+1) 주. 끝이면 null(단추를 끈다) */
export function stepWeek(weeks: Week[], weekId: number, d: -1 | 1): number | null {
  const i = weeks.findIndex((w) => w.id === weekId);
  if (i < 0) return null;
  return weeks[i + d]?.id ?? null;
}

/** 주 머리 글: '6주차 10-04 (일)' — 날짜가 없으면 이름만 */
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
export function weekTitle(w: Week, onDate?: string | null): string {
  const d = onDate ?? w.from;
  if (!d) return w.label;
  return `${w.label} ${d.slice(5)} (${DOW[new Date(d + "T00:00:00Z").getUTCDay()]})`;
}

/** 주소 글(새로 고침·뒤로 가기에도 같은 칸) — t·c·s·w */
export function pickQuery(p: Pick): string {
  return new URLSearchParams({ t: String(p.termId), c: String(p.classId), s: String(p.subjectId), w: String(p.weekId) }).toString();
}
export function parsePick(q: string): Partial<Pick> {
  const u = new URLSearchParams(q.startsWith("?") ? q.slice(1) : q);
  const n = (k: string) => { const v = Number(u.get(k)); return Number.isInteger(v) && v > 0 ? v : undefined; };
  const out: Partial<Pick> = {};
  const t = n("t"), c = n("c"), s = n("s"), w = n("w");
  if (t) out.termId = t; if (c) out.classId = c; if (s) out.subjectId = s; if (w) out.weekId = w;
  return out;
}

/** 늦게 온 응답 버리기: 받기 시작마다 start() → 응답 뒤 still() 가 거짓이면 그 사이 다른 것을 골랐으니 버린다 */
export function latest() {
  let n = 0;
  return { start() { const my = ++n; return { still: () => my === n }; } };
}
