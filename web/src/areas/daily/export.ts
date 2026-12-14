// 일일보고 › 월별 보고 '엑셀로 내보내기': 한 파일에 총계 · 날짜별 · 모든 줄 · 비용 지출 시트(설계 3-3 월별 7 · 대조표 2-3).
// 원본 월 총계 탭(전월 말일 → 당월 변화 → 당월 + 진단·수강료 가감액 + 그 달 모든 줄)과 같은 내용을 복사해 붙이지 않고 바로 만든다.
// 숫자는 숫자 칸으로(엑셀에서 바로 더할 수 있게). 화면과 같은 서버 응답(dailyMonth)만 쓴다 — 따로 셈하지 않음.
import { downloadXlsx, type Sheet } from "../../shared/core/xlsx";
import type { MonthResp } from "./range";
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
  return [{ name: "총계", rows: total }, { name: "날짜별", rows: byDay }, { name: "모든 줄", rows }, { name: "비용 지출", rows: exps }];
}
export const monthFileName = (m: MonthResp): string => `월별 보고_${m.month.slice(0, 7)}.xlsx`;
export const exportMonth = (m: MonthResp): void => downloadXlsx(monthFileName(m), monthSheets(m));
