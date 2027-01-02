// 실전특강 걷기(평가 · 리포트) — 넣기 → 저장 → 새로 고침 뒤 그대로 → 다른 화면에 같은 값 → 고치기 → 지우기를 화면으로 끝까지.
//   277 모의고사를 평가에서 빼기 · 다시 넣기 · 279 1 · 2지망 · 280 반 명단 엑셀 · 284 조치 기록 · 286 총평 · 실행 계획 · 287 고른 학생 · 반 전체 인쇄 · 288 보낸 날 적기
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { type J, openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { answer, back, type Base, type Call, caller, day, fresh, goto, noDialog, OWNER, seedCourse, slow, top, WS } from "./class_walk_kit";
import { seedTermMock } from "./term_mock_seed";

test.describe.configure({ mode: "default", timeout: 150_000 });
const shot = shooter("class_eval_walk");
let call: Call, S: Base;
const url = (p: string) => `/#/${WS}/class/${S.term}/${p}`;
const saved = (page: Page) => expect(page.locator(".hsave")).toContainText("저장됨", { timeout: 15_000 });
/** 이름이 같은 두 학생(학교로 가름) · 0점 학생 · 보통 학생 둘 */
const KIDS: [string, string, string][] = [["가상같은", "가상일반", "가상첫중"], ["가상같은", "가상일반", "가상둘중"], ["가상영점", "가상일반", "가상첫중"], ["가상보통", "가상일반", "가상첫중"], ["가상으뜸", "가상일반", "가상둘중"], ["가상딴반", "가상이반", "가상첫중"]];
const id = (name: string, school = "가상첫중") => S.stu[`${name}/${school}`];
const table = (page: Page) => page.locator("main table").filter({ has: page.locator("th", { hasText: "총점" }) }).first();

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(150_000); // 준비에도 걸음과 같은 시간(가상 자료를 하나씩 저장함)
  await resetDb();
  // 모의고사 메뉴를 엶(시험 DB 의 처음 값은 닫힘 — 277 이 모의고사 설정 화면에서 끔)
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where area = 'scores_mock'"], { stdio: "inherit" });
  call = await caller(playwright);
  S = await seedCourse(call, { name: "가상 평가과정", term: [day(-60), day(60)], classes: ["가상일반", "가상이반"], subjects: [["대수", "수학"], ["물리", "과학"]], staff: ["가상갑쌤"], students: KIDS });
  const P = [[90, "A", 38], [70, "B", 30], [0, "C", 0], [80, "A", 34], [95, "A", 40], [60, "B", 20]] as [number, string, number][];
  for (const [i, n] of [-21, -14, -7].entries()) {
    await call("sessionSave", { term_id: S.term, on_date: day(n), start_t: "10:00", end_t: "12:00", week_label: `${i + 1}주차`, cells: Object.values(S.cls).map((class_id) => ({ class_id, subject_id: S.sub.대수, staff_id: S.staff.가상갑쌤 })) });
    const ses = ((await call("classTerm", { term_id: S.term })).sessions as J[]).find((s) => s.on_date === day(n))!.id;
    for (const [j, [name, k, school]] of KIDS.entries()) for (const [field, value] of [["test", P[j][0]], ["hw", P[j][1]], ["att", "출석"]]) await call("recordSave", { session_id: ses, class_id: S.cls[k], student_id: id(name, school), field, value });
  }
  for (const [i, n] of [-20, -13].entries()) await seedTermMock((a, b) => call(a, b), { term_id: S.term, school_year: 2097, round: i + 1, date: day(n), mathMax: 40, sciMax: 30,
    rows: KIDS.map(([name, , school], j) => ({ student_id: id(name, school), m: Math.max(0, P[j][2] - i * (j + 2)), s: Math.round(P[j][2] * 0.7) })), cutoffs: [{ name: "경기", math: 90, sci: 60 }, { name: "인천", math: 80, sci: 55 }] });
});

