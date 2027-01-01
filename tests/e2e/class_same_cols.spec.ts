// 주간 기록 1차 = 2차와 같은 칸 · 같은 차례(원장님 답 12-31). 다른 것은 발표에 넣는 값뿐: 1차 0~5점 · 2차 횟수.
//   전에 넣은 A · B · C 는 5 · 3 · 1 로 보이고(저장된 글자는 그대로) 점수가 같다. 복습 테스트 날짜(6주차 · 12주차)가 붙은 점수는 그 주의 테스트 칸에 보이고 거기서 고친다.
//   1차 테스트 점수 = 복습 점수와 주마다 넣은 테스트 점수의 평균(복습 80 · 60 + 주간 90 → 76.7).
// 가상 자료만. 사진 1707x897: 같은 화면을 1차 · 2차로 한 장씩 + 위아래로 붙인 것.
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(() => { resetDb(); });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = { ids: [] };
const LOAD = { timeout: 30_000 };
const NAMES = ["가상강하나", "가상김두리", "가상박세찬", "가상빈칸이"];
const OUT = process.env.SHOTS_DIR ? `${process.env.SHOTS_DIR}/class_same_cols` : "";

async function call(rq: APIRequestContext, action: string, b: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...b } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function shot(page: Page, name: string): Promise<void> {
  if (!OUT) return;
  mkdirSync(OUT, { recursive: true });
  await page.addStyleTag({ content: ".top .ws-switch,.top .chip.wsname{visibility:hidden}" });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
/** 1차 사진과 2차 사진을 위아래로 한 장에 */
async function pair(page: Page, no: string, what: string): Promise<void> {
  if (!OUT) return;
  const img = (t: string) => `data:image/png;base64,${readFileSync(`${OUT}/${no}_${what}_${t}.png`).toString("base64")}`;
  const p = await page.context().newPage();
  await p.setViewportSize({ width: 1707, height: 1870 });
  await p.setContent(`<body style="margin:0;font:700 22px/38px sans-serif">${["1차", "2차"].map((t) => `<div style="background:#c00;color:#fff;padding:0 12px">${no}. ${what} [${t}]</div><img src="${img(t)}" style="display:block;width:1707px">`).join("")}</body>`);
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/${no}_${what}_나란히.png` });
  await p.close();
}
const go = async (page: Page, path: string) => {
  await page.goto("about:blank");
  await page.goto(`/#/weiz/class/${path}`);
  await expect(page.locator("main.main .head")).toBeVisible(LOAD);
  await expect(page.locator(".loading")).toHaveCount(0, LOAD);
};
const heads = async (page: Page) => (await page.getByRole("table", { name: /주간 기록 표$/ }).locator("thead th").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").replace(/ [▲▼]$/, "").trim());
/** 평가의 숫자(학생마다 항목 점수 · 과목 종합 · 최종 · 석차, 반 통계) */
const nums = async (rq: APIRequestContext) => { const d = await call(rq, "evalClass", { term_id: S.t1, class_id: S.cls }); return { rows: d.rows, st: d.st }; };
const one = (n: { rows: J[] }, i: number) => n.rows.find((r) => r.student_id === S.ids[i])!;
const cell = (page: Page, i: number, f: string) => page.getByLabel(`${NAMES[i]} ${f}`, { exact: true });
const put = async (page: Page, i: number, f: string, v: string) => { const x = cell(page, i, f); await x.fill(v); await x.press("Tab"); await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD); };
const enter = async (page: Page) => { await page.setViewportSize({ width: 1707, height: 897 }); await prepare(page); await page.goto("/"); await loginAs(page, "owner@test.kr", "가상원장"); };
const WEEKS = ["5주차", "6주차", "12주차"];

test("준비: 과정 하나 · 1차(등급 · 복습으로 따로 정한 기준) · 2차(처음 기준) · 반 하나 · 수업 세 주씩 · 학생 넷 · 복습 점수는 6주차 · 12주차 수업 날짜로", async ({ request }) => {
  test.setTimeout(180_000);
  S.owner = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: await (await request.get(`${SIGN}?email=owner%40test.kr&name=owner%40test.kr`)).text() } })).json()).token;
  await call(request, "classSetup", { kind: "course", name: "가상 두학기과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[1차] 가상 학기", starts_on: "2026-08-01", ends_on: "2026-12-31" });
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[2차] 가상 학기", starts_on: "2027-01-01", ends_on: "2027-07-31" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "기하", category: "수학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상W1반", short: "W1" });
  const m = await call(request, "classMeta");
  [S.t1, S.t2] = ["[1차] 가상 학기", "[2차] 가상 학기"].map((n) => m.terms.find((x: J) => x.name === n).id);
  S.sub = m.subjects[0].id; S.cls = m.classes[0].id;
  await call(request, "rulesSave", { course_id: S.course, term_id: S.t1, ...SHEET_RULES });
  for (const name of NAMES) {
    const id = (await call(request, "studentSave", { name, school_name: "가상중학교" })).id;
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === id);
    await call(request, "rosterSave", { course_id: S.course, student_id: id, ver: r.ver, class_id: S.cls });
    S.ids.push(id);
  }
  for (const [k, t, days] of [["a", S.t1, ["2026-09-05", "2026-09-12", "2026-10-24"]], ["b", S.t2, ["2027-02-06", "2027-02-13", "2027-03-27"]]] as [string, number, string[]][]) {
    for (const [i, d] of days.entries()) {
      const s = await call(request, "sessionSave", { term_id: t, on_date: d, start_t: "10:00", end_t: "12:00", week_label: WEEKS[i], cells: [{ class_id: S.cls, subject_id: S.sub }] });
      S[`${k}${i + 1}`] = s.sessions.find((x: J) => x.on_date === d).id;
    }
    const wk = (await call(request, "classTerm", { term_id: t })).weeks;
    WEEKS.forEach((w, i) => { S[`${k}w${i + 1}`] = wk.find((x: J) => x.category === "수학" && x.label === w).id; });
  }
  const rec = (sid: number, i: number, field: string, value: unknown) => call(request, "recordSave", { session_id: sid, class_id: S.cls, student_id: S.ids[i], field, value });
  // 넷째 학생은 기록이 하나도 없다. 발표는 전에 쓰던 A · B · C 로 넣어 둔다
  for (const [i, [hw, g, r1, r2]] of ([["A", "A", 80, 60], ["B", "C", 65, 70], ["C", "B", 50, 95]] as [string, string, number, number][]).entries()) {
    await rec(S.a1, i, "hw", hw); await rec(S.a1, i, "act_g", g); await rec(S.a1, i, "att", "출석");
    await rec(S.b1, i, "hw", hw); await rec(S.b1, i, "act", i + 1); await rec(S.b1, i, "test", 90 - i * 10); await rec(S.b1, i, "att", "출석");
    await rec(S.b2, i, "test", r1);
    for (const [no, score, sid] of [[1, r1, S.a2], [2, r2, S.a3]]) await call(request, "reviewSave", { term_id: S.t1, subject_id: S.sub, student_id: S.ids[i], no, score, session_id: sid });
  }
});

