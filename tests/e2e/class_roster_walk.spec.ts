// 실전특강 걷기(학생 · 반편성) — 넣기 → 저장 → 새로 고침 뒤 그대로 → 다른 화면에 같은 값 → 고치기 → 지우기를 화면으로 끝까지.
//   289 학생 넣기(붙여넣기 · 같은 이름) · 290 점수 · 메모 · 지난 반 · 담임 칸 · 291 반 옮기기 · 바로잡기 · 292 휴회 · 293 그만둠 · 다시 수강 · 294 담임 나눠 주기 · 295 새 학기
import { expect, type Page, test } from "@playwright/test";
import { type J, openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { answer, back, type Base, type Call, caller, day, fresh, goto, noDialog, OWNER, seedCourse, slow, top, WS } from "./class_walk_kit";
import { seedTermMock } from "./term_mock_seed";

test.describe.configure({ mode: "default", timeout: 150_000 });
const shot = shooter("class_roster_walk");
let call: Call, S: Base, t2 = 0;
const ses: Record<number, number> = {}, kid: Record<string, string> = {};
const url = (p: string, term = S.term) => `/#/${WS}/class/${term}/${p}`;
const roster = async () => (await call("rosterList", { course_id: S.course, term_id: S.term })).rows as J[];
const of = async (k: string) => (await roster()).find((r) => r.student_id === kid[k]);
const table = (page: Page) => page.getByRole("table", { name: "학생·반편성 표" });
/** 이름이 같은 학생은 학교로 가른다 */
const row = (page: Page, name: string, school = "") => table(page).locator("tbody tr").filter({ hasText: name }).filter({ hasText: school });
const saved = (page: Page) => expect(page.locator(".hsave")).toContainText("저장됨", { timeout: 15_000 });
const toasts = (page: Page) => page.locator("#toasts");
/** 그 회차의 주간 기록 명단에 이 이름이 있는지 */
const inSheet = async (page: Page, n: number, name: string, k = "가상일반") => {
  await goto(page, url(`week/now/${S.cls[k]}/${S.sub.대수}/s${ses[n]}`));
  await expect(page.locator("main")).toContainText("주간 기록");
  return page.locator("main tbody tr").filter({ hasText: name });
};

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(150_000); // 준비에도 걸음과 같은 시간(가상 자료를 하나씩 저장함)
  await resetDb();
  call = await caller(playwright);
  S = await seedCourse(call, { name: "가상 편성과정", term: [day(-60), day(-1)], classes: ["가상일반", "가상이반"], subjects: [["대수", "수학"], ["물리", "과학"]], staff: ["가상갑쌤", "가상을쌤"], students: [["가상있던", "가상일반"]] });
  kid.있던 = S.stu.가상있던;
  await call("classSetup", { kind: "term", course_id: S.course, name: "가상 새학기", starts_on: day(0), ends_on: day(90) });
  t2 = ((await call("classMeta")).terms as J[]).find((t) => t.name === "가상 새학기")!.id;
  for (const n of [-20, -10, -3]) {
    await call("sessionSave", { term_id: S.term, on_date: day(n), start_t: "10:00", end_t: "12:00", week_label: `${n === -20 ? 1 : n === -10 ? 2 : 3}주차`, cells: [{ class_id: S.cls.가상일반, subject_id: S.sub.대수, staff_id: S.staff.가상갑쌤 }, { class_id: S.cls.가상이반, subject_id: S.sub.대수, staff_id: S.staff.가상을쌤 }] });
    ses[n] = ((await call("classTerm", { term_id: S.term })).sessions as J[]).find((s) => s.on_date === day(n))!.id;
  }
  for (const [k, name, school] of [["첫", "가상같은", "가상첫중"], ["둘", "가상같은", "가상둘중"], ["다른", "가상다른", "가상첫중"], ["새봄", "가상새봄", "가상첫중"]]) kid[k] = (await call("studentSave", { name, center_id: S.cen, school_name: school })).id;
});

/** 앞 시험이 져서 자료를 새로 만들었을 때: 이름이 같은 둘 · 다른 학생을 과정에 넣고 첫째는 가상일반에(앞 시험이 이미 했으면 그대로) */
const ready = async () => {
  const had = new Set((await roster()).map((r) => r.student_id)), miss = ["첫", "둘", "다른"].map((k) => kid[k]).filter((id) => !had.has(id));
  if (miss.length) await call("rosterAdd", { course_id: S.course, student_ids: miss });
  if ((await of("첫"))!.class_id == null) await call("rosterSave", { course_id: S.course, term_id: S.term, student_id: kid.첫, field: "class_id", value: S.cls.가상일반 });
};

