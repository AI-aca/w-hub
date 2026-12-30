import { kstDay } from "../../shared/core/kst.ts"; // 서버 시험(Deno, tests/server/diag_dates_test.ts)도 이 파일을 불러서 확장자를 붙임
// 온라인 진단 화면들이 함께 쓰는 응시 날짜 규칙(채점 관리 · 응시 기록 · 성적표). 모두 한국 날짜 기준 — 이 PC 의 시간대와 상관없이 같은 응시는 같은 해·같은 '최근'.
//   응시일(test_date, 날짜 글자) 그대로 → 없으면 제출 시각 → 없으면 시작 시각을 한국 시각의 날짜로. 서버 통계(areas/diag/stats.ts 의 year)와 같은 차례(test_date → 제출).
//   원본: 응시 연도 = 응시일의 해 · 최근 1개월 = 오늘에서 달을 하나 뺀 날 이후(날짜가 없으면 뺌).

/** 시각 → 한국 날짜 'YYYY-MM-DD'(못 읽으면 "") */
export const seoulDay = (d: Date): string => (Number.isNaN(d.getTime()) ? "" : kstDay(d)); // 한국 날짜 한 곳(shared/core/kst)

export interface DatedRow { test_date?: string | null; submitted_at?: string | null; started_at?: string | null }
/** 응시 날짜(한국 'YYYY-MM-DD', 없으면 "") */
export function diagDay(r: DatedRow): string {
  if (r.test_date && /^\d{4}-\d{2}-\d{2}/.test(String(r.test_date))) return String(r.test_date).slice(0, 10);
  const at = r.submitted_at || r.started_at;
  return at ? seoulDay(new Date(at)) : "";
}
/** 응시 연도('YYYY', 없으면 "") */
export const diagYear = (r: DatedRow): string => diagDay(r).slice(0, 4);
/** 목록의 응시 연도들(새 해 먼저) */
export const diagYears = (rows: DatedRow[]): string[] => [...new Set(rows.map(diagYear).filter((y) => /^\d{4}$/.test(y)))].sort((a, b) => b.localeCompare(a));
/** 한국 오늘에서 달을 하나 뺀 날('YYYY-MM-DD'). 달 빼기는 한국 날짜 글자로 한다 — 이 PC 시간대의 달력으로 빼면 달 끝에 하루~사흘 어긋난다(검수 Rv282 3).
 *  넘치는 날은 원본(한국 PC 의 setMonth)과 같게 다음 달로 넘긴다: 3월 31일 → '2월 31일' → 3월 3일(윤년이면 3월 2일). */
export function monthAgo(now: Date = new Date()): string {
  const [y, m, d] = seoulDay(now).split("-").map(Number);
  return new Date(Date.UTC(y, m - 2, d)).toISOString().slice(0, 10);
}
/** 응시 날짜가 한 달 안(한국 날짜로 오늘에서 달을 하나 뺀 날 이후). now 는 시험용 */
export function diagRecent(r: DatedRow, now: Date = new Date()): boolean {
  const d = diagDay(r);
  return !!d && d >= monthAgo(now);
}
/** 목록을 처음 열 때 '최근 1개월만'을 켤지: 최근 1개월 응시가 없고 그 앞에는 있으면 끈 채로 연다(빈 목록이 먼저 보이지 않게, 12-30). 사람이 칸을 누른 뒤에는 묻지 않는다 */
export const recentOn = (rows: DatedRow[], now: Date = new Date()): boolean => !rows.length || rows.some((r) => diagRecent(r, now));