// 어느 시험이 평가에 드는지는 사람이 고르지 않는다(PR 931): 과정 학생 점수가 있으면 저절로 들고, 모의고사 설정의 '모의 종합에 반영'을 끈 시험만 빠진다
test("277 모의고사를 평가에서 빼기 · 다시 넣기: 모의고사 설정에서 '모의 종합에 반영'을 끔 → 새로 고침 · 평가 점수가 바뀜 → 다시 켜면 처음 값", async ({ page }) => {
  await openAs(page, OWNER, url(`dash/${S.cls.가상일반}`));
  await expect(table(page).locator("tbody tr").first()).toBeVisible();
  const scores = async () => { await expect(table(page), "경보 수까지 온 뒤의 표").not.toContainText("…"); return (await table(page).locator("tbody tr").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()); };
  const rounds = async () => (await call("evalRounds", { term_id: S.term })).rounds as J[];
  const first = await scores(), last = (await rounds()).at(-1)!, set = `/#/weiz/mock/${last.assessment_id}/settings`;
  console.log("[277 처음]", JSON.stringify(first));
  const tick = page.getByLabel(/모의 종합에 반영/), row = page.getByRole("table", { name: "평가에 드는 모의고사 표" }).locator("tbody tr").last();
  await goto(page, set);
  await expect(tick).toBeChecked();
  await tick.uncheck(); // 누르면 바로 저장
  await expect.poll(async () => (await rounds()).length).toBe(1);
  await fresh(page);
  await expect(tick).not.toBeChecked();
  await goto(page, url("rules"));
  await expect(row, "빠진 까닭이 보임").toContainText("모의 종합 반영을 끈 시험이라 안 들어감");
  await shot(page, "277_뺀뒤");
  await goto(page, url(`dash/${S.cls.가상일반}`));
  await fresh(page);
  await expect(table(page).locator("tbody tr").first()).toBeVisible();
  const off = await scores();
  console.log("[277 뺀 뒤]", JSON.stringify(off));
  expect(off, "뺀 모의고사가 평균에서 빠짐").not.toEqual(first);
  await goto(page, set);
  await tick.check();
  await expect.poll(async () => (await rounds()).length).toBe(2);
  await goto(page, url("rules"));
  await expect(row).not.toContainText("안 들어감");
  await goto(page, url(`dash/${S.cls.가상일반}`));
  await fresh(page);
  await expect(table(page).locator("tbody tr").first()).toBeVisible();
  expect(await scores(), "다시 켜면 처음과 글자까지 같음").toEqual(first);
});

test("279 · 280 지망: 저장이 끝나기 전에 다음 학생 · 이름이 같은 둘에 따로 → 새로 고침 → 엑셀 = 화면 → 비우기", async ({ page }) => {
  await openAs(page, OWNER, url(`dash/${S.cls.가상일반}`));
  const open = async (name: string, school: string) => { await table(page).locator("tbody tr").filter({ hasText: name }).filter({ hasText: school }).locator("[data-act=detail]").click(); await expect(page.locator("dialog[open]")).toHaveCount(1); };
  await open("가상같은", "가상첫중");
  const h1 = () => top(page).getByLabel("1지망", { exact: true }), h2 = () => top(page).getByLabel("2지망", { exact: true });
  const opts = (await h1().locator("option").allTextContents()).map((t) => t.trim());
  console.log("[279 고를 학교]", JSON.stringify(opts));
  const A = opts[1], B = opts[2];
  const q = await slow(page, "hopeSave", 900);
  await h2().selectOption({ label: B }); // 2지망부터
  await h1().selectOption({ label: A });
  await top(page).getByRole("button", { name: /다음 학생/ }).click(); // 저장이 끝나기 전에 다음 학생
  await expect.poll(() => q.sent.length, { timeout: 15_000 }).toBe(2);
  await saved(page);
  q.off();
  await page.keyboard.press("Escape"); await noDialog(page);
  await open("가상같은", "가상둘중");
  await expect(h1(), "이름이 같은 다른 학생은 비어 있음").toHaveValue("");
  await h1().selectOption({ label: B }); await saved(page);
  await page.keyboard.press("Escape"); await noDialog(page);
  await fresh(page);
  await open("가상같은", "가상첫중");
  expect([await h1().inputValue(), await h2().inputValue()]).toEqual([await h1().locator("option", { hasText: A }).first().getAttribute("value"), await h2().locator("option", { hasText: B }).first().getAttribute("value")]);
  await shot(page, "279_지망");
  await page.keyboard.press("Escape"); await noDialog(page);
  // 엑셀 = 화면(석차 · 이름 · 학교 · 총점 · 지망)
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 내보내기", exact: true }).click()]);
  const rows = (await readXlsx(new Uint8Array(readFileSync(await dl.path()))))[0].rows, H = rows[0].map(String), col = (n: string) => H.indexOf(n);
  console.log("[280 파일]", dl.suggestedFilename(), JSON.stringify(rows));
  expect(dl.suggestedFilename()).toMatch(/^실전특강_평가_가상일반_\d{8}\.xlsx$/);
  const ui = (await table(page).locator("tbody tr").evaluateAll((L) => L.map((r) => [...(r as HTMLTableRowElement).cells].map((c) => c.textContent!.replace(/\s+/g, " ").trim()))));
  console.log("[280 화면]", JSON.stringify(ui));
  expect(rows.length - 1).toBe(ui.length);
  rows.slice(1).forEach((r, i) => {
    expect(ui[i].join(" "), `${i + 1}째 줄 이름`).toContain(String(r[col("이름")]).slice(0, 4));
    expect(ui[i].join(" "), `${i + 1}째 줄 총점`).toContain(Number(r[col("총점")]).toFixed(1));
    expect(ui[i].join(" "), `${i + 1}째 줄 학교`).toContain(String(r[col("학교")]));
  });
  expect(rows.slice(1).map((r) => String(r[col("이름")])).filter((n) => n.startsWith("가상영점"))).toHaveLength(1); // 0점 학생도 줄이 있음
  const one = rows.find((r) => String(r[col("학교")]) === "가상첫중" && String(r[col("이름")]).startsWith("가상같은"))!, two = rows.find((r) => String(r[col("학교")]) === "가상둘중" && String(r[col("이름")]).startsWith("가상같은"))!;
  expect(String(one[col("1지망")]) === String(two[col("1지망")]), "같은 이름 둘의 1지망이 다름").toBe(false);
  // 비우기
  await open("가상같은", "가상첫중");
  await h1().selectOption({ index: 0 }); await saved(page);
  await page.keyboard.press("Escape"); await noDialog(page);
  await fresh(page);
  await open("가상같은", "가상첫중");
  await expect(h1()).toHaveValue("");
  await expect(h2()).not.toHaveValue("");
});

