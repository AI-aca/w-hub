// 실전특강 과목 선생님 — 학기 도중 바뀔 때 '누가 맡았나'를 정하는 한 곳(원장님 12-30 "학기마다 강사가 바뀔 수 있다"). 순수 계산(DB 없음).
//   과목 선생님은 날짜별 회차 칸마다 저장된다(class.session_cells.staff_id). 여기서는 그 칸들로 '지금 맡은 선생님' · '그 기간에 맡은 선생님'을 가른다.
import { type Alert, isOpen } from "./weekly_alerts.ts";

/** 그 날이 든 주의 월요일(YYYY-MM-DD) */
export function mondayOf(d: string): string {
  const t = Date.parse(`${d}T00:00:00Z`);
  return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10);
}

/** 지금 맡고 있는가. last = 그 선생님의 그 반 · 과목 마지막 수업 날, held = 그 반 · 과목이 오늘까지 한 마지막 수업 날(아직 없으면 null).
 *  마지막으로 수업한 주부터 뒤로 칸이 하나도 없으면 앞 선생님이다. 두 분이 번갈아 맡으면(남은 칸이 있음) 두 분 모두 지금 선생님 */
export const isNow = (last: string, held: string | null): boolean => !held || last >= mondayOf(held);

export interface TCell { subject_id: number; name: string; on_date: string }
/** 그 과목을 [from, to] 사이에 맡은 선생님 이름(처음 맡은 차례). L 은 날짜 차례.
 *  그 사이에 수업이 없던 과목은 to 앞의 마지막 수업 주에 맡은 선생님, 그것도 없으면 첫 수업 주의 선생님. 선생님을 정한 칸이 없으면 빈 줄 */
export function namesIn(L: TCell[], sub: number, from: string, to: string): string[] {
  const X = L.filter((x) => x.subject_id === sub), uniq = (a: TCell[]) => [...new Set(a.map((x) => x.name))];
  const hit = X.filter((x) => x.on_date >= from && x.on_date <= to);
  if (hit.length || !X.length) return uniq(hit);
  const at = mondayOf((X.filter((x) => x.on_date <= to).at(-1) ?? X[0]).on_date);
  return uniq(X.filter((x) => mondayOf(x.on_date) === at));
}

export interface Assign { class_id: number; subject_id: number; staff_id: string; /** 지금 맡고 있는가(lib/class_teacher.ts isNow) — false = 학기 도중 바뀐 앞 선생님 */ now: boolean }
/** 챙길 일이 남은 경보(대응 대기 · 기한 경과)가 앞 선생님 것이면 지금 맡은 선생님에게 넘긴다 — 앞 선생님 '내 담당'에 남지도, 아무에게도 안 가지도 않게(총괄 12-30).
 *  조치가 끝난 경보와 두 분이 함께 맡은 과목은 그대로 둔다 */
export function toNow(alerts: Alert[], assign: Assign[]): Alert[] {
  return alerts.map((a) => {
    const L = assign.filter((x) => x.subject_id === a.subject_id), mine = L.filter((x) => x.staff_id === a.staff_id);
    const gone = mine.some((x) => x.class_id === a.class_id && !x.now) || (mine.length > 0 && mine.every((x) => !x.now));
    const to = isOpen(a) && gone ? L.find((x) => x.class_id === a.class_id && x.now) : undefined;
    return to ? { ...a, staff_id: to.staff_id } : a;
  });
}
