// 일일보고서 옛 자료(엑셀) → 옮길 줄 시험(DB 없음). 대조표 65 6-1~6-5. 모든 이름·학교·금액은 가상.
// 가상 엑셀은 옛 시트 짜임을 흉내 낸다(13행 입력 줄 머리 · 위쪽 숫자 표 · 오른쪽 비용 지출). 실제 칸 열 자리는 미확인이라
// 도구는 칸 이름으로 찾고, 이 시험은 그 찾기와 바꾸는 규칙·멈추는 경우·탭 숫자 대조(시트 방식으로 센 값 = 다시 센 값)를 본다.
//   cd tests/migrate && deno test -A daily_sheet_test.ts
import { deepStrictEqual, ok, throws } from "node:assert";
import { calcOf, compareTabs, compareTotalsWith, entryText, extractOf, gradeOf, type LegacyEntry, notCheckedTotals, parseAll, parseMonth, planOf, preLinks, tabDay } from "../../tools/migrate/daily_sheet.ts";
import { type Day, genDays, type Line, monthFile, rng, roundTrip, type Sheet, tabName } from "./daily_kit.ts";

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

Deno.test("총계 탭(#159 검수 중간 2): 칸 이름으로 찾아 다시 센 달 숫자와 차이 0 · 한 칸 바꾸면 그 달·칸 차이 · 계 칸 어긋남은 4절 ① · 못 찾은 칸은 대조 안 함", async () => {
  const rand = rng(5);
  const feb = genDays("2026-02", rand, null), mar = genDays("2026-03", rand, null);
  const f = monthFile("2026-02", feb, [80, 8, 4]), m = monthFile("2026-03", mar, f.end);
  const all = parseAll([parseMonth(await roundTrip(f.sheets)), parseMonth(await roundTrip(m.sheets))]);
  deepStrictEqual(all.totals.map((t) => t.month), ["2026-02", "2026-03"]);
  ok(all.totals.every((t) => t.prev && t.cur && t.inc && t.dec && t.feeIn && t.feeOut && t.diag != null && t.diagFee != null && t.prev.total != null), "모든 칸을 이름으로 찾음");
  deepStrictEqual(compareTotalsWith(all.totals, calcOf(all)!, all.baseline!.day), []);
  deepStrictEqual(notCheckedTotals(all.months, all.totals), []);
  // 3월 총계 탭의 수강료 IN 특강 한 칸 +1000 · 당월 학생수 계 칸만 +1(세 유형은 그대로 — 시트 자체 어긋남)
  const t = m.sheets[0], feeRow = t.rows.findIndex((r) => r[0] === "특강" && t.rows.indexOf(r) > 10), curTot = t.rows.findIndex((r) => r[0] === "계");
  (t.rows[feeRow][1] as number) += 1000; (t.rows[curTot][4] as number) += 1;
  const all2 = parseAll([parseMonth(await roundTrip(f.sheets)), parseMonth(await roundTrip(m.sheets))]);
  const d = compareTotalsWith(all2.totals, calcOf(all2)!, all2.baseline!.day);
  deepStrictEqual(d.filter((x) => !x.why).map((x) => [x.day, x.what, x.sheet! - x.calc!]), [["2026-03", "수강료 신규 및 재등록 special", 1000]]);
  deepStrictEqual(d.filter((x) => x.why).map((x) => [x.day, x.what, x.why!.slice(0, 4)]), [["2026-03", "당월 학생수 계", "4절 ①"], ["2026-03", "수강료 신규 및 재등록 계", "4절 ①"]]); // 계 칸을 그대로 두면 세 유형 합과 어긋남 → 시트 자체 어긋남
  // 총계 탭에 숫자 칸이 없으면(실제 짜임이 다를 때) 그 달·칸이 '대조 안 함'
  const bare = monthFile("2026-02", feb, [80, 8, 4], { bareTotal: true });
  const all3 = parseAll([parseMonth(await roundTrip(bare.sheets))]);
  deepStrictEqual(compareTotalsWith(all3.totals, calcOf(all3)!, all3.baseline!.day), []);
  const nc = notCheckedTotals(all3.months, all3.totals);
  deepStrictEqual(nc.length, 1);
  ok(nc[0].startsWith("2026-02 총계 탭: 전월 말일 학생수·당월 학생수·") && nc[0].includes("진단비"), nc[0]);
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

Deno.test("범위·가등록 잇기·마감할 달·탭 없는 날(planOf · preLinks)", () => {
  const E = (k: string, day: string, kind: "in" | "pre", name: string, sort = 14): LegacyEntry =>
    ({ legacy_key: k, day, kind, course: "regular", student_name: name, school_name: "", grade: null, class_name: "", amount: null, memo: "", sort });
  const es = [E("p1", "2026-01-05", "pre", "가상A"), E("i1", "2026-01-09", "in", "가상A"), E("i1b", "2026-01-20", "in", "가상A"),
    E("p2", "2026-01-05", "pre", "가상B"), E("p3", "2026-01-06", "pre", "가상B"), E("i2", "2026-01-07", "in", "가상B"),
    E("p4", "2026-01-10", "pre", "가상C"), E("i3", "2026-01-10", "in", "가상C", 13), E("i4", "2026-01-10", "in", "가상C", 15)];
  const l = preLinks(es);
  deepStrictEqual([...l.links], [["i1", "p1"], ["i4", "p4"]]); // 같은 날 앞 줄(i3)이 아니라 뒤 줄(i4)
  deepStrictEqual([l.ambiguous, l.unlinked], [2, 0]);
  const tab = (day: string) => ({ day, tab: day, prev: { regular: 1, special: 0, separate: 0 }, cur: null, diag: null, pre: null });
  const all = { months: ["2026-01", "2026-02"], entries: es, expenses: [], notes: {}, totals: [], tabs: [tab("2026-01-05"), tab("2026-01-07"), tab("2026-02-02")],
    baseline: { day: "2026-01-04", regular: 1, special: 0, separate: 0, legacy_key: "daily-b:2026-01-04", memo: "" } };
  const p = planOf(all, { today: "2026-02-10" });
  deepStrictEqual([p.from, p.to, p.close, p.baseline?.day, p.links.size], ["2026-01-05", "2026-02-02", ["2026-01-01"], "2026-01-04", 2]);
  deepStrictEqual(p.missing.slice(0, 3), ["2026-01-06", "2026-01-08", "2026-01-09"]);
  const q = planOf(all, { today: "2026-02-10", from: "2026-01-06", linkPre: false, closeMonths: false });
  deepStrictEqual([q.baseline, q.links.size, q.close, q.entries.length], [null, 0, [], 7]);
  throws(() => planOf(all, { today: "2026-02-02" }), /오늘/);
  throws(() => planOf(all, { today: "2026-02-10", from: "2026-01-09", to: "2026-01-08" }), /뒤입니다/);
  throws(() => planOf(all, { today: "2026-02-10", from: "2026-1-9" }), /YYYY-MM-DD/);
  deepStrictEqual(extractOf(p).check.rows, p.entries.length + 1 + 1);
});
