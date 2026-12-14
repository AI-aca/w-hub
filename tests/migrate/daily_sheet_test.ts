/// <reference lib="dom" />
// 일일보고서 옛 자료(엑셀) → 옮길 줄 시험(DB 없음). 대조표 65 6-1~6-5. 모든 이름·학교·금액은 가상.
// 가상 엑셀은 옛 시트 짜임을 흉내 낸다(13행 입력 줄 머리 · 위쪽 숫자 표 · 오른쪽 비용 지출). 실제 칸 열 자리는 미확인이라
// 도구는 칸 이름으로 찾고, 이 시험은 그 찾기와 바꾸는 규칙·멈추는 경우·탭 숫자 대조(시트 방식으로 센 값 = 다시 센 값)를 본다.
//   cd tests/migrate && deno test -A daily_sheet_test.ts
import { deepStrictEqual, ok, throws } from "node:assert";
import { readXlsx } from "../../web/src/shared/core/xlsx_read.ts";
import { type Sheet, xlsxBytes } from "../../web/src/shared/core/xlsx.ts";
import { compareTabs, entryText, gradeOf, parseAll, parseMonth, tabDay } from "../../tools/migrate/daily_sheet.ts";

type V = string | number | null;
const WD = "일월화수목금토";
const KO = { in: "신규/재등록", out: "퇴원/휴원", diag: "진단", pre: "가등록(등록예약)" } as const;
const CO = ["정규", "특강", "별도"] as const;
const HEAD = ["월", "일", "구분", "유형", "학생명", "학교명", "학년", "학급명", "수강료IN", "수강료OUT", "기타 기록"];
interface Line { kind: keyof typeof KO; course: number | null; name: string; school: string; grade: V; cls: string; fin: V; fout: V; memo: string }
interface Day { day: string; lines: Line[]; exp: [string, V, string][]; blankRows?: number; diagBlank?: boolean }

function rng(seed: number) { let x = seed >>> 0; return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 2 ** 32; }; }
const wd = (d: string) => { const [y, m, dd] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, dd)).getUTCDay(); };
const tabName = (d: string) => `${d.slice(5, 7)}${d.slice(8, 10)}(${WD[wd(d)]})`;