test("주간 입력: 1차와 2차가 같은 칸 · 같은 차례 · A B C 는 5 3 1 로 보임 · 안 넣은 칸은 흐린 기본값(0 · 안 봄) · 같은 값을 숫자로 다시 넣어도 점수 그대로", async ({ page }) => {
  test.setTimeout(240_000);
  await enter(page);
  const before = await nums(page.request);
  expect([0, 1, 2].map((i) => one(before, i).agg.act), "A · C · B").toEqual([100, 20, 60]);
  const same = ["출결", "교재 미지참", "태도 지적한 번수", "오답노트 미흡 번수", "과제(A~D)"];
  await go(page, `${S.t2}/week/now/${S.cls}/${S.sub}/${S.bw1}`);
  expect((await heads(page)).slice(2)).toEqual([...same, "발표(횟수)", "테스트(점수)"]);
  await expect(page.getByTestId("week-way")).toHaveText("이 학기는 발표를 횟수로, 테스트를 점수로 넣습니다.");
  await shot(page, "1_주간입력_2차");
  await go(page, `${S.t1}/week/now/${S.cls}/${S.sub}/${S.aw1}`);
  expect((await heads(page)).slice(2)).toEqual([...same, "발표(0~5점)", "테스트(점수)"]);
  await expect(page.getByTestId("week-way")).toHaveText("이 학기는 발표를 0~5점으로, 테스트를 점수로 넣습니다.");
  await expect(page.getByTestId("week-note")).toContainText("발표 점수 = 넣은 값의 평균 × 20");
  await expect(page.locator("main.main")).not.toContainText(/수업 참여|점수 미반영|과제 없음/);
  for (const [i, v] of [[0, "5"], [1, "1"], [2, "3"], [3, ""]] as [number, string][]) await expect(cell(page, i, "발표")).toHaveValue(v);
  await expect(cell(page, 3, "태도 지적")).toHaveAttribute("placeholder", "0");
  await expect(cell(page, 3, "테스트")).toHaveAttribute("placeholder", "안 봄");
  // 고르기 칸의 기본값(출석 · 과제 B)도 넣은 값보다 흐리게 — 보이는 색을 잰다(공용 틀의 고르기 색에 덮여 진하게 보이던 것)
  const look = (i: number, name: string) => cell(page, i, name).evaluate((e) => { const c = getComputedStyle(e); return [c.color, c.fontWeight]; });
  for (const name of ["출결", "과제"]) {
    const put = await look(1, name), def = await look(3, name);
    expect(put, `${name}: 넣은 값`).not.toEqual(def);
    expect([put[1], def[1]], `${name}: 넣은 값 · 기본값 굵기`).toEqual(["600", "400"]);
  }
  await shot(page, "1_주간입력_1차");
  await pair(page, "1", "주간입력");
  expect(await page.getByRole("table", { name: /주간 기록 표$/ }).evaluate((t) => { const b = t.parentElement!; return [b.scrollWidth - b.clientWidth, ...[...t.querySelectorAll("thead th")].map((h) => h.scrollWidth - h.clientWidth)].filter((n) => n > 1); }), "표가 옆으로 밀리지 않음").toEqual([]);
  // 범위 밖은 보내지 않음
  await cell(page, 0, "발표").fill("6"); await cell(page, 0, "발표").press("Tab");
  await expect(page.locator(".toast").last()).toHaveText(`${NAMES[0]} 발표: 0~5 점(정수)입니다. 저장하지 않았습니다.`);
  // 둘째 학생: C 자리에 2 를 넣었다가 1 로 → 처음과 같은 점수
  await put(page, 1, "발표", "2");
  expect(one(await nums(page.request), 1).agg.act).toBe(40);
  await put(page, 1, "발표", "1");
  expect(await nums(page.request), "C = 1").toEqual(before);
});