test("284 조치 기록: 빈칸 · 두 번 누름 · 같은 이름 학생에 따로 · 새로 고침 → 삭제(취소 · 삭제)", async ({ page }) => {
  await openAs(page, OWNER, `${url("care")}?f=all`);
  const rows = page.locator("table.fu tbody tr");
  await expect(rows.first()).toBeVisible();
  console.log("[284 줄]", JSON.stringify((await rows.allInnerTexts()).map((t) => t.replace(/\s+/g, " ").slice(0, 120))));
  const r = rows.filter({ hasText: "가상영점" }).first();
  await r.getByRole("button", { name: "조치 기록 쓰기" }).click();
  const put = top(page).getByRole("button", { name: "저장", exact: true });
  await put.click();
  await expect(page.locator("body")).toContainText("날짜와 내용을 넣어 주세요");
  await top(page).getByLabel("내용").fill("가상 상담 하나");
  await top(page).getByLabel("작성 선생님").selectOption({ label: "가상갑쌤" });
  await top(page).getByLabel("조치 유형").selectOption({ label: "학생 상담" });
  const q = await slow(page, "followupSave");
  await put.dblclick(); await noDialog(page);
  expect(q.sent.length).toBe(1);
  q.off();
  await expect(r).toContainText("가상 상담 하나");
  await r.getByRole("button", { name: "조치 기록 쓰기" }).click(); // 같은 날 하나 더
  await expect(top(page).getByLabel("내용"), "앞서 저장한 글이 남지 않음").toHaveValue("");
  await top(page).getByLabel("내용").fill("가상 상담 둘"); await page.keyboard.press("Enter"); await noDialog(page);
  await fresh(page);
  await expect(r).toContainText("기록 2건 보기");
  await shot(page, "284_관리대상");
  const others = await rows.filter({ hasNotText: "가상영점" }).allInnerTexts();
  expect(others.join(" "), "다른 학생 줄에는 없음").not.toContain("가상 상담");
  await r.getByRole("button", { name: /기록 2건 보기/ }).click();
  const list = page.locator("dialog[open]").first().locator("tbody tr");
  await expect(list).toHaveCount(2);
  await list.filter({ hasText: "가상 상담 하나" }).getByRole("button", { name: /기록 삭제$/ }).click();
  await answer(page, "취소");
  await expect(list).toHaveCount(2);
  await list.filter({ hasText: "가상 상담 하나" }).getByRole("button", { name: /기록 삭제$/ }).click();
  await answer(page, "삭제");
  await expect(list).toHaveCount(1);
  await page.keyboard.press("Escape"); await noDialog(page);
  await fresh(page);
  await expect(r).toContainText("가상 상담 둘"); await expect(r).not.toContainText("가상 상담 하나");
});

