// 남은 네 길(학생 한 명의 실전특강 탭에서 여는 반 옮기기 · 휴회 창 — 첫째 · 셋째 / 학생 등록 창 · AI 기능별 모델 — 셋째).
//   첫째 = 저장의 답이 오기 전에 다음 일을 함. 셋째 = 창이나 칸을 연 사이 다른 분이 같은 것을 바꿈. 화면 코드는 고치지 않고 보기만 한다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { heard, holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 120_000 });
const WS = "weiz", OWNER = "owner@test.kr", S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("slow_move_two");
const KIDS = ["가상옮김하나", "가상옮김두리", "가상옮김세찬", "가상옮김네모", "가상옮김다솜", "가상옮김여름"] as const;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const day = (n: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(Date.now() + n * 86_400_000);
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb(); sql("update core.workspace_areas set ready = true");
  const rq = await playwright.request.newContext(); S.tk = await token(rq, OWNER, "가상원장"); const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.tk, WS);
  S.cen = ((await c("me")).centers as J[]).find((x) => x.workspace_id === WS)!.id; await c("classSetup", { kind: "course", name: "가상 옮김과정" });
  S.co = ((await c("classMeta")).courses as J[]).find((x) => x.name === "가상 옮김과정")!.id; await c("classSetup", { kind: "term", course_id: S.co, name: "가상학기", starts_on: day(-60), ends_on: day(60) }); await c("classSetup", { kind: "subject", course_id: S.co, name: "대수", category: "수학" });
  for (const name of ["가상일반", "가상이반", "가상삼반"]) await c("classSetup", { kind: "class", course_id: S.co, name });
  const m = await c("classMeta"), id = (n: string) => (m.classes as J[]).find((x) => x.course_id === S.co && x.name === n)!.id; Object.assign(S, { a: id("가상일반"), b: id("가상이반"), c: id("가상삼반"), term: (m.terms as J[]).find((x) => x.course_id === S.co)!.id });
  for (const name of KIDS) { S[name] = (await c("studentSave", { name, center_id: S.cen, school_name: "가상중" })).id; await c("rosterAdd", { course_id: S.co, student_ids: [S[name]] }); await c("rosterSave", { course_id: S.co, student_id: S[name], field: "class_id", value: S.a }); }
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.tk, WS); await page.setViewportSize({ width: 1707, height: 897 }); });

const hist = async (n: string) => await call("classHistory", { course_id: S.co, term_id: S.term, student_id: S[n] });
/** 다른 분이 그 학생을 옮김 · 휴회를 바꿈 */
const moved = async (n: string, to: number) => await call("classMove", { course_id: S.co, term_id: S.term, student_id: S[n], from_ver: (await hist(n)).ver, to_class: to, on_date: day(-1), kind: "기타", note: "가상 다른 분" });
const paused = async (n: string, b: J) => await call("classPauseSet", { course_id: S.co, term_id: S.term, student_id: S[n], from_ver: (await hist(n)).ver, ...b });
const card = (p: Page) => p.getByTestId("stu-course").first(), dlg = (p: Page) => p.getByRole("dialog", { name: "반 옮기기 · 휴회" }), toasts = (p: Page) => p.locator("#toasts"), now = (p: Page) => dlg(p).getByTestId("move-now-class");
/** 알림은 창이 열려 있으면 그 창 안에, 아니면 #toasts 에 뜬다 */
const says = (p: Page, t: string) => expect(p.locator('#toasts, dialog[open] [role="alert"], dialog[open] [role="status"]').filter({ hasText: t }).first()).toBeVisible(LOAD);
const tab = async (p: Page, n: string) => { await openAs(p, OWNER, `/#/${WS}/students/${S[n]}/class`, 45_000); await listen(p); await expect(p.locator("main .head")).toContainText(n, LOAD); await expect(card(p)).toContainText("가상일반", LOAD); };
const open = async (p: Page) => { await card(p).getByRole("button", { name: "반 옮기기·쉬기" }).click(); await expect(now(p)).toBeVisible(LOAD); };
const fill = async (p: Page, to: number, note = "") => { const d = dlg(p); await d.getByLabel("옮길 반").selectOption(String(to)); await d.getByLabel("옮긴 날").fill(day(0)); await d.getByLabel("승급").check(); if (note) await d.getByLabel("옮기기 메모").fill(note); };
const go = (p: Page) => dlg(p).locator(".df").getByRole("button", { name: /옮기기|저장 중/ }).click();
const told = async (p: Page) => (await heard(p)).join(" | ");