test("6주차 · 12주차: 날짜가 붙은 복습 점수가 테스트 칸에 보이고, 거기서 고치면 항목별의 복습 테스트도 같은 값 · 복습 점수만 있어도 입력한 학생", async ({ page }) => {
  test.setTimeout(240_000);
  await enter(page);
  const before = await nums(page.request);
  expect(one(before, 0).agg.test, "복습 80 · 60").toBe(70);
  await go(page, `${S.t2}/week/now/${S.cls}/${S.sub}/${S.bw2}`);
  await shot(page, "2_6주차_2차");
  await go(page, `${S.t1}/week/now/${S.cls}/${S.sub}/${S.aw3}`);
  for (const [i, v] of [[0, "60"], [1, "70"], [2, "95"], [3, ""]] as [number, string][]) await expect(cell(page, i, "테스트")).toHaveValue(v);
  await go(page, `${S.t1}/week/now/${S.cls}/${S.sub}/${S.aw2}`);
  for (const [i, v] of [[0, "80"], [1, "65"], [2, "50"], [3, ""]] as [number, string][]) await expect(cell(page, i, "테스트")).toHaveValue(v);
  expect((await heads(page)).filter((x) => /테스트|복습/.test(x)), "테스트 칸은 하나").toEqual(["테스트(점수)"]);
  await expect(page.getByTestId("week-note")).toContainText("3/4명 입력");
  await shot(page, "2_6주차_1차");
  await pair(page, "2", "6주차");
  await put(page, 1, "테스트", "88");
  const rev = page.getByLabel(`${NAMES[1]} 복습 1회 점수`, { exact: true });
  await page.getByTestId("week-note").getByRole("link", { name: "복습 테스트 보기" }).click();
  await expect(rev).toHaveValue("88", LOAD);
  await go(page, `${S.t1}/week/now/${S.cls}/${S.sub}/${S.aw2}`);
  await put(page, 1, "테스트", "65");
  expect(await nums(page.request), "되돌리면 처음과 같음").toEqual(before);
});

