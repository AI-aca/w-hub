/// <reference lib="dom" />
// 일일보고서 옮기기 시험 공용: 옛 시트 짜임을 흉내 낸 가상 엑셀 만들기(모든 이름·학교·금액은 가상). daily_sheet_test.ts · daily_test.ts 가 쓴다.
import { readXlsx } from "../../web/src/shared/core/xlsx_read.ts";
import { type Sheet, xlsxBytes } from "../../web/src/shared/core/xlsx.ts";

export type V = string | number | null;
const WD = "일월화수목금토";
export const KO = { in: "신규/재등록", out: "퇴원/휴원", diag: "진단", pre: "가등록(등록예약)" } as const;
export const CO = ["정규", "특강", "별도"] as const;
const HEAD = ["월", "일", "구분", "유형", "학생명", "학교명", "학년", "학급명", "수강료IN", "수강료OUT", "기타 기록"];
export interface Line { kind: keyof typeof KO; course: number | null; name: string; school: string; grade: V; cls: string; fin: V; fout: V; memo: string }
export interface Day { day: string; lines: Line[]; exp: [string, V, string][]; blankRows?: number; diagBlank?: boolean }

export function rng(seed: number) { let x = seed >>> 0; return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 2 ** 32; }; }
const wd = (d: string) => { const [y, m, dd] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, dd)).getUTCDay(); };
export const tabName = (d: string) => `${d.slice(5, 7)}${d.slice(8, 10)}(${WD[wd(d)]})`;

/** 하루 탭 한 장(시트 방식: 전일 = 앞 탭 당일을 옮겨 적음, 변화 = 줄 수, 진단수·가등록생수 = 줄 수) */
export function dayTab(d: Day, prev: number[]): { sheet: Sheet; cur: number[] } {
  const inc = CO.map((_, c) => d.lines.filter((l) => l.kind === "in" && l.course === c).length);
  const dec = CO.map((_, c) => d.lines.filter((l) => l.kind === "out" && l.course === c).length);
  const cur = prev.map((p, c) => p + inc[c] - dec[c]);
  const diag = d.lines.filter((l) => l.kind === "diag").length, pre = d.lines.filter((l) => l.kind === "pre").length;
  const rows: V[][] = [
    [`26년 ${Number(d.day.slice(5, 7))}월 ${Number(d.day.slice(8))}일(${WD[wd(d.day)]})`],
    ["숫자 계산 : 노란색 칸만 수기 입력"],
    ["", "전일 학생수", "신규 및 재등록", "퇴원 및 휴원", "당일 학생수", "", "당일 진단수", d.diagBlank ? "" : diag, "", "비용 지출"],
    ["", "", "", "", "", "", "당일 진단비", diag * 20000, "", "구분", "금액", "내용(간략히)"],
    ...CO.map((n, c) => ["" + n, prev[c], inc[c], dec[c], cur[c], "", c === 0 ? "당일 가등록생수" : "", c === 0 ? pre : "", "", ...(d.exp[c] ?? ["", "", ""])] as V[]),
    ["계", prev[0] + prev[1] + prev[2], 0, 0, cur[0] + cur[1] + cur[2], "", "", "", "", ...(d.exp[3] ?? ["", "", ""])],
    [], [],
    ["직접(수기) 입력"],
    ["[정규] 정규 수업 [특강] 가상특강 [별도] 가상수업 * 진단은 유형 선택하지 말 것!"],
    HEAD,
  ];
  const [, mm, dd] = d.day.split("-").map(Number);
  for (const l of d.lines) rows.push([mm, dd, KO[l.kind], l.course == null ? "" : CO[l.course], l.name, l.school, l.grade, l.cls, l.fin, l.fout, l.memo]);
  for (let i = 0; i < (d.blankRows ?? 0); i++) rows.push([mm, dd]);
  return { sheet: { name: tabName(d.day), rows }, cur };
}