test("1 (38 · ①) 옮기는 답이 늦은 사이 [옮기기]를 또 누름 · 창을 닫고 다른 학생의 실전특강 탭으로 → 한 번만 옮겨지고 간 학생은 그대로 · 돌아오면 새 반", async ({ page }) => {
  await tab(page, KIDS[0]); await open(page); await fill(page, S.b); const h = await holdAnswers(page, ["classMove"]); await go(page); await h.wait(1);
  await expect.soft(dlg(page).locator(".df").getByRole("button", { name: /옮기기|저장 중/ }), "또 누를 수 없음").toBeDisabled(); await page.keyboard.press("Escape"); await page.waitForTimeout(600); const q = page.locator("dialog[open]").last(); console.log("1 닫을 때:", (await q.innerText()).replace(/\s+/g, " ").slice(0, 160)); await shot(page, "1_닫을때");
  if (await page.locator("dialog[open]").count() > 1) await q.getByRole("button", { name: /^(닫기|옮기기)$/ }).last().click(); await page.waitForTimeout(400); const shut = await dlg(page).count() === 0; console.log("1 창:", shut ? "닫힘" : "열린 채");
  await page.evaluate((u) => { location.hash = u; }, `#/${WS}/students/${S[KIDS[1]]}/class`); await page.waitForTimeout(800); const ask = page.locator("dialog[open]"); if (await ask.count()) { console.log("1 옮길 때:", (await ask.last().innerText()).replace(/\s+/g, " ").slice(0, 200)); await ask.last().locator(".btn").filter({ hasText: /옮기기|기다리지/ }).last().click().catch(() => undefined); }
  await h.free(); await page.waitForTimeout(1500); await shot(page, "1_답이온뒤"); expect.soft(h.hit.length, "한 번만 보냄").toBe(1); const s = await hist(KIDS[0]); expect.soft([s.class_id, (s.moves as J[]).filter((m) => m.kind === "승급").length]).toEqual([S.b, 1]);
  if (!(await page.locator("main .head").innerText()).includes(KIDS[1])) await page.evaluate((u) => { location.hash = u; }, `#/${WS}/students/${S[KIDS[1]]}/class`);
  await expect(page.locator("main .head")).toContainText(KIDS[1], LOAD); await expect.soft(card(page), "간 학생의 반").toContainText("가상일반", LOAD); await expect.soft(card(page)).not.toContainText("가상이반"); await expect.soft(page.locator("dialog[open]")).toHaveCount(0);
  const t = (await heard(page)).filter((x) => x.includes("옮겼습니다")); console.log("1 알림:", t.join(" / ") || "없음");
  await page.evaluate((u) => { location.hash = u; }, `#/${WS}/students/${S[KIDS[0]]}/class`); await expect.soft(card(page), "돌아오면 새 반").toContainText("가상이반", LOAD); await quiet(page, "부딪힘 글 없음");
});

test("2 (38 · ③) 옮길 반 · 까닭 · 메모를 채운 사이 다른 분이 다른 반으로 옮김 → 덮지 않고 알림 · 지금 반이 보이고 · 친 것은 남아 다시 누르면 옮겨짐", async ({ page }) => {
  const n = KIDS[2]; await tab(page, n); await open(page); await fill(page, S.b, "가상 내가 쓴 메모"); await moved(n, S.c); await go(page); await says(page, "그사이 다른 분이 이 학생의 반이나 휴회를 바꿨습니다"); await expect(now(page)).toHaveText("가상삼반", LOAD); await shot(page, "2_부딪힘");
  expect.soft((await hist(n)).class_id).toBe(S.c); const d = dlg(page); await expect.soft(d.getByLabel("옮길 반")).toHaveValue(String(S.b)); await expect.soft(d.getByLabel("옮기기 메모")).toHaveValue("가상 내가 쓴 메모"); await expect.soft(d.getByLabel("승급")).toBeChecked();
  await go(page); await expect(d).toHaveCount(0, LOAD); const s = await hist(n); expect.soft([s.class_id, (s.moves as J[]).at(-1)?.note]).toEqual([S.b, "가상 내가 쓴 메모"]); await expect.soft(card(page)).toContainText("가상이반", LOAD); await expect.soft(toasts(page), "다시 저장되면 붉은 알림은 걷힘").not.toContainText("그사이 다른 분", LOAD);
});