test("1차 테스트 점수 = 복습 80 · 60 과 주간 90 의 평균 76.7 · 항목별 · 붙여넣기 · 학생 상세", async ({ page }) => {
  test.setTimeout(300_000);
  await enter(page);
  await go(page, `${S.t1}/week/now/${S.cls}/${S.sub}/${S.aw1}`);
  await put(page, 0, "테스트", "90");
  expect(Number(one(await nums(page.request), 0).agg.test).toFixed(1)).toBe("76.7");
  const items = page.getByRole("combobox", { name: "항목" }).locator("option");
  for (const [f, no] of [["act", "3"], ["test", "4"]]) {
    const what = f === "act" ? "항목별_발표" : "항목별_테스트";
    await go(page, `${S.t2}/week/item/${S.cls}/${S.sub}/${f}`);
    await expect(items).toHaveText(["출결", "교재 미지참", "태도 지적", "과제", "발표", "테스트"]);
    await shot(page, `${no}_${what}_2차`);
    await go(page, `${S.t1}/week/item/${S.cls}/${S.sub}/${f}`);
    await expect(items).toHaveText(["출결", "교재 미지참", "태도 지적", "과제", "발표", "테스트", "복습 테스트"]);
    const row = page.locator("table tbody tr", { hasText: NAMES[0] });
    await expect(row.locator("td").last()).toHaveText(f === "act" ? /^100(\.0)?$/ : "76.7");
    if (f === "test") expect(await row.locator("input").evaluateAll((L) => L.map((x) => (x as HTMLInputElement).value))).toEqual(["90", "80", "60"]);
    await shot(page, `${no}_${what}_1차`);
    await pair(page, no, what);
  }
  // 붙여넣기: 1차에 A · B · C 를 붙여넣어도 숫자로
  for (const [t, wk, want] of [[S.t2, S.bw1, "발표 횟수"], [S.t1, S.aw1, "발표 점수 (0~5)"]] as [number, number, string][]) {
    await go(page, `${t}/week/now/${S.cls}/${S.sub}/${wk}`);
    await page.getByRole("button", { name: "엑셀에서 붙여넣기" }).click();
    const dlg = page.getByRole("dialog"), sel = dlg.getByLabel("붙여넣을 항목");
    expect((await sel.locator("option").allInnerTexts()).slice(0, 3)).toEqual(["과제 (A~D)", want, "테스트 점수"]);
    await sel.selectOption("act");
    await dlg.getByLabel("붙여넣을 내용").fill(t === S.t1 ? `${NAMES[0]}\tA\n${NAMES[1]}\t1\n${NAMES[2]}\tB` : `${NAMES[0]}\t1\n${NAMES[1]}\t2\n${NAMES[2]}\t3`);
    await shot(page, `5_붙여넣기_${t === S.t1 ? "1차" : "2차"}`);
    await page.keyboard.press("Escape");
  }
  await pair(page, "5", "붙여넣기");
  for (const [t, name] of [[S.t2, "2차"], [S.t1, "1차"]] as [number, string][]) {
    await go(page, `${t}/dash/${S.cls}/${S.ids[0]}`);
    const sheet = page.getByRole("dialog"), th = sheet.locator("th", { hasText: "발표 점수" });
    await expect(th).toHaveCount(1, LOAD);
    await expect(sheet).not.toContainText("수업 참여");
    if (name === "1차") await expect(sheet).toContainText("76.7");
    await th.scrollIntoViewIfNeeded();
    await shot(page, `6_학생상세_${name}`);
  }
  await pair(page, "6", "학생상세");
});