/** 총계 탭(달). 실제 짜임은 미확인(대조표 6-1) — 하루 탭과 같은 꼴(글자 줄 + 유형 줄)로 흉내 낸다. bare = 숫자 칸 없이 제목만(못 찾음 시험) */
export function totalTab(month: string, days: Day[], start: number[], end: number[], bare = false): Sheet {
  const name = `${month.slice(2, 4)}${month.slice(5, 7)} 총계`;
  if (bare) return { name, rows: [["가상 총계"]] };
  const all = days.flatMap((d) => d.lines);
  const per = (f: (l: Line, c: number) => number) => CO.map((_, c) => all.reduce((a, l) => a + f(l, c), 0));
  const inc = per((l, c) => (l.kind === "in" && l.course === c ? 1 : 0)), dec = per((l, c) => (l.kind === "out" && l.course === c ? 1 : 0));
  const fin = per((l, c) => (l.kind === "in" && l.course === c ? Number(l.fin ?? 0) : 0)), fout = per((l, c) => (l.kind === "out" && l.course === c ? Number(l.fout ?? 0) : 0));
  const diag = all.filter((l) => l.kind === "diag").length;
  const sum = (a: number[]) => a[0] + a[1] + a[2];
  return { name, rows: [
    [`26년 ${Number(month.slice(5, 7))}월 총계`], [],
    ["", "전월 말일 학생수", "신규 및 재등록", "퇴원 및 휴원", "당월 학생수", "", "당월 진단수", diag],
    ["", "", "", "", "", "", "진단비", diag * 20000],
    ...CO.map((n, c) => [n, start[c], inc[c], dec[c], end[c]] as V[]),
    ["계", sum(start), sum(inc), sum(dec), sum(end)],
    [], ["월별 수강료 가감액"], ["구분", "신규 및 재등록", "퇴원 및 휴원", "계"],
    ...CO.map((n, c) => [n, fin[c], fout[c], fin[c] - fout[c]] as V[]),
    ["계", sum(fin), sum(fout), sum(fin) - sum(fout)],
  ] };
}