/** 하루 탭 한 장(시트 방식: 전일 = 앞 탭 당일을 옮겨 적음, 변화 = 줄 수, 진단수·가등록생수 = 줄 수) */
function dayTab(d: Day, prev: number[]): { sheet: Sheet; cur: number[] } {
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

/** 한 달 파일: 총계 · 양식 · 날짜 탭(최근 날이 앞) · 주간 변화 */
function monthFile(month: string, days: Day[], start: number[]): { sheets: Sheet[]; end: number[] } {
  let prev = start;
  const tabs: Sheet[] = [];
  for (const d of days) { const t = dayTab(d, prev); tabs.push(t.sheet); prev = t.cur; }
  return { sheets: [{ name: `${month.slice(2, 4)}${month.slice(5, 7)} 총계`, rows: [["가상 총계"]] }, { name: "양식", rows: [HEAD] }, ...tabs.reverse(), { name: "주간 변화", rows: [["가상"]] }], end: prev };
}

/** 가상 자료: 영업일(월~토, 무작위로 쉬는 날)마다 0~12줄, 한 날은 40줄 */
function genDays(month: string, rand: () => number, big: string | null): Day[] {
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

async function roundTrip(sheets: Sheet[]) { return await readXlsx(xlsxBytes(sheets)); }

Deno.test("탭 이름·학년 규칙", () => {
  deepStrictEqual(tabDay("0305(목)", 2026), "2026-03-05");
  deepStrictEqual(tabDay("양식", 2026), null);
  throws(() => tabDay("0305(금)", 2026), /요일/);
  throws(() => tabDay("0230(월)", 2026), /없는 날짜/);
  deepStrictEqual(gradeOf(5), { grade: 5, odd: "" });
  deepStrictEqual(gradeOf("중3"), { grade: 3, odd: "" });
  deepStrictEqual(gradeOf(""), { grade: null, odd: "" });
  deepStrictEqual(gradeOf("홈스쿨"), { grade: null, odd: "홈스쿨" });
  deepStrictEqual(gradeOf(9), { grade: null, odd: "9" });
});

Deno.test("가상 두 달(엑셀로 만들어 다시 읽음): 줄 수·바꾸는 규칙·시작 기준값·탭 숫자 대조 차이 0·다시 돌려도 같음", async () => {
  const rand = rng(7);
  const feb = genDays("2026-02", rand, "2026-02-03"), mar = genDays("2026-03", rand, null);
  // 원본의 특별한 경우를 일부러 넣는다(4절·6-3)
  feb[1].lines.push({ kind: "in", course: 0, name: "가상학생특1", school: "가상중", grade: "중3", cls: "9UI\n화", fin: 210000, fout: null, memo: "" });
  feb[1].lines.push({ kind: "pre", course: 1, name: "가상학생특2", school: "가상초", grade: "", cls: "6A화", fin: 210000, fout: null, memo: "가상 메모" });
  feb[1].lines.push({ kind: "out", course: 2, name: "가상학생특3", school: "가상고", grade: 1, cls: "고1", fin: null, fout: 0, memo: "" });
  feb[2].blankRows = 2;
  feb[2].exp.push(["법카", "", "가상 금액 빈칸"]);
  const start = [100, 10, 5];
  const f = monthFile("2026-02", feb, start), m = monthFile("2026-03", mar, f.end);
  const months = [parseMonth(await roundTrip(m.sheets)), parseMonth(await roundTrip(f.sheets))];
  const all = parseAll(months);
  const lines = [...feb, ...mar].flatMap((d) => d.lines);
  deepStrictEqual(all.months, ["2026-02", "2026-03"]);
  deepStrictEqual(all.entries.length, lines.length);
  deepStrictEqual(all.tabs.length, feb.length + mar.length);
  deepStrictEqual(all.expenses.length, [...feb, ...mar].flatMap((d) => d.exp).length - 1);
  // 시작 기준값 = 첫 탭의 전일 학생수, 그 전날 끝
  const [y, mo, dd] = feb[0].day.split("-").map(Number), bday = new Date(Date.UTC(y, mo - 1, dd - 1)).toISOString().slice(0, 10);
  deepStrictEqual(all.baseline, { day: bday, regular: 100, special: 10, separate: 5, legacy_key: `daily-b:${bday}`, memo: "옛 시트 첫 탭의 전일 값" });
  // 바꾸는 규칙
  const by = (n: string) => all.entries.find((e) => e.student_name === n)!;
  deepStrictEqual([by("가상학생특1").grade, by("가상학생특1").class_name, by("가상학생특1").amount, by("가상학생특1").kind, by("가상학생특1").course], [3, "9UI 화", 210000, "in", "regular"]);
  deepStrictEqual([by("가상학생특2").amount, by("가상학생특2").memo, by("가상학생특2").grade], [null, "가상 메모 (옛 수강료IN 210,000원)", null]);
  deepStrictEqual(by("가상학생특3").amount, 0);
  ok(all.entries.filter((e) => e.kind === "diag").every((e) => e.amount === 20000 && e.course === null));
  ok(all.entries.every((e) => e.legacy_key === `daily:${e.day}:${e.sort}`));
  deepStrictEqual(all.notes["학생명 빈 줄(건너뜀)"], 2);
  deepStrictEqual(all.notes["학급명 줄바꿈 → 공백"], 1);
  deepStrictEqual(all.notes["학년 학교급 글자 뗌"], 1);
  deepStrictEqual(all.notes["가등록에 수강료IN(기록 칸에 남김)"], 1);
  deepStrictEqual(all.notes["비용 줄 구분·금액 빈칸 또는 0(넣지 않음)"], 1);
  ok(all.tabs.every((t) => t.prev && t.cur && t.diag != null && t.pre != null), "모든 탭 숫자를 칸 이름으로 찾음");
  // 탭 숫자(시트 방식) = 다시 센 숫자
  deepStrictEqual(compareTabs(all), []);
  // 다시 돌려도 같은 줄·같은 지문
  const again = parseAll([parseMonth(await roundTrip(f.sheets)), parseMonth(await roundTrip(m.sheets))]);
  deepStrictEqual(again.entries.map(entryText), all.entries.map(entryText));
  deepStrictEqual(again.expenses, all.expenses);
});

Deno.test("원본의 어긋남은 대조에서 드러난다: 진단수 빈칸(4절 ②) · 전일을 잘못 옮겨 적음", async () => {
  const rand = rng(11);
  const days = genDays("2026-04", rand, null);
  const i = days.findIndex((d) => d.lines.some((l) => l.kind === "diag"));
  days[i].diagBlank = true;
  const f = monthFile("2026-04", days, [50, 5, 5]);
  // 한 탭의 전일 정규를 1 크게(손으로 옮겨 적다 틀림) — 그 탭의 당일도 시트 수식대로 1 커짐
  const j = Math.min(i + 3, days.length - 1), t = f.sheets.find((x) => x.name === tabName(days[j].day))!;
  (t.rows[4][1] as number)++; (t.rows[4][4] as number)++;
  const all = parseAll([parseMonth(await roundTrip(f.sheets))]);
  const diff = compareTabs(all);
  const diag = days[i].lines.filter((l) => l.kind === "diag").length;
  deepStrictEqual(diff.filter((x) => x.what === "진단수"), [{ day: days[i].day, what: "진단수", sheet: 0, calc: diag }]);
  deepStrictEqual(diff.filter((x) => x.what.endsWith("regular")).map((x) => [x.day, x.what, x.sheet! - x.calc!]), [[days[j].day, "전일 regular", 1], [days[j].day, "당일 regular", 1]]);
  deepStrictEqual(all.notes["탭 숫자 칸 빈칸(0 으로 봄)"], 1);
});

Deno.test("멈추는 경우: 모르는 구분·진단에 유형·유형 빈칸·머리 없음·모르는 탭·같은 달 두 파일·총계 탭 없음 (메시지에 이름 없음)", async () => {
  const base = () => genDays("2026-05", rng(3), "2026-05-04").slice(0, 3);
  const make = async (edit: (d: Day[]) => void, sheetsEdit?: (s: Sheet[]) => void) => {
    const ds = base(); edit(ds);
    const f = monthFile("2026-05", ds, [10, 1, 1]); sheetsEdit?.(f.sheets);
    return await roundTrip(f.sheets);
  };
  const L = (o: Partial<Line>): Line => ({ kind: "in", course: 0, name: "가상학생비밀", school: "가상중", grade: 1, cls: "", fin: 1, fout: null, memo: "", ...o });
  const stop = (sheets: Awaited<ReturnType<typeof make>>, re: RegExp) => {
    let msg = "";
    try { parseMonth(sheets); } catch (e) { msg = (e as Error).message; }
    ok(re.test(msg), `기대한 멈춤: ${re} / 실제: ${msg}`);
    ok(!msg.includes("가상학생비밀"), "메시지에 학생 이름 없음");
  };
  stop(await make((d) => d[0].lines.push({ ...L({}), kind: "in" }), (s) => { const t = s[2]; t.rows[t.rows.length - 1][2] = "재원"; }), /구분 값/);
  stop(await make((d) => d[0].lines.push(L({ kind: "diag", course: 1 }))), /진단인데 유형/);
  stop(await make((d) => d[0].lines.push(L({ course: null }))), /유형이 비었/);
  stop(await make(() => {}, (s) => { s[2].rows[12] = ["월", "일"]; }), /머리/);
  stop(await make(() => {}, (s) => s.push({ name: "메모", rows: [["가상"]] })), /모르는 탭/);
  stop(await make(() => {}, (s) => { s[0].name = "가상"; }), /총계/);
  const ok1 = parseMonth(await make(() => {}));
  throws(() => parseAll([ok1, ok1]), /두 개/);
});