test("3 (38 · ③) 내가 고른 바로 그 반으로 다른 분이 먼저 옮김 → 두 번 옮기지 않고 · 보이는 칸과 보내는 값이 같음(빈 칸인데 옛 반이 나가지 않음)", async ({ page }) => {
  const n = KIDS[3]; await tab(page, n); await open(page); await fill(page, S.b); await moved(n, S.b); await go(page); await expect(now(page)).toHaveText("가상이반", LOAD); await page.waitForTimeout(500); const box = dlg(page).getByLabel("옮길 반"), seen = await box.evaluate((e) => (e as HTMLSelectElement).selectedOptions[0]?.textContent?.trim() ?? "(빈 칸)"); await shot(page, "3_같은반"); console.log("3 옮길 반 칸:", seen);
  const sent: J[] = []; page.on("request", (r) => { const b = r.postDataJSON?.() as J | null; if (b?.action === "classMove") sent.push(b); }); await go(page); await page.waitForTimeout(1500); console.log("3 다시 누름:", sent.length ? `보냄 to_class=${sent[0].to_class}` : "보내지 않음", "·", await told(page)); await shot(page, "3_다시누름");
  expect.soft(sent.map((x) => x.to_class), `칸에는 '${seen}'인데 보낸 반`).toEqual([]); expect.soft(((await hist(n)).moves as J[]).filter((m) => m.to_class === S.b).length).toBe(1);
});

test("4 (38 · ③) 휴회를 고치는 사이 다른 분이 그 휴회를 거둠 · 휴회를 새로 쓰는 사이 다른 분이 휴회를 넣음 → 되살리거나 겹치지 않고 알림", async ({ page }) => {
  const n = KIDS[4]; await paused(n, { start: day(-20), end: day(-15), note: "가상 처음" }); await tab(page, n); await open(page); const d = dlg(page); await d.getByRole("tab", { name: "휴회 · 복귀" }).click(); await d.getByRole("button", { name: /휴회 고치기$/ }).click(); await d.getByLabel("고칠 휴회 메모").fill("가상 고쳐 쓴 메모");
  const p = ((await hist(n)).periods as J[])[0]; await paused(n, { id: p.id, drop: true }); await d.getByRole("button", { name: "저장", exact: true }).click(); await says(page, "그사이 다른 분이"); await page.waitForTimeout(600); await shot(page, "4_거둔휴회"); expect.soft(((await hist(n)).periods as J[]).length, "되살리지 않음").toBe(0); await expect.soft(d.getByText("휴회한 적이 없습니다.")).toBeVisible();
  await d.getByLabel("휴회 시작 날").fill(day(-5)); await d.getByLabel("휴회 메모").fill("가상 내가 쓴 휴회"); await paused(n, { start: day(-3), end: null, note: "가상 다른 분 휴회" }); await d.locator(".df").getByRole("button", { name: "휴회 넣기" }).click(); await expect(d.getByTestId("move-now-status")).toContainText("휴회 중", LOAD); await page.waitForTimeout(600); await shot(page, "4_다른분휴회");
  const all = (await hist(n)).periods as J[]; expect.soft(all.map((x) => [x.start, x.note]), "다른 분의 휴회만").toEqual([[day(-3), "가상 다른 분 휴회"]]); expect.soft((await heard(page)).filter((t) => t.includes("그사이 다른 분이")).length, "두 번 다 알림").toBeGreaterThanOrEqual(2);
});

test("5 (38 · ③) [복귀]를 누르기 전에 다른 분이 휴회 시작 날 · 메모를 고침 → 옛 값으로 덮지 않음", async ({ page }) => {
  const n = KIDS[5]; await paused(n, { start: day(-9), end: null, note: "가상 처음" }); await tab(page, n); await open(page); const d = dlg(page); await d.getByRole("tab", { name: "휴회 · 복귀" }).click(); await expect(d.getByTestId("pause-back")).toBeVisible(LOAD); const p = ((await hist(n)).periods as J[])[0]; await paused(n, { id: p.id, start: day(-7), end: null, note: "가상 다른 분이 고침" });
  await d.getByRole("button", { name: "복귀", exact: true }).click(); await says(page, "그사이 다른 분이"); let x = ((await hist(n)).periods as J[])[0]; expect.soft([x.start, x.end, x.note]).toEqual([day(-7), null, "가상 다른 분이 고침"]); await d.getByRole("button", { name: "복귀", exact: true }).click(); await says(page, "복귀했습니다"); x = ((await hist(n)).periods as J[])[0]; await shot(page, "5_복귀"); expect.soft([x.start, x.end, x.note]).toEqual([day(-7), day(0), "가상 다른 분이 고침"]);
});

