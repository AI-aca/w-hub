// 모의고사 학년도의 기간 글과 '기간 밖' 알림(총괄 2027-01-01). 막지 않고 알리기만 한다 — 지난 시험을 늦게 넣는 일도 있다.
//   기간은 원장님 말씀(2026-12-30): N학년도 = N−2년 9월 ~ N−1년 7월. 말씀에 없는 8월은 새 학년도 쪽으로 보아 알리지 않는다(year_pick.ts MOCK_YEAR_MONTH). 화면과 서버가 같이 쓴다(web shared/core/mock_year.ts).
import { josa } from "./josa.ts";
import { mockSchoolYear } from "./year_pick.ts";

/** '2028학년도는 2026년 9월 ~ 2027년 7월' */
export const yearSpan = (year: number): string => `${year}학년도는 ${year - 2}년 9월 ~ ${year - 1}년 7월`;
const inYear = (year: number, day: string): boolean => mockSchoolYear(new Date(`${day}T00:00:00+09:00`)) === year;
const today = (now: Date): string => new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

/** 시행일이 그 학년도의 기간 밖이면 알림 한 줄(안이거나 시행일이 없으면 빈 글) */
export const dayOut = (year: number, day: string | null | undefined): string =>
  !day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || inYear(year, day) ? "" : `시행일 ${josa(day, "은")} 이 시험의 학년도 기간 밖입니다(${yearSpan(year)}). 시행일의 연도와 학년도를 확인하세요.`;
/** 새 시험(시행일이 아직 없음)의 학년도에 오늘이 들지 않으면 알림 한 줄 */
export const newOut = (year: number, now: Date = new Date()): string =>
  inYear(year, today(now)) ? "" : `오늘(${today(now)})은 고른 학년도의 기간 밖입니다(${yearSpan(year)}). 지난 시험이나 앞으로 볼 시험을 넣는 것이 아니면 학년도를 확인하세요.`;