test("289 학생 넣기: 아무도 안 고름 · 이름 붙여넣기(빈 줄 · 겹친 줄 · 없는 이름 · 같은 이름 둘) · 찾기 → 새로 고침 · 이미 있는 학생은 안 나옴", async ({ page }) => {
  await openAs(page, OWNER, url("roster"));
  await expect(table(page).locator("tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "+ 학생 넣기" }).click();
  const put = top(page).getByRole("button", { name: "넣기", exact: true });
  await expect(put).toBeDisabled();
  await top(page).getByLabel("이름 붙여넣기").fill("가상다른\t가상첫중\n\n가상같은\n가상없는\n가상다른\n가상있던");
  await top(page).getByRole("button", { name: "명부에서 찾아 고르기" }).click();
  await expect(top(page).getByTestId("paste-sum")).toContainText("4명 중 1명 골랐습니다");
  await expect(top(page).getByTestId("paste-dup")).toContainText("가상같은 2명");
  await expect(top(page).getByTestId("paste-miss")).toContainText("가상없는, 가상있던");
  await top(page).locator("label.item").filter({ hasText: "가상같은" }).filter({ hasText: "가상둘중" }).getByRole("checkbox").check();
  await shot(page, "289_붙여넣기");
  const q = await slow(page, "rosterAdd");
  await put.dblclick(); await noDialog(page);
  expect(q.sent.length).toBe(1);
  q.off();
  await expect(toasts(page)).toContainText("2명을 넣었습니다");
  // 찾기로 나머지 같은 이름 하나
  await page.getByRole("button", { name: "+ 학생 넣기" }).click();
  await top(page).getByLabel("학생 검색").fill("가상같은"); await page.keyboard.press("Enter");
  await expect(top(page).locator("label.item").filter({ hasText: "가상같은" }), "이미 들어온 둘중은 안 나옴").toHaveCount(1);
  await top(page).locator("label.item").filter({ hasText: "가상같은" }).getByRole("checkbox").check();
  await put.click(); await noDialog(page);
  await fresh(page);
  await expect(table(page).locator("tbody tr")).toHaveCount(4);
  await expect(row(page, "가상같은")).toHaveCount(2);
  await expect(row(page, "가상같은", "가상둘중")).toHaveCount(1);
  // 다른 화면: 학생 메뉴의 그 학생에 이 과정
  await goto(page, `/#/${WS}/students/${kid.둘}/class`);
  await expect(page.getByTestId("stu-course").filter({ hasText: "가상 편성과정" })).toHaveCount(1);
  await back(page);
  await expect(table(page).locator("tbody tr")).toHaveCount(4);
});

test("290 칸 넣기: 옆 칸으로 이어 치기 · 0점 · 소수 · 넘는 점수 · 같은 이름 둘에 따로 · 첫 반 → 새로 고침 · 학생 화면 → 비우기", async ({ page }) => {
  await openAs(page, OWNER, url("roster"));
  const q = await slow(page, "rosterSave", 700);
  const r1 = row(page, "가상같은", "가상첫중"), r2 = row(page, "가상같은", "가상둘중"), c = (r: typeof r1, k: string) => r.getByLabel(k === "반" ? /^가상같은 \([^)]*\) 반$/ : new RegExp(`^가상같은.* ${k}$`));
  const F = (await r1.locator("input,select").evaluateAll((L) => L.map((x) => x.getAttribute("aria-label")))).join(" / ");
  console.log("[290 칸]", F);
  await c(r2, "메모").fill("가상 둘 메모"); // 뒤 칸부터
  await c(r1, "대수").click(); await page.keyboard.type("0"); await page.keyboard.press("Tab"); // 저장이 끝나기 전에 이어서
  await page.keyboard.type("85.5"); await page.keyboard.press("Tab");
  await page.keyboard.type("90"); await page.keyboard.press("Tab");
  await c(r1, "지난 반").fill("가상 옛반"); await c(r1, "메모").fill("가상 첫 메모");
  await c(r1, "담임").focus(); await c(r1, "담임").selectOption({ label: "가상갑쌤" });
  await expect.poll(() => q.sent.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(7);
  await expect(r1.locator("td.tot")).toHaveText("175.5", { timeout: 15_000 });
  await saved(page);
  q.off();
  await fresh(page);
  await expect(c(r1, "대수")).toHaveValue("0"); await expect(c(r1, "기하")).toHaveValue("85.5"); await expect(c(r1, "조합")).toHaveValue("90");
  await expect(r1.locator("td.tot")).toHaveText("175.5");
  await expect(c(r1, "지난 반")).toHaveValue("가상 옛반"); await expect(c(r1, "메모")).toHaveValue("가상 첫 메모"); await expect(c(r1, "담임")).toHaveValue(S.staff.가상갑쌤);
  await expect(c(r2, "메모"), "이름이 같아도 섞이지 않음").toHaveValue("가상 둘 메모"); await expect(c(r2, "대수")).toHaveValue(""); await expect(r2.locator("td.tot")).toHaveText("-");
  // 넘는 점수
  await c(r2, "대수").fill("-5"); await c(r2, "대수").blur();
  await page.waitForTimeout(900);
  console.log("[290 -5점]", JSON.stringify(await page.locator(".hsave").innerText()), JSON.stringify(await toasts(page).innerText()), JSON.stringify((await of("둘"))!.scores));
  expect((await of("둘"))!.scores.alg, "0 아래는 저장되지 않음").toBeNull();
  await c(r2, "대수").fill(""); await c(r2, "대수").blur();
  // 첫 반: 끝난 학기라 들어온 날을 묻지 않고 학기 처음부터 그 반(묻는 것은 지금 학기만 — 서버 joinFrom)
  await c(r1, "반").selectOption({ label: "가상일반" });
  await saved(page); await noDialog(page);
  await fresh(page);
  await expect(c(r1, "반")).toHaveValue(String(S.cls.가상일반));
  await expect(page.locator(`.kpi[data-cls="${S.cls.가상일반}"]`)).toContainText("2명");
  // 학생 화면
  await goto(page, `/#/${WS}/students/${kid.첫}/class`);
  await expect(page.getByTestId("stu-course").filter({ hasText: "가상 편성과정" })).toContainText("반: 가상일반");
  await back(page);
  // 비우기
  await c(r1, "기하").fill(""); await c(r1, "기하").blur();
  await expect(r1.locator("td.tot")).toHaveText("90", { timeout: 15_000 });
  await c(r1, "메모").fill(""); await c(r1, "메모").blur();
  await c(r1, "담임").selectOption({ label: "없음" });
  await saved(page);
  await expect.poll(async () => [(await of("첫"))!.note, (await of("첫"))!.homeroom_staff_id]).toEqual(["", null]);
  await fresh(page);
  await expect(c(r1, "기하")).toHaveValue(""); await expect(c(r1, "대수")).toHaveValue("0"); await expect(c(r1, "메모")).toHaveValue(""); await expect(c(r1, "담임")).toHaveValue("");
  await shot(page, "290_표");
});

test("291 반 옮기기: 까닭 없이 · 날짜 비움 → 지난 날로 옮김 → 그 전 주는 앞 반, 그 뒤는 새 반 → 바로잡기로 되돌림", async ({ page }) => {
  await ready();
  await call("recordSave", { session_id: ses[-20], class_id: S.cls.가상일반, student_id: kid.첫, field: "hw", value: "A" });
  await call("recordSave", { session_id: ses[-3], class_id: S.cls.가상일반, student_id: kid.첫, field: "hw", value: "B" });
  await openAs(page, OWNER, url("roster"));
  const r1 = row(page, "가상같은", "가상첫중"), sel = r1.getByLabel(/ 반$/).first();
  await r1.getByRole("button", { name: /^반 옮기기·쉬기/ }).click();
  const go = top(page).getByRole("button", { name: "옮기기", exact: true });
  await go.click();
  await expect(page.locator("body")).toContainText("옮길 반을 고르세요");
  await top(page).getByLabel("옮길 반").selectOption({ label: "가상이반" });
  await top(page).getByLabel("옮긴 날").fill("");
  await go.click();
  await expect(page.locator("body")).toContainText("옮긴 날을 넣으세요");
  await top(page).getByLabel("옮긴 날").fill(day(-5));
  await go.click();
  await expect(page.locator("body")).toContainText("까닭(승급 · 하락 · 기타)을 고르세요");
  await top(page).getByRole("radiogroup", { name: "까닭" }).getByLabel("하락").check();
  await top(page).getByLabel("옮기기 메모").fill("가상 이동");
  await shot(page, "291_옮기기창");
  const q = await slow(page, "classMove");
  await go.dblclick(); await noDialog(page);
  expect(q.sent.length).toBe(1);
  q.off();
  console.log("[291 알림]", JSON.stringify(await toasts(page).innerText()));
  await fresh(page);
  await expect(sel).toHaveValue(String(S.cls.가상이반));
  await expect(await inSheet(page, -20, "가상같은")).toHaveCount(1);
  await expect(await inSheet(page, -3, "가상같은")).toHaveCount(0);
  const nw = await inSheet(page, -3, "가상같은", "가상이반");
  await expect(nw).toHaveCount(1);
  console.log("[291 새 반 줄]", JSON.stringify(await nw.locator("input,select,button").evaluateAll((L) => L.map((x) => (x as HTMLInputElement).value ?? x.textContent)).then((x) => x.slice(0, 12))));
  await goto(page, url("roster"));
  await r1.getByRole("button", { name: /^반 옮기기·쉬기/ }).click();
  await top(page).locator("summary").click();
  await expect(top(page).getByTestId("move-history")).toContainText(`${day(-5)} 가상일반 → 가상이반 하락 (가상 이동)`);
  await top(page).getByRole("button", { name: "바로잡기" }).click();
  console.log("[291 바로잡기 물음]", JSON.stringify((await top(page).innerText()).slice(0, 300)));
  if (await page.locator("dialog[open]").count() > 1) await top(page).locator(".df button").last().click();
  await expect(page.locator("dialog[open]").getByTestId("move-now-class")).toHaveText("가상일반");
  await top(page).getByRole("button", { name: "닫기" }).last().click(); await noDialog(page);
  await fresh(page);
  await expect(sel).toHaveValue(String(S.cls.가상일반));
  await expect(await inSheet(page, -3, "가상같은")).toHaveCount(1);
  const rec = ((await call("weekSheet", { term_id: S.term, class_id: S.cls.가상일반, subject_id: S.sub.대수, week_id: ((await call("weekStatus", { term_id: S.term })).weeks as J[]).find((x) => JSON.stringify(x).includes("3주차"))!.id })).rows as J[]).find((x) => (x.student.id ?? x.student_id) === kid.첫);
  console.log("[291 되돌린 뒤 기록]", JSON.stringify(rec).slice(0, 300));
  expect(JSON.stringify(rec), "옮겨 간 기록이 제자리로").toContain('"B"');
});

test("292 휴회: 시작 날 비움 → 넣기 · 고치기 · 거두기 → 휴회 중으로 두고 뒤로 가기 → 복귀 · 주간 기록에 쉬는 동안", async ({ page }) => {
  await ready();
  await openAs(page, OWNER, url("roster"));
  const r1 = row(page, "가상같은", "가상첫중"), open = async () => { await r1.getByRole("button", { name: /^반 옮기기·쉬기/ }).click(); await top(page).getByRole("tab", { name: "휴회 · 복귀" }).click(); }, put = () => top(page).getByRole("button", { name: "휴회 넣기" });
  await open();
  await top(page).getByLabel("휴회 시작 날").fill(""); // 처음 값은 오늘
  await put().click();
  await expect(page.locator("body")).toContainText("휴회 시작 날을 넣으세요");
  await top(page).getByLabel("휴회 복귀 날").fill(day(-5)); await top(page).getByLabel("휴회 시작 날").fill(day(-12)); // 끝부터
  const q = await slow(page, "classMove"), n0 = q.sent.length;
  await put().dblclick();
  await expect(top(page).getByTestId("pause-row")).toHaveCount(1, { timeout: 15_000 });
  console.log("[292 보냄]", q.sent.length - n0);
  q.off();
  await top(page).getByRole("button", { name: `${day(-12)} 휴회 고치기` }).click();
  await top(page).getByLabel("고칠 휴회 시작 날").fill(day(-11)); await top(page).getByLabel("고칠 휴회 메모").fill("가상 쉼");
  await top(page).getByTestId("pause-edit").getByRole("button", { name: "저장" }).click();
  await expect(top(page).getByTestId("pause-row")).toContainText(day(-11));
  await shot(page, "292_휴회창");
  await top(page).locator(".df").getByRole("button", { name: "닫기" }).click(); await noDialog(page);
  await fresh(page);
  await expect(r1.locator("[data-st]")).toHaveText("수강 중");
  const mid = await inSheet(page, -10, "가상같은");
  console.log("[292 쉬는 날 줄]", await mid.count(), JSON.stringify((await mid.allInnerTexts()).join("|").slice(0, 200)));
  await expect(await inSheet(page, -3, "가상같은")).toHaveCount(1);
  await goto(page, url("roster"));
  await open();
  await top(page).getByRole("button", { name: `${day(-11)} 휴회 거두기` }).click();
  await top(page).getByRole("button", { name: "거두기" }).click();
  await expect(top(page)).toContainText("휴회한 적이 없습니다");
  // 휴회 중
  await top(page).getByLabel("휴회 시작 날").fill(day(-4)); await put().click();
  await expect(top(page).getByTestId("move-now-status")).toContainText("휴회 중");
  await top(page).locator(".df").getByRole("button", { name: "닫기" }).click(); await noDialog(page);
  await fresh(page);
  await expect(r1.locator("[data-st]")).toHaveText("휴회");
  await goto(page, `/#/${WS}/students/${kid.첫}/class`);
  await expect(page.getByTestId("stu-course").filter({ hasText: "가상 편성과정" })).toContainText("휴회");
  await back(page);
  await open();
  await top(page).getByTestId("pause-back").getByLabel("복귀 날").fill(day(-1));
  await top(page).getByRole("button", { name: "복귀", exact: true }).click();
  await expect(top(page).getByTestId("move-now-status")).toHaveText("수강 중");
  await top(page).locator(".df").getByRole("button", { name: "닫기" }).click(); await noDialog(page);
  await fresh(page);
  await expect(r1.locator("[data-st]")).toHaveText("수강 중");
});

test("293 그만둠: 이름이 같은 다른 학생은 그대로 · 날짜 비움 · 그 전 주는 남음 → 날짜 고치기 → 다시 수강 · 되돌리기", async ({ page }) => {
  await ready();
  await openAs(page, OWNER, url("roster"));
  const r1 = row(page, "가상같은", "가상첫중"), r2 = row(page, "가상같은", "가상둘중");
  await r1.getByRole("button", { name: /그만둠$/ }).click();
  await top(page).getByLabel("그만둔 날").fill("");
  await top(page).getByRole("button", { name: "그만둠", exact: true }).click();
  await page.waitForTimeout(600);
  console.log("[293 날짜 비움]", await page.locator("dialog[open]").count(), JSON.stringify(await page.locator("dialog[open]").allInnerTexts()), JSON.stringify(await toasts(page).innerText()), (await of("첫"))!.status, (await of("첫"))!.left_on);
  if (await page.locator("dialog[open]").count()) {
    await top(page).getByLabel("그만둔 날").fill(day(-5));
    const q = await slow(page, "rosterSave");
    await top(page).getByRole("button", { name: "그만둠", exact: true }).dblclick(); await noDialog(page);
    expect(q.sent.length).toBe(1);
    q.off();
  }
  await expect(r1).toHaveCount(0); await expect(r2).toHaveCount(1);
  await fresh(page);
  await expect(r1).toHaveCount(0);
  await page.getByLabel("그만둔 학생도 보기").check();
  await expect(r1.locator("[data-left]")).toContainText("까지 수강");
  await expect(await inSheet(page, -20, "가상같은")).toHaveCount(1);
  await expect(await inSheet(page, -3, "가상같은")).toHaveCount(0);
  await goto(page, url("roster"));
  await page.getByLabel("그만둔 학생도 보기").check();
  await r1.getByRole("button", { name: /그만둔 날 고치기$/ }).click();
  await top(page).getByLabel("그만둔 날").fill(day(-2)); await top(page).getByRole("button", { name: "저장", exact: true }).click(); await noDialog(page);
  await fresh(page); // 본 주를 다시 열 때 옛 명단이 남는 것은 class_stale_sheet 가 따로 본다
  await expect(await inSheet(page, -3, "가상같은")).toHaveCount(1);
  await goto(page, url("roster"));
  await page.getByLabel("그만둔 학생도 보기").check();
  await shot(page, "293_그만둔학생");
  await r1.getByRole("button", { name: /다시 수강$/ }).click();
  await top(page).getByRole("button", { name: "다시 수강", exact: true }).click(); await noDialog(page);
  await fresh(page);
  await expect(r1.locator("[data-st]")).toHaveText("수강 중");
  // 되돌리기 두 번: 다시 수강 → 그만둠 → 처음
  for (const st of ["그만둠", "수강 중"]) {
    await page.getByRole("button", { name: "바뀐 내역", exact: true }).click();
    const q = await slow(page, "classUndo", 1500);
    await top(page).getByRole("button", { name: /되돌리기/ }).first().click();
    if (await page.locator("dialog[open]").count() > 1) await top(page).getByRole("button", { name: "되돌리기", exact: true }).click();
    await expect.poll(() => q.sent.length, "저장을 보냄").toBe(1);
    await page.keyboard.press("Escape"); // 저장이 끝나기 전에 떠남(기다리지 않음) → 물음은 저장이 되면 스스로 닫힘
    const asked = page.getByRole("dialog", { name: "닫을까요?" });
    console.log("[293 저장 중 Esc]", st, await asked.count(), JSON.stringify(await page.locator("dialog[open]").evaluateAll((L) => L.map((x) => x.getAttribute("aria-label")))));
    await expect.poll(async () => (await of("첫"))!.status).toBe(st === "그만둠" ? "left" : "active");
    await expect(asked, "저장이 끝난 뒤 물음이 남지 않음").toHaveCount(0);
    if (await page.locator("dialog[open]").count()) await page.keyboard.press("Escape");
    await noDialog(page);
    expect(q.sent.length, "한 번만 보냄").toBe(1); q.off();
    await fresh(page);
    if (st === "그만둠") await page.getByLabel("그만둔 학생도 보기").check();
    console.log("[293 되돌린 뒤]", st, JSON.stringify(await r1.locator("[data-st]").allInnerTexts()), (await of("첫"))!.left_on);
    await expect(r1.locator("[data-st]")).toHaveText(st);
    if (st === "그만둠") await page.getByLabel("그만둔 학생도 보기").uncheck();
  }
});

test("294 담임 차례로 나눠 주기: 시험을 고름 · 차례 바꾸기 · 미리 보기 = 적용 → 반편성 표에 같은 담임 → 한 명 바꾸기 · 비우기", async ({ page }) => {
  await ready();
  for (const [i, k, name] of [[0, "둘", "가상이반"], [1, "다른", "가상이반"]] as [number, string, string][]) { void i; await call("rosterSave", { course_id: S.course, term_id: S.term, student_id: kid[k], field: "class_id", value: S.cls[name] }); }
  const rows = (a: number[]) => ["첫", "둘", "다른", "있던"].map((k, i) => ({ student_id: kid[k], m: a[i], s: 0 }));
  for (const [i, a] of [[40, 30, 20, 0], [30, 40, 10, 0]].entries()) await seedTermMock((x, b) => call(x, b), { term_id: S.term, school_year: 2097, round: i + 1, date: day(-30 + i * 8), mathMax: 40, sciMax: 30, rows: rows(a) });
  await openAs(page, OWNER, url("roster"));
  await page.getByRole("tab", { name: "담임", exact: true }).click();
  await page.getByRole("button", { name: "담임 차례로 나눠 주기" }).click();
  const names = async () => (await top(page).locator("li[data-staff]").allInnerTexts()).map((t) => /가상[갑을]쌤/.exec(t)![0]);
  console.log("[294 차례]", JSON.stringify(await names()));
  await top(page).getByRole("button", { name: "가상을쌤 위로" }).click();
  expect((await names())[0]).toBe("가상을쌤");
  for (const n of ["가상갑쌤", "가상을쌤"]) if (!await top(page).getByLabel(`${n} 맡기`).isChecked()) await top(page).getByLabel(`${n} 맡기`).check();
  await expect(top(page).getByRole("button", { name: "적용", exact: true })).toBeDisabled();
  await top(page).getByRole("button", { name: "미리 보기" }).click();
  await expect(top(page).getByRole("table", { name: "나눠 주기 미리 보기" }).locator("tbody tr")).toHaveCount(4);
  const pv = (await top(page).getByRole("table", { name: "나눠 주기 미리 보기" }).locator("tbody tr").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
  console.log("[294 미리 보기]", JSON.stringify(pv));
  expect(pv).toHaveLength(4);
  await shot(page, "294_미리보기");
  await top(page).getByRole("button", { name: "적용", exact: true }).click();
  if (await page.locator("dialog[open]").count() > 1) await top(page).getByRole("button", { name: "적용", exact: true }).click();
  await noDialog(page);
  await page.getByRole("tab", { name: "지금 반" }).click();
  await fresh(page);
  const home = async (name: string, school: string) => await row(page, name, school).getByLabel(/ 담임$/).evaluate((s) => (s as HTMLSelectElement).selectedOptions[0].textContent!.trim());
  const want = (name: string, school: string) => /가상[갑을]쌤/.exec(pv.find((t) => t.includes(name) && t.includes(school))!)![0];
  for (const [n, s] of [["가상같은", "가상첫중"], ["가상같은", "가상둘중"], ["가상다른", "가상첫중"], ["가상있던", "가상중"]]) expect(await home(n, s), `${n} ${s}`).toBe(want(n, s));
  await row(page, "가상다른").getByLabel(/ 담임$/).selectOption({ label: "없음" });
  await saved(page);
  await fresh(page);
  expect(await home("가상다른", "")).toBe("없음");
  await goto(page, url("roster/homeroom"));
  await expect(page.getByLabel("담임 고르기", { exact: true })).toContainText("전체 · 학생 4명");
  await shot(page, "294_담임표");
});

test("295 새 학기: 임시 저장 · 고친 채 뒤로 가기는 물음 · 빈칸은 빠짐 → 넣기 → 새 학기 명단 · 앞 학기는 그대로", async ({ page }) => {
  await ready();
  if ((await of("다른"))!.class_id !== S.cls.가상이반) await call("rosterSave", { course_id: S.course, term_id: S.term, student_id: kid.다른, field: "class_id", value: S.cls.가상이반 });
  await openAs(page, OWNER, url("roster"));
  await page.getByRole("tab", { name: "새 학기 반" }).click();
  const list = page.locator('table[aria-label="새 학기 반 나누기 명단"]'), pick = (k: string) => list.locator(`tr[data-sid="${kid[k]}"]`).getByLabel(/ 새 학기 반$/);
  await expect(list.locator("tbody tr")).toHaveCount(4);
  await pick("첫").selectOption({ label: "가상이반" });
  await pick("둘").selectOption({ label: "가상일반" });
  await pick("있던").selectOption({ label: "가상일반" });
  await list.locator(`tr[data-sid="${kid.있던}"]`).getByLabel(/ 쉬면서 시작$/).check();
  await page.goBack(); // 고친 채 뒤로 가기
  await expect(top(page)).toContainText("저장하지 않은");
  await answer(page, "머무르기");
  await expect(pick("첫"), "고친 것이 남음").toHaveValue(String(S.cls.가상이반));
  await page.getByRole("button", { name: "임시 저장 (3명)" }).click();
  await expect(page.getByRole("button", { name: "임시 저장", exact: true })).toBeDisabled();
  await fresh(page);
  await expect(pick("첫")).toHaveValue(String(S.cls.가상이반)); await expect(pick("둘")).toHaveValue(String(S.cls.가상일반)); await expect(pick("다른")).toHaveValue("");
  await shot(page, "295_새학기");
  await page.getByRole("button", { name: "새 학기에 넣기" }).click();
  await expect(top(page), "고르지 않은 학생을 알림").toContainText("지금 반 그대로 둡니다"); await expect(top(page)).toContainText("가상다른");
  console.log("[295 적용 창]", JSON.stringify((await top(page).innerText()).slice(0, 700)));
  await top(page).getByRole("button", { name: "적용", exact: true }).click(); await noDialog(page);
  await goto(page, url("roster", t2));
  await fresh(page);
  const cls2 = (r: ReturnType<typeof row>) => r.locator("select").first();
  await expect(cls2(row(page, "가상같은", "가상첫중"))).toHaveValue(String(S.cls.가상이반));
  await expect(cls2(row(page, "가상같은", "가상둘중"))).toHaveValue(String(S.cls.가상일반));
  await expect(row(page, "가상있던").locator("[data-st]")).toHaveText("휴회");
  console.log("[295 빠진 학생]", JSON.stringify((await row(page, "가상다른").allInnerTexts()).join("|").slice(0, 200)));
  await shot(page, "295_새학기명단");
  // 앞 학기의 주간 기록 명단은 그대로
  await expect(await inSheet(page, -3, "가상같은")).toHaveCount(1);
  await expect(await inSheet(page, -3, "가상다른", "가상이반")).toHaveCount(1);
});