const reg = (p: Page) => p.getByRole("dialog", { name: "학생 등록" }), find = async (n: string): Promise<J[]> => ((await call("studentList", { include_archived: true })).rows as J[]).filter((x) => x.name === n);
const regOpen = async (p: Page) => { await openAs(p, OWNER, `/#/${WS}/students`, 45_000); await listen(p); await p.getByRole("button", { name: "+ 학생 등록" }).first().click(); await expect(reg(p)).toBeVisible(LOAD); };
const write = async (p: Page, n: string) => { const d = reg(p); await d.getByLabel("1번째 줄 이름").fill(n); await d.getByLabel("1번째 줄 학교").fill("가상새중"); await d.getByLabel("학생 연락처").fill("010-0000-7777"); await d.getByLabel("메모", { exact: true }).fill("가상 내가 쓴 메모"); };
const other = async (n: string, v: J = {}) => (await call("studentSave", { name: n, center_id: S.cen, school_name: "가상새중", ...v })).id as string;
const submit = (p: Page) => reg(p).getByRole("button", { name: "등록", exact: true }).click();

test("6 (등록 · ③) 쓰는 사이 다른 분이 같은 학생을 먼저 등록함 → 둘이 되지 않고 물음 · '이미 있는 학생으로'를 고르면 내가 쓴 연락처 · 메모가 들어가거나 안 들어갔다고 알림", async ({ page }) => {
  const n = "가상등록하나"; await regOpen(page); await write(page, n); const id = await other(n, { memo: "" }); await submit(page); const d = reg(page); await expect(d).toContainText("같은 학생으로 보입니다", LOAD); await shot(page, "6_같은학생"); expect.soft((await find(n)).length).toBe(1);
  await d.getByLabel(/^이미 있는 학생으로/).check(); await submit(page); await expect(d).toHaveCount(0, LOAD); await shot(page, "6_고른뒤"); const s = (await call("studentGet", { id })).student, h = await told(page), t = (await toasts(page).innerText()).replace(/\s+/g, " "); console.log("6 알림:", t, "· 저장된 것:", s.student_phone, s.memo); expect.soft((await find(n)).length).toBe(1);
  expect.soft((s.student_phone === "010-0000-7777" && s.memo === "가상 내가 쓴 메모") || /연락처|메모/.test(`${h} ${t}`), `쓴 연락처 · 메모가 말없이 버려짐 — 알림: ${t}`).toBe(true);
});

test("7 (등록 · ③) '다른 학생으로 새로(번호 1)'를 고르는 사이 다른 분이 그 번호를 씀 → 겹치지 않고 다시 물어 다음 번호로", async ({ page }) => {
  const n = "가상등록두리"; await other(n); await regOpen(page); await write(page, n); await submit(page); const d = reg(page); await expect(d).toContainText("번호 1", LOAD); await other(n, { name_no: 1 }); await d.getByLabel(/^이름이 같은 다른 학생으로/).check(); await submit(page); await expect(d).toContainText("번호 2", LOAD); await shot(page, "7_다시물음"); expect.soft((await find(n)).length).toBe(2);
  await d.getByLabel(/^이름이 같은 다른 학생으로/).check(); await submit(page); await expect(d).toHaveCount(0, LOAD); const all = await find(n); expect.soft(all.map((x) => Number(x.name_no)).sort()).toEqual([0, 1, 2]); const mine = (await call("studentGet", { id: all.find((x) => Number(x.name_no) === 2)!.id })).student; expect.soft([mine.student_phone, mine.memo]).toEqual(["010-0000-7777", "가상 내가 쓴 메모"]);
});