test("286 · 287 리포트: 화면에서 만들기 → 총평 · 실행 계획을 이어 치기 → 새로 고침 · 종이에 같은 글 → 고른 학생 · 반 전체 인쇄 → 처음 글로", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { print: () => void; __p: { text: string[] }[] };
    w.__p = [];
    w.print = () => { w.__p.push({ text: [...document.querySelectorAll<HTMLElement>("#paper-print .rp-page, .paper-print .rp-page")].map((x) => x.textContent!.replace(/\s+/g, " ")) }); };
  });
  const P = () => page.evaluate(() => (window as unknown as { __p: { text: string[] }[] }).__p);
  await openAs(page, OWNER, url("report"));
  await page.getByRole("button", { name: "리포트 만들기" }).click();
  await top(page).getByLabel("리포트 이름").fill("가상 1차");
  const mk = top(page).getByRole("button", { name: "만들기", exact: true });
  await expect(mk).toBeEnabled();
  await shot(page, "286_만들기");
  await mk.click();
  await expect(page.locator("dialog[open]")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator("main .head"), "만들면 바로 그 리포트").toContainText("가상 1차");
  await goto(page, url("report")); await fresh(page);
  await expect(page.locator("main")).toContainText("가상 1차");
  await shot(page, "286_만든목록");
  await goto(page, url(`report/${S.cls.가상일반}/1`));
  const list = page.locator(".rp-list tbody tr"), r1 = list.filter({ hasText: "가상같은" }).filter({ hasText: "가상첫중" });
  await expect(list).toHaveCount(5);
  await r1.getByRole("button", { name: /총평·계획 쓰기$/ }).click();
  const d = page.locator("dialog.sheet"), first = await d.getByLabel("총평").inputValue();
  expect(first.length).toBeGreaterThan(5);
  const q1 = await slow(page, "reportPlanSave", 800), q2 = await slow(page, "reportTextSave", 800);
  await d.getByLabel("실행 계획 1 목표").fill("가상 목표 글"); // 뒤 칸부터
  await d.getByLabel("실행 계획 1 제목").fill("가상 제목 글");
  await d.getByLabel("총평").fill("가상 총평 첫 줄\n둘째 줄");
  await d.getByLabel("실행 계획 1 가정에서 할 일").fill("0"); // 글자 0
  await d.getByLabel("총평").click(); await page.keyboard.press("Control+End"); await page.keyboard.type(" 덧붙임"); // 저장 중인 칸을 다시 고침
  await d.getByLabel("실행 계획 1 제목").click();
  await expect.poll(() => q1.sent.length + q2.sent.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(5);
  await saved(page);
  q1.off(); q2.off();
  await fresh(page);
  await r1.getByRole("button", { name: /총평·계획 쓰기$/ }).click();
  await expect(d.getByLabel("총평")).toHaveValue("가상 총평 첫 줄\n둘째 줄 덧붙임");
  await expect(d.getByLabel("실행 계획 1 제목")).toHaveValue("가상 제목 글", { timeout: 15_000 });
  await expect(d.getByLabel("실행 계획 1 목표")).toHaveValue("가상 목표 글"); await expect(d.getByLabel("실행 계획 1 가정에서 할 일")).toHaveValue("0");
  await shot(page, "286_쓰기창");
  await page.keyboard.press("Escape"); await expect(d).toHaveCount(0);
  // 고른 학생 인쇄: 이름이 같은 둘을 고르면 두 사람 것
  await page.getByLabel("모두 고르기").uncheck();
  await r1.getByRole("checkbox").check(); await list.filter({ hasText: "가상같은" }).filter({ hasText: "가상둘중" }).getByRole("checkbox").check();
  await page.getByRole("button", { name: "고른 학생 인쇄 (2명)" }).click();
  await expect.poll(async () => (await P()).length, { timeout: 20_000 }).toBe(1);
  const two = (await P())[0].text;
  console.log("[287 두 명]", two.length, JSON.stringify(two.map((t) => t.slice(0, 90))));
  expect(two.join(" ")).toContain("가상 총평 첫 줄"); expect(two.join(" ")).toContain("가상 목표 글");
  expect(two.filter((t) => t.includes("가상 총평 첫 줄")), "총평은 그 학생 종이에만").toHaveLength(1);
  expect(two.join(" ")).not.toContain("가상으뜸");
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await page.getByRole("button", { name: "반 전체 인쇄 (5명)" }).click();
  await expect.poll(async () => (await P()).length, { timeout: 20_000 }).toBe(2);
  const all = (await P())[1].text;
  for (const [n, k] of KIDS) if (k === "가상일반") expect(all.join(" "), n).toContain(n); else expect(all.join(" ")).not.toContain(n);
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  // 처음 글로 · 계획 지우기
  await r1.getByRole("button", { name: /총평·계획 쓰기$/ }).click();
  await d.getByRole("button", { name: "처음 글로 되돌리기" }).click();
  await expect(d.getByLabel("총평")).toHaveValue(first, { timeout: 15_000 });
  for (const f of ["제목", "목표", "가정에서 할 일"]) await d.getByLabel(`실행 계획 1 ${f}`).fill("");
  await d.getByLabel("총평").click();
  await saved(page);
  await fresh(page);
  await r1.getByRole("button", { name: /총평·계획 쓰기$/ }).click();
  await expect(d.getByLabel("총평")).toHaveValue(first); await expect(d.getByLabel("실행 계획 1 제목")).toHaveValue("");
});