/** 주 하나의 숫자(시트 방식: 날짜 탭의 변화를 옮겨 적고 주 끝 = 마지막 탭의 당일). days 는 월~토 여섯 칸, null = 탭 없는 날(빈칸) */
export interface Week { title: string; mon: string; inc: (number[] | null)[]; dec: (number[] | null)[]; end: number[] }
const plus = (d: string, n: number) => { const [y, m, dd] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, dd + n)).toISOString().slice(0, 10); };
/** 여러 달 날짜 탭 → 주마다 숫자(달을 걸친 주는 자르지 않음) */
export function weeksOf(days: Day[], start: number[]): Week[] {
  const by = new Map(days.map((d) => [d.day, d])), out: Week[] = [], md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}(${WD[wd(d)]})`;
  let cur = [...start];
  const first = days[0].day, last = days[days.length - 1].day;
  for (let mon = plus(first, -((wd(first) + 6) % 7)); mon <= last; mon = plus(mon, 7)) {
    const w: Week = { title: `${md(mon)}~${md(plus(mon, 5))}`, mon, inc: [], dec: [], end: cur };
    for (let i = 0; i < 6; i++) {
      const d = by.get(plus(mon, i)), n = (k: "in" | "out") => CO.map((_, c) => d!.lines.filter((l) => l.kind === k && l.course === c).length);
      w.inc.push(d ? n("in") : null); w.dec.push(d ? n("out") : null);
      if (d) { const a = n("in"), b = n("out"); cur = cur.map((x, c) => x + a[c] - b[c]); }
    }
    w.end = cur; out.push(w);
  }
  return out;
}
/** 주간 변화 탭. 실제 짜임은 미확인(대조표 6-1) — 있을 법한 네 가지로 흉내 낸다:
 *  down = 덩어리가 아래로, 요일이 칸·유형이 줄 · side = 덩어리가 옆으로 · one = 구분과 유형이 한 칸에 이어짐 · days = 요일이 줄, 구분(합친 칸)·유형이 칸 */
export type WeekShape = "down" | "side" | "one" | "days";
export function weeklyTab(weeks: Week[], shape: WeekShape): Sheet {
  const T = [...CO, "계"], D = ["월", "화", "수", "목", "금", "토"], tot = (a: number[] | null): V[] => (a ? [...a, a[0] + a[1] + a[2]] : ["", "", "", ""]);
  const block = (w: Week): V[][] => {
    const inc = w.inc.map(tot), dec = w.dec.map(tot), end = tot(w.end);
    if (shape === "days") return [[w.title], ["", KO.in, "", "", "", KO.out], ["요일", ...T, ...T], ...D.map((d, i) => [d, ...inc[i], ...dec[i]] as V[]), ["주 끝 학생수", ...end]];
    if (shape === "one") return [[w.title, ...D, "주 끝 학생수"], [KO.in], ...T.map((t, k) => [t, ...inc.map((x) => x[k]), end[k]] as V[]), [KO.out], ...T.map((t, k) => [t, ...dec.map((x) => x[k])] as V[])];
    return [[w.title], ["구분", "유형", ...D, "계"], ...T.map((t, k) => [k ? "" : KO.in, t, ...inc.map((x) => x[k]), ""] as V[]), ...T.map((t, k) => [k ? "" : KO.out, t, ...dec.map((x) => x[k]), ""] as V[]),
      ...T.map((t, k) => [k ? "" : "학생수", t, end[k]] as V[])];
  };
  const rows: V[][] = [["가상 주간 변화"], []];
  if (shape !== "side") { for (const w of weeks) rows.push(...block(w), []); return { name: "주간 변화", rows }; }
  weeks.forEach((w, i) => block(w).forEach((r, y) => { const row = rows[2 + y] ??= []; while (row.length < i * 10) row.push(""); row.push(...r); }));
  return { name: "주간 변화", rows };
}

/** 한 달 파일: 총계 · 양식 · 날짜 탭(최근 날이 앞) · 주간 변화 */
export function monthFile(month: string, days: Day[], start: number[], o: { bareTotal?: boolean; weekly?: Sheet } = {}): { sheets: Sheet[]; end: number[] } {
  let prev = start;
  const tabs: Sheet[] = [];
  for (const d of days) { const t = dayTab(d, prev); tabs.push(t.sheet); prev = t.cur; }
  return { sheets: [totalTab(month, days, start, prev, o.bareTotal), { name: "양식", rows: [HEAD] }, ...tabs.reverse(), o.weekly ?? { name: "주간 변화", rows: [["가상"]] }], end: prev };
}

/** 가상 자료: 영업일(월~토, 무작위로 쉬는 날)마다 0~12줄, 한 날은 40줄 */
export function genDays(month: string, rand: () => number, big: string | null): Day[] {
  const out: Day[] = [];
  const [y, m] = month.split("-").map(Number);
  for (let d = 1; d <= 31; d++) {
    const day = `${month}-${String(d).padStart(2, "0")}`;
    if (new Date(Date.UTC(y, m - 1, d)).getUTCMonth() !== m - 1) break;
    if (wd(day) === 0 || rand() < 0.1) continue;
    const n = day === big ? 40 : Math.floor(rand() * 13);
    const lines: Line[] = [];
    for (let i = 0; i < n; i++) {
      const p = rand(), kind: Line["kind"] = p < 0.33 ? "in" : p < 0.62 ? "out" : p < 0.83 ? "diag" : "pre";
      const course = kind === "diag" ? null : Math.floor(rand() * 3);
      const fee = [210000, 300000, 330000, 360000][Math.floor(rand() * 4)];
      lines.push({
        kind, course, name: `가상학생${String(Math.floor(rand() * 400) + 1).padStart(2, "0")}`, school: ["가상초", "가상중", "가상고"][Math.floor(rand() * 3)],
        grade: Math.floor(rand() * 6) + 1, cls: kind === "diag" ? "" : `9A(${Math.floor(rand() * 2) + 1})화`,
        fin: kind === "in" ? fee : null, fout: kind === "out" ? fee : null, memo: rand() < 0.2 ? "가상 기록" : "",
      });
    }
    const exp: Day["exp"] = rand() < 0.5 ? [["법인카드", 12000 + Math.floor(rand() * 50) * 100, "가상 간식"]] : [];
    out.push({ day, lines, exp });
  }
  return out;
}

export async function roundTrip(sheets: Sheet[]) { return await readXlsx(xlsxBytes(sheets)); }
export type { Sheet };
export const xlsxBytesOf = (sheets: Sheet[]) => xlsxBytes(sheets);