test("8 (등록 · ③) 고르는 사이 다른 분이 그 학생을 명단에서 뺌 → 된 것처럼 알리지 않고 까닭 · 쓴 것이 남아 이어 등록할 수 있음", async ({ page }) => {
  const n = "가상등록세찬", id = await other(n); await regOpen(page); await write(page, n); await submit(page); const d = reg(page); await expect(d).toContainText("같은 학생으로 보입니다", LOAD); await call("studentArchive", { id, archived: true }); await d.getByLabel(/^이미 있는 학생으로/).check(); await submit(page); await page.waitForTimeout(1500); await shot(page, "8_뺀학생");
  const left = await d.count(); console.log("8 창:", left ? (await d.innerText()).replace(/\s+/g, " ").slice(-260) : "닫힘", "· 알림:", await told(page)); expect.soft(left, "뺀 학생을 등록했다고 하고 닫지 않음").toBe(1); const s = (await call("studentGet", { id, include_archived: true })).student; expect.soft(s.status, "되살리지 않음").toBe("archived");
  if (left) { await expect.soft(d.getByLabel("메모", { exact: true })).toHaveValue("가상 내가 쓴 메모"); await submit(page); await page.waitForTimeout(1500); await shot(page, "8_다시등록"); const on = (await find(n)).filter((x) => x.status === "active"); console.log("8 다시 등록:", on.length, "명 ·", await told(page)); expect.soft(on.length, "새로 등록됨").toBe(1); }
});

test("9 (등록 · ③) 여러 명: 다섯 줄을 쓰는 사이 다른 분이 둘을 먼저 등록함 → 셋만 들어가고 둘은 줄이 남아 물음 · [빼기]하면 그대로", async ({ page }) => {
  const ns = ["가상여럿가", "가상여럿나", "가상여럿다", "가상여럿라", "가상여럿마"]; await regOpen(page); const d = reg(page); await d.getByRole("tab", { name: "여러 명" }).click(); const c = d.getByLabel("모두 이 센터로"); if (await c.count()) await c.selectOption(String(S.cen)); await d.getByRole("button", { name: "+ 5줄" }).click();
  for (const [i, n] of ns.entries()) { await d.getByLabel(`${i + 1}번째 줄 이름`).fill(n); await d.getByLabel(`${i + 1}번째 줄 학교`).fill("가상새중"); } await other(ns[1]); await other(ns[3]); await submit(page); await expect(d.getByText("같은 학생으로 보입니다")).toHaveCount(2, LOAD); await shot(page, "9_둘남음"); for (const n of ns) expect.soft((await find(n)).length, n).toBe(1);
  await expect.soft(d.getByLabel("1번째 줄 이름")).toHaveValue(ns[1]); await expect.soft(d.getByLabel("2번째 줄 이름")).toHaveValue(ns[3]); for (const r of await d.getByLabel("빼기", { exact: true }).all()) await r.check(); await submit(page); await page.waitForTimeout(1200); console.log("9 빼기 뒤:", await d.count() ? (await d.innerText()).replace(/\s+/g, " ").slice(-200) : "닫힘", "·", await told(page)); await shot(page, "9_뺀뒤"); for (const n of ns) expect.soft((await find(n)).length, n).toBe(1);
});

test("10 (등록 · ③) 입시 명단에 넣기: 학생을 고른 사이 다른 분이 같은 학년도에 먼저 넣음(생기부 진단만) · 명단에서 뺌 → 바꾸지 않고 까닭", async ({ page }) => {
  const a = await other("가상명단가", { entry_year: Number(day(0).slice(0, 4)) - 2 }), b = await other("가상명단나", { entry_year: Number(day(0).slice(0, 4)) - 2 }); await openAs(page, OWNER, `/#/${WS}/apply`, 45_000); await listen(page); await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click(); const d = reg(page); await d.getByRole("tab", { name: "입시 명단에 넣기" }).click();
  const pick = async (n: string) => { await d.getByLabel("학생 검색").fill(n); await d.getByRole("radio", { name: new RegExp(n) }).check(); return Number(await d.getByLabel("입시 학년도").inputValue()); }, put = async () => { await d.locator("[data-act=reg-pick-save]").click(); await page.waitForTimeout(1500); };
  const y = await pick("가상명단가"); await call("studentTrackSave", { student_id: a, school_year: y, adm_work: "record" }); await put(); await shot(page, "10_먼저넣음"); await expect.soft(d.getByRole("status").filter({ hasText: "이미" }), "이미 있다고 알림").toContainText(`${y}학년도`); const r = ((await call("studentGet", { id: a })).tracks.sci_regs as J[]).filter((x) => x.school_year === y); expect.soft([r.length, r[0]?.work_manage], "다른 분이 고른 구분 그대로").toEqual([1, false]);
  await pick("가상명단나"); await call("studentArchive", { id: b, archived: true }); await put(); await shot(page, "10_뺀학생"); const n = await d.count(); console.log("10 뺀 학생:", n ? (await d.innerText()).replace(/\s+/g, " ").slice(-200) : "창 닫힘"); expect.soft(n, "넣었다고 하고 닫지 않음").toBe(1); expect.soft(((await call("studentGet", { id: b, include_archived: true })).tracks.sci_regs as J[]).length).toBe(0);
});