test("288 보낸 날 적기: 메모부터 · 다음 학생으로 이어 치기 · 이름이 같은 둘 · 안내 문구 고치기 → 새로 고침 → 비우기 · 안내장 보낸 날과 섞이지 않음", async ({ page }) => {
  await openAs(page, OWNER, url(`reportsend/${S.cls.가상일반}/1`));
  const row = (name: string, school: string) => page.locator("main tbody tr").filter({ hasText: name }).filter({ hasText: school }), r1 = row("가상같은", "가상첫중"), r2 = row("가상같은", "가상둘중");
  await expect(r1).toHaveCount(1);
  const q = await slow(page, "sendSave", 800);
  await r1.getByLabel(/ 메모$/).fill("가상 메모 하나");
  await r1.getByLabel(/ 보낸 날$/).fill(day(-1));
  await r2.getByLabel(/ 보낸 날$/).fill(day(-2)); // 앞 저장이 끝나기 전에 다음 학생
  await r2.getByLabel(/ 메모$/).fill("0"); await r2.getByLabel(/ 메모$/).blur();
  await expect.poll(() => q.sent.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(4);
  await saved(page);
  q.off();
  await fresh(page);
  await expect(r1.getByLabel(/ 메모$/)).toHaveValue("가상 메모 하나"); await expect(r1.getByLabel(/ 보낸 날$/)).toHaveValue(day(-1));
  await expect(r2.getByLabel(/ 메모$/)).toHaveValue("0"); await expect(r2.getByLabel(/ 보낸 날$/)).toHaveValue(day(-2));
  const g = r1.getByLabel(/ 안내 문구$/), auto = await g.inputValue();
  expect(auto).toContain("가상같은");
  await g.fill("가상 고친 문구"); await g.blur(); await saved(page);
  await fresh(page);
  await expect(g).toHaveValue("가상 고친 문구");
  await shot(page, "288_보낸날");
  await r1.getByRole("button", { name: /처음 글로 되돌리기$/ }).click();
  if (await page.locator("dialog[open]").count()) await top(page).locator(".df button.pri").click();
  await expect(g).toHaveValue(auto, { timeout: 15_000 });
  await goto(page, url(`letter/sends/${S.cls.가상일반}`));
  await expect(row("가상같은", "가상첫중").getByLabel(/ 보낸 날$/), "안내장 보낸 날은 따로").toHaveValue("");
  await back(page);
  await r1.getByLabel(/ 보낸 날$/).fill(""); await r1.getByLabel(/ 메모$/).fill(""); await r1.getByLabel(/ 메모$/).blur();
  await saved(page);
  await fresh(page);
  await expect(r1.getByLabel(/ 보낸 날$/)).toHaveValue(""); await expect(r1.getByLabel(/ 메모$/)).toHaveValue("");
  await expect(r2.getByLabel(/ 보낸 날$/)).toHaveValue(day(-2));
});