test("전에 '빼기'로 둔 복습 점수: 흐리게 보이고 '평균에서 뺌' · 같은 값을 다시 넣어도 그대로 · 바꿀 때만 평균에 듦 · 칸을 비우면 안 봄", async ({ page }) => {
  test.setTimeout(240_000);
  await enter(page);
  const save = (i: number, no: number, b: J) => call(page.request, "reviewSave", { term_id: S.t1, subject_id: S.sub, student_id: S.ids[i], no, ...b });
  await save(2, 1, { state: "빼기" }); await save(1, 2, { state: "빼기" });
  const avg = async (i: number) => one(await nums(page.request), i).agg.test;
  expect([await avg(1), await avg(2)], "뺀 점수는 셈하지 않음").toEqual([65, 95]);
  const rev = (i: number, no: number) => page.getByLabel(`${NAMES[i]} 복습 ${no}회 점수`, { exact: true }), td = (i: number, no: number) => page.locator("td", { has: rev(i, no) });
  const both = async (name: string) => { for (const [w, h] of [[1280, 800], [1707, 897]]) { await page.setViewportSize({ width: w, height: h }); await shot(page, `7_${name}_${w}`); } };
  await go(page, `${S.t1}/week/item/${S.cls}/${S.sub}/review`);
  for (const [i, no, v, cut] of [[2, 1, "50", 1], [1, 2, "70", 1], [2, 2, "95", 0], [1, 1, "65", 0]]) { await expect(rev(i as number, no as number)).toHaveValue(v as string, LOAD); await expect(td(i as number, no as number).getByText("평균에서 뺌", { exact: true })).toHaveCount(cut as number); }
  await expect(page.getByText(/‘평균에서 뺌’은 전에 빼기로 둔 점수입니다/)).toBeVisible();
  await both("복습테스트_평균에서뺌");
  // 같은 값을 다시 넣음(50 → 50.0): 풀리지 않음
  await rev(2, 1).fill("50.0"); await rev(2, 1).press("Tab"); await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await go(page, `${S.t1}/week/item/${S.cls}/${S.sub}/review`);
  await expect(td(2, 1).getByText("평균에서 뺌", { exact: true })).toBeVisible(LOAD); expect(await avg(2)).toBe(95);
  // 이번 주 표의 테스트 칸(6주차)도 같음 · 항목별 테스트도
  await go(page, `${S.t1}/week/now/${S.cls}/${S.sub}/${S.aw2}`);
  await expect(cell(page, 2, "테스트")).toHaveValue("50", LOAD); await expect(page.getByText("평균에서 뺌", { exact: true })).toHaveCount(1);
  await both("6주차_평균에서뺌");
  await go(page, `${S.t1}/week/item/${S.cls}/${S.sub}/test`); await expect(page.getByText("평균에서 뺌", { exact: true })).toHaveCount(2, LOAD);
  // 다른 점수로 바꾸면 보통 점수가 되어 평균에 듦
  await go(page, `${S.t1}/week/now/${S.cls}/${S.sub}/${S.aw2}`);
  await put(page, 2, "테스트", "55"); await expect(page.getByText("평균에서 뺌", { exact: true })).toHaveCount(0, LOAD); expect(await avg(2), "(55 + 95) / 2").toBe(75);
  // 칸을 비우면 안 본 것 · 같은 점수를 다시 적으면 평균에 듦
  await go(page, `${S.t1}/week/item/${S.cls}/${S.sub}/review`);
  await rev(1, 2).fill(""); await rev(1, 2).press("Tab"); await expect(td(1, 2).getByText("평균에서 뺌", { exact: true })).toHaveCount(0, LOAD); await expect.poll(() => avg(1), LOAD).toBe(65);
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await rev(1, 2).fill("70"); await rev(1, 2).press("Tab"); await expect.poll(() => avg(1), LOAD).toBe(67.5);
  await expect(td(1, 2).getByText("평균에서 뺌", { exact: true })).toHaveCount(0);
});