const aim = (p: Page) => p.locator('[aria-label="AI 기능별 모델"]').first(), box = (p: Page, n: string) => aim(p).getByRole("textbox", { name: n, exact: true });
const feats = async () => (await call("aiModels")).features as J[], label = (f: J) => `${f.group} ${f.name} 모델 차례`;
const set = async (id: string, models: string[]) => { const f = (await feats()).find((x) => x.id === id)!; await call("aiModelsSave", { anyway: true, items: [{ id, models, no_temp: f.no_temp, from: { models: f.models, no_temp: f.no_temp } }] }); };
const keep = async (p: Page) => { await aim(p).getByRole("button", { name: "저장", exact: true }).click(); await p.waitForTimeout(900); const q = p.locator("dialog[open]"); if (await q.count()) { await q.last().getByRole("button", { name: /저장/ }).last().click(); await p.waitForTimeout(900); } };

test("11 (AI 모델 · ③) 한 기능을 쓰는 사이 다른 원장이 다른 기능 · 같은 기능을 바꿈 → 다른 기능의 값을 되돌리지 않고 · 같은 기능은 그 값을 보이고 고르게 함", async ({ page }) => {
  await openAs(page, OWNER, `/#/${WS}/admin/settings`, 45_000); await listen(page); const [f1, f2, f3] = await feats(); await expect(box(page, label(f1))).toBeVisible(LOAD); await box(page, label(f1)).fill("fake-mine-1"); await box(page, label(f2)).fill("fake-mine-2"); await set(f2.id, ["fake-their-2"]); await set(f3.id, ["fake-their-3"]);
  await keep(page); await expect(aim(page)).toContainText("그사이 바뀐 값", LOAD); await shot(page, "11_부딪힘"); await expect.soft(aim(page)).toContainText("fake-their-2"); await expect.soft(box(page, label(f1))).toHaveValue("fake-mine-1"); await expect.soft(box(page, label(f2))).toHaveValue("fake-mine-2"); await expect.soft(box(page, label(f3)), "안 건드린 칸은 저쪽 값").toHaveValue("fake-their-3");
  let m = await feats(); const of = (f: J) => m.find((x) => x.id === f.id)!.models; expect.soft([of(f2), of(f3)], "아직 덮지 않음").toEqual([["fake-their-2"], ["fake-their-3"]]); await aim(page).getByRole("button", { name: "그 값 쓰기" }).click(); await expect.soft(box(page, label(f2))).toHaveValue("fake-their-2"); await keep(page); m = await feats(); expect.soft([of(f1), of(f2), of(f3)]).toEqual([["fake-mine-1"], ["fake-their-2"], ["fake-their-3"]]);
});

test("12 (AI 모델 · ③) 화면을 본 뒤 다른 메뉴에 있는 사이 다른 원장이 바꿈 → 다시 들어오면 새로 고치지 않아도 지금 값", async ({ page }) => {
  await openAs(page, OWNER, `/#/${WS}/admin/settings`, 45_000); const f = (await feats())[3]; await expect(box(page, label(f))).toBeVisible(LOAD); await page.evaluate((u) => { location.hash = u; }, `#/${WS}/students`); await expect(page.getByLabel("학생 검색")).toBeVisible(LOAD); await set(f.id, ["fake-later"]);
  await page.evaluate((u) => { location.hash = u; }, `#/${WS}/admin/settings`); await expect(box(page, label(f))).toBeVisible(LOAD); await page.waitForTimeout(2500); await shot(page, "12_다시들어옴"); await expect.soft(box(page, label(f)), "다른 원장이 바꾼 값").toHaveValue("fake-later");
});
