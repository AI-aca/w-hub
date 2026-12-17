// 일일보고 › 월별 보고 '엑셀로 내보내기': 한 파일에 총계 · 날짜별 · 모든 줄 · 비용 지출 시트(설계 3-3 월별 7 · 대조표 2-3). 주별은 아래 weekSheets.
// 원본 월 총계 탭(전월 말일 → 당월 변화 → 당월 + 진단·수강료 가감액 + 그 달 모든 줄)과 같은 내용을 복사해 붙이지 않고 바로 만든다.
// 숫자는 숫자 칸으로(엑셀에서 바로 더할 수 있게). 화면과 같은 서버 응답(dailyMonth)만 쓴다 — 따로 셈하지 않음.
import { downloadXlsx, type Sheet } from "../../shared/core/xlsx";
import type { DayRow, MonthResp, WeekResp } from "./range";
import { COURSE_KO, type Counts, TYPE_KO } from "./state";

const K: [keyof Counts, string][] = [["regular", "정규"], ["special", "특강"], ["separate", "별도"], ["total", "계"]];
const of = (c: Counts | null, k: keyof Counts): number | string => (c ? c[k] : "");
export const monthTitle = (month: string): string => `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`;

export function monthSheets(m: MonthResp): Sheet[] {
  const r = m.report;
  const total: Sheet["rows"] = [
    ["월별 보고", monthTitle(m.month)],
    [],
    ["학생수"],
    ["구분", "전월 말일 학생수", "신규 및 재등록", "퇴원 및 휴원", "계", "당월 학생수"],
    ...K.map(([k, l]) => [l, of(r.prev, k), r.inc[k], r.dec[k], r.change[k], of(r.cur, k)]),
    ...(m.needs_start ? [["시작 기준값이 아직 없어 학생수는 비어 있습니다."]] : !r.cur ? [[`이 달은 시작 기준값(${m.start})보다 앞이라 학생수는 비어 있습니다.`]] : []),
    [],
    ["진단 수", r.diag],
    ["진단비", r.diagFee],
    ["가등록 수", r.pre],
    ["비용 지출", r.expense],
    [],
    ["월별 수강료 가감액(원)"],
    ["구분", "신규 및 재등록", "퇴원 및 휴원", "계"],
    ...K.map(([k, l]) => [l, r.feeIn[k], r.feeOut[k], r.feeNet[k]]),
  ];
  const byDay: Sheet["rows"] = [
    ["날짜", "요일", "전일 학생수", "신규 및 재등록", "퇴원 및 휴원", "당일 학생수", "진단", "진단비", "가등록", "비용 지출", "기준값"],
    ...m.days.map((d) => [d.day, d.weekday_ko, of(d.prev, "total"), d.inc.total, d.dec.total, of(d.cur, "total"), d.diag, d.diag_fee, d.pre, d.expense, d.baseline ? "맞춤" : ""]),
  ];
  const rows: Sheet["rows"] = [
    ["날짜", "구분", "유형", "학생", "학교", "학년", "학급", "금액", "기록"],
    ...m.rows.map((e) => [e.day, TYPE_KO[e.type], e.course ? COURSE_KO[e.course] : "", e.student_name, e.school_name, e.grade ?? "", e.class_name, e.amount ?? "", e.memo]),
  ];
  const exps: Sheet["rows"] = [["날짜", "구분", "금액", "내용"], ...m.expenses.map((x) => [x.day, x.method, x.amount, x.note])];
  // 머리 줄 하나(굵게 · 틀 고정). 총계는 여러 덩어리를 쌓은 짜임 시트라 꾸미지 않음
  return [{ name: "총계", rows: total }, { name: "날짜별", rows: byDay, head: 1 }, { name: "모든 줄", rows, head: 1 }, { name: "비용 지출", rows: exps, head: 1 }];
}
export const monthFileName = (m: MonthResp): string => `월별 보고_${m.month.slice(0, 7)}.xlsx`;
export const exportMonth = (m: MonthResp): void => downloadXlsx(monthFileName(m), monthSheets(m));

/** 주별 '요일별' 표의 요일: 월~토, 일요일은 기록이 있을 때만(대조표 2-4) — 화면 표와 엑셀이 같은 요일을 쓴다 */
export const weekDays = (w: WeekResp): DayRow[] => w.days.filter((d) => d.weekday !== 0 || d.has_records);

/** 주별 보고 '엑셀로 내보내기'(총괄 결정 D3, 12-17): 화면에 보이는 그 주의 값만 — 총계(학생수 세 덩어리 + 진단·가등록·비용) · 요일별.
 *  화면과 같은 서버 응답(dailyWeek)만 쓴다 — 따로 셈하지 않음. 숫자는 숫자 칸으로 */
export function weekSheets(w: WeekResp): Sheet[] {
  const r = w.report, days = weekDays(w);
  const total: Sheet["rows"] = [
    ["주별 보고", `${w.from} ~ ${w.to}`],
    [],
    ["학생수"],
    ["구분", "주 시작 전 학생수", "신규 및 재등록", "퇴원 및 휴원", "계", "주 끝 학생수"],
    ...K.map(([k, l]) => [l, of(r.prev, k), r.inc[k], r.dec[k], r.change[k], of(r.cur, k)]),
    ...(w.needs_start ? [["시작 기준값이 아직 없어 학생수는 비어 있습니다."]] : !r.cur ? [[`이 주는 시작 기준값(${w.start})보다 앞이라 학생수는 비어 있습니다.`]] : []),
    [],
    ["진단 수", r.diag],
    ["진단비", r.diagFee],
    ["가등록 수", r.pre],
    ["비용 지출", r.expense],
  ];
  const by = (group: string, pick: (d: DayRow | null) => Counts) => K.map(([k, l]) => [group, l, ...days.map((d) => pick(d)[k]), pick(null)[k]]);
  const one = (label: string, v: (d: DayRow | null) => number) => ["그 밖", label, ...days.map((d) => v(d)), v(null)];
  const byDay: Sheet["rows"] = [
    ["묶음", "구분", ...days.map((d) => `${d.day} (${d.weekday_ko})`), "계"],
    ...by("신규 및 재등록", (d) => (d ? d.inc : r.inc)),
    ...by("퇴원 및 휴원", (d) => (d ? d.dec : r.dec)),
    one("진단(건)", (d) => (d ? d.diag : r.diag)),
    one("가등록(명)", (d) => (d ? d.pre : r.pre)),
    one("비용 지출(원)", (d) => (d ? d.expense : r.expense)),
  ];
  return [{ name: "총계", rows: total }, { name: "요일별", rows: byDay, head: 1 }];
}
export const weekFileName = (w: WeekResp): string => `주별 보고_${w.from}.xlsx`;
export const exportWeek = (w: WeekResp): void => downloadXlsx(weekFileName(w), weekSheets(w));
