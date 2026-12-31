// 주간 기록을 휴대폰으로 넣기(항목 218): 항목 하나씩 반 전체 · 한 명씩 넣기 · 남은 학생 모두 출석 · 아직 안 보낸 칸. 폭 390 x 844 와 360 x 740.
//   넣은 값은 PC 표 · 새로 고침 뒤 · 평가에서 다시 본다. 자료는 모두 가상(파일마다 DB 를 비우고 스스로 만든다).
import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { apiCall, type J, settled, token } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";
import { mkdirSync } from "node:fs";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const S: J = {}, LOAD = { timeout: 15_000 }, T1 = "wkp1@test.kr";
const N = Array.from({ length: 15 }, (_, i) => `가상${"가나다라마바사아자차카타파하고"[i]}온`);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/week_phone`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await settled(page); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const act = (r: { postDataJSON(): unknown }) => (r.postDataJSON() as J | null)?.action as string | undefined;
let call: (a: string, b?: J) => Promise<J>;
test.beforeEach(({ request }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, "weiz"); });

const list = (page: Page) => page.locator(".wkp-list");
const item = (page: Page, f: string) => page.locator(`.wkp-items [data-item=${f}]`);
const count = (page: Page, f: string) => item(page, f).locator("span");
const line = (page: Page, n: string) => list(page).locator("li").filter({ hasText: n });
const btn = (page: Page, n: string, v: string) => line(page, n).getByRole("button", { name: v, exact: true });
const num = (page: Page, n: string, l: string) => page.getByLabel(`${n} ${l}`, { exact: true });
const bar = (page: Page) => page.getByTestId("week-unsent");
const savest = (page: Page) => page.locator(".hsave .savest");
const row = async (n: string, sid = S.s1, cls = S.A): Promise<J> => (await call("weeklySheet", { session_id: sid, class_id: cls })).records.find((r: J) => r.student_id === S.kid[n]) ?? {};
const field = (n: string, f: string) => async () => (await row(n))[f] ?? null;
const put = (n: string, f: string, value: unknown) => call("recordSave", { session_id: S.s1, class_id: S.A, student_id: S.kid[n], field: f, value });
/** 이 반 이 주의 기록을 모두 비운다 */
const wipe = async () => { for (const f of ["att", "hw", "test", "beh"]) await call("recordsPaste", { session_id: S.s1, class_id: S.A, field: f, rows: N.map((n) => ({ student_id: S.kid[n], value: null })) }); };
async function open(page: Page, o: { email?: string; path?: string; w?: number; h?: number } = {}): Promise<void> {
  await prepare(page);
  await page.setViewportSize({ width: o.w ?? 390, height: o.h ?? 844 });
  await page.goto("/");
  await loginAs(page, o.email ?? "owner@test.kr", "가상원장");
  await page.goto(`/#/weiz/class/${S.term}/${o.path ?? `week/now/${S.A}/${S.alg}/${S.w1}`}`);
  await expect(page.locator(".wkp-list li, .wkp-cards .card, table.g tbody tr").first()).toBeVisible(LOAD);
}
/** 이 화면의 크기 기준: 옆으로 밀리지 않음 · 누르는 단추 높이 44 이상 · 넣는 칸 글자 16 이상 · 줄이 화면 안에 다 들어옴 */
async function fits(page: Page, where: string): Promise<void> {
  const bad = await page.evaluate(() => {
    const out: string[] = [], W = innerWidth;
    if (document.documentElement.scrollWidth > W || document.querySelector("main")!.scrollWidth > W) out.push("쪽이 옆으로 밀림");
    for (const e of document.querySelectorAll<HTMLElement>(".wkp-by button,.wkp button,.wkp input,.wkp-cards :is(select,input),.wkp-unsent button")) {
      const b = e.getBoundingClientRect(), n = `${e.getAttribute("aria-label") ?? e.textContent}`;
      if (b.height < 44) out.push(`${n} 높이 ${b.height}`);
      if (parseFloat(getComputedStyle(e).fontSize) < 16) out.push(`${n} 글자 ${getComputedStyle(e).fontSize}`);
      if (!e.closest(".wkp-items") && (b.left < 0 || b.right > W)) out.push(`${n} 화면 밖 ${b.left}~${b.right}`);
      if (e.scrollWidth > e.clientWidth + 1) out.push(`${n} 글자 잘림`);
    }
    return out;
  });
  expect(bad, where).toEqual([]);
}
const inside = async (page: Page, d: Locator, where: string) => {
  await settled(page);
  const bad = await d.evaluate((x) => [...x.querySelectorAll<HTMLElement>("h2,p,button,b")].filter((e) => e.offsetParent).map((e) => [e.textContent!.trim(), e.getBoundingClientRect()] as const)
    .filter(([, b]) => b.left < 0 || b.right > innerWidth || b.top < 0 || b.bottom > innerHeight).map(([t]) => t));
  expect(bad, where).toEqual([]);
};

test("준비: 과정 · 학기 · 과목 둘 · 반 둘 · 주 둘 · 학생 열다섯 · 선생님 하나", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "가상원장");
  const setup = (b: J) => call("classSetup", b);
  await setup({ kind: "course", name: "가상 휴대폰과정" });
  const course_id = (await call("classMeta")).courses[0].id;
  await setup({ kind: "term", course_id, name: "가상 휴대폰학기" });
  await setup({ kind: "subject", course_id, name: "가상대수", category: "수학" });
  await setup({ kind: "subject", course_id, name: "가상물리", category: "과학" });
  for (const name of ["가상가반", "가상나반"]) await setup({ kind: "class", course_id, name });
  await token(request, T1, "가상강사일");
  await call("userSave", { email: T1, name: "가상강사일", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_weekly", role: "editor" }] });
  await call("staffSave", { name: "가상강사일", email: T1 });
  const m = await call("classMeta");
  S.term = m.terms[0].id; [S.A, S.B] = ["가상가반", "가상나반"].map((n) => m.classes.find((x: J) => x.name === n).id);
  [S.alg, S.phy] = ["가상대수", "가상물리"].map((n) => m.subjects.find((x: J) => x.name === n).id);
  const staff_id = m.staff.find((x: J) => x.name === "가상강사일").id;
  for (const [on_date, week_label] of [["2026-12-26", "1주"], ["2027-01-02", "2주"]]) {
    await call("sessionSave", { term_id: S.term, on_date, start_t: "10:00", end_t: "12:00", week_label, cells: [{ class_id: S.A, subject_id: S.alg }, { class_id: S.B, subject_id: S.alg, staff_id }] });
    await call("sessionSave", { term_id: S.term, on_date, start_t: "13:00", end_t: "15:00", week_label, cells: [{ class_id: S.A, subject_id: S.phy }] });
  }
  for (const label of ["1주", "2주"]) await call("weekSave", { term_id: S.term, category: "수학", label });
  const t = await call("classTerm", { term_id: S.term });
  S.s1 = t.sessions.find((x: J) => x.on_date === "2026-12-26" && x.start_t.startsWith("10")).id;
  [S.w1, S.w2] = ["1주", "2주"].map((l) => t.weeks.find((x: J) => x.category === "수학" && x.label === l).id);
  // 둘째 학기: 같은 반 · 과목, 다른 주(학기를 바꾼 뒤 값이 섞이지 않는지)
  await setup({ kind: "term", course_id, name: "가상 휴대폰둘째" });
  S.term2 = (await call("classMeta")).terms.find((x: J) => x.name === "가상 휴대폰둘째").id;
  await call("sessionSave", { term_id: S.term2, on_date: "2027-02-06", start_t: "10:00", end_t: "12:00", week_label: "1주", cells: [{ class_id: S.A, subject_id: S.alg }] });
  await call("weekSave", { term_id: S.term2, category: "수학", label: "1주" });
  S.kid = {};
  for (const n of [...N, "가상나반이"]) S.kid[n] = (await call("studentSave", { name: n, school_name: "가상중학교" })).id;
  await call("rosterAdd", { course_id, student_ids: Object.values(S.kid) });
  const rows = (await call("rosterList", { course_id })).rows as J[];
  for (const [n, id] of Object.entries(S.kid)) await call("rosterSave", { course_id, student_id: id, ver: rows.find((x) => x.student_id === id)!.ver, class_id: n === "가상나반이" ? S.B : S.A });
});

test("열다섯 명: 출결 → 과제 → 테스트를 차례로 넣음 · 넣은 수 · PC 표와 새로 고침 뒤 같은 값 · 평가에도 같은 값", async ({ page }) => {
  await open(page);
  await expect(list(page).locator("li")).toHaveCount(15);
  await expect(page.locator(".wkp-items button b")).toHaveText(["출결", "교재 미지참", "태도 지적한 번수", "오답노트 미흡 번수", "과제(A~D)", /^발표/, "테스트(점수)"]);
  await expect(page.getByRole("button", { name: "엑셀에서 붙여넣기" })).toHaveCount(0);
  await expect(count(page, "att")).toHaveText("0/15");
  await fits(page, "출결 390"); await shot(page, "01_항목줄_출결_처음");
  await btn(page, N[1], "지각").click();
  await btn(page, N[2], "결석").click();
  await expect(count(page, "att")).toHaveText("2/15");
  await page.getByRole("button", { name: "남은 학생 모두 출석 (13명)" }).click();
  await expect(count(page, "att")).toHaveText("15/15", LOAD);
  await expect(page.getByRole("button", { name: "출결을 모두 넣었습니다" })).toBeDisabled();
  await expect(btn(page, N[1], "지각")).toHaveAttribute("aria-pressed", "true");
  await expect(btn(page, N[2], "결석")).toHaveAttribute("aria-pressed", "true");
  await expect(savest(page)).toHaveText("저장됨", LOAD);
  await expect(page.locator("#toasts"), "방금 내가 넣은 학생을 다른 분이 넣었다고 알리지 않음").not.toContainText("그사이 다른 분이");
  await shot(page, "02_출결_모두");

  await item(page, "hw").click();
  await expect(count(page, "hw")).toHaveText("0/14"); // 결석한 학생은 과제가 D 로 굳어 넣을 칸이 없다
  await expect(btn(page, N[2], "D")).toBeDisabled();
  const HW = N.map((_, i) => "ABCD"[i % 4]);
  for (const [i, n] of N.entries()) if (i !== 2) await btn(page, n, HW[i]).click();
  await expect(count(page, "hw")).toHaveText("14/14");
  await fits(page, "과제 390"); await page.locator("main").evaluate((m) => { m.scrollTop = 0; }); await shot(page, "03_과제");

  await item(page, "test").click();
  const TS = N.map((_, i) => (i === 0 ? 0 : i === 5 ? 100 : 60 + i * 2.5));
  for (const [i, n] of N.entries()) if (i !== 2) await num(page, n, "테스트").fill(String(TS[i])); // 다음 칸을 바로 누름(칸을 떠나며 저장)
  await num(page, N[14], "테스트").blur();
  await expect(count(page, "test")).toHaveText("14/15", LOAD);
  await fits(page, "테스트 390"); await page.locator("main").evaluate((m) => { m.scrollTop = 0; }); await shot(page, "04_테스트");
  await expect(savest(page)).toHaveText("저장됨", LOAD);

  const want = async (where: string) => {
    for (const [i, n] of N.entries()) {
      const r = await row(n);
      expect([r.att, r.hw ?? null, r.test ?? null], `${where} ${n}`).toEqual([i === 1 ? "지각" : i === 2 ? "결석" : "출석", i === 2 ? null : HW[i], i === 2 ? null : TS[i]]);
    }
  };
  await want("서버");
  await page.reload();
  await expect(count(page, "test")).toHaveText("14/15", LOAD);
  await item(page, "test").click();
  for (const [i, n] of N.entries()) await expect(num(page, n, "테스트")).toHaveValue(i === 2 ? "" : String(TS[i]));
  // PC 표
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.reload();
  await expect(page.getByLabel(`${N[0]} 출결`, { exact: true })).toBeVisible(LOAD);
  await expect(page.locator(".wkp, .wkp-by")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "엑셀에서 붙여넣기" })).toBeVisible();
  for (const [i, n] of N.entries()) {
    await expect(page.getByLabel(`${n} 출결`, { exact: true })).toHaveValue(i === 1 ? "지각" : i === 2 ? "결석" : "출석");
    await expect(page.getByLabel(`${n} 과제`, { exact: true })).toHaveValue(i === 2 ? "D" : HW[i]);
    await expect(page.getByLabel(`${n} 테스트`, { exact: true })).toHaveValue(i === 2 ? "" : String(TS[i]));
  }
  await shot(page, "90_PC_표");
  // 평가: 한 주만 넣었으니 그 학생의 과목 점수가 넣은 값 그대로
  const ev = await call("evalClass", { term_id: S.term, class_id: S.A });
  for (const [i, n] of N.entries()) {
    const c = ev.rows.find((x: J) => (x.student_id ?? x.id) === S.kid[n]).comp[S.alg];
    expect([c.homework, c.test], `평가 ${n}`).toEqual([i === 2 ? 0 : { A: 100, B: 60, C: 20, D: 0 }[HW[i]], i === 2 ? null : TS[i]]);
  }
});

test("숫자 칸: 숫자가 아닌 글 · 만점 넘는 점수는 저장하지 않음 · 0점 · 빈칸으로 되돌리기 · 횟수 늘리기", async ({ page }) => {
  await wipe();
  await open(page, { w: 360, h: 740 });
  await item(page, "test").click();
  const t = num(page, N[0], "테스트"), db = field(N[0], "test");
  await t.fill("85"); await t.blur();
  await expect.poll(db, LOAD).toBe(85);
  await t.click(); await t.press("End"); await t.pressSequentially("e"); await t.blur();
  await expect(page.locator("#toasts")).toContainText("숫자로 읽을 수 없는 글");
  await expect(t).toHaveValue("85");
  await t.fill("101"); await t.blur();
  await expect(page.locator("#toasts")).toContainText("0~100 점");
  await expect(t).toHaveValue("85");
  expect(await db()).toBe(85);
  await t.fill("0"); await t.blur();
  await expect.poll(db, LOAD).toBe(0);
  await expect(count(page, "test")).toHaveText("1/15");
  await t.fill(""); await t.blur();
  await expect.poll(db, LOAD).toBe(null);
  await expect(count(page, "test")).toHaveText("0/15", LOAD);
  await fits(page, "테스트 360");
  await item(page, "beh").click();
  await fits(page, "태도 360");
  const up = page.getByRole("button", { name: `${N[0]} 태도 지적한 번수 한 번 늘리기` }), down = page.getByRole("button", { name: `${N[0]} 태도 지적한 번수 한 번 줄이기` });
  await expect(down).toBeDisabled();
  await up.click(); await up.click(); await up.click(); await down.click(); // 저장을 기다리지 않고 잇달아
  await expect(num(page, N[0], "태도 지적")).toHaveValue("2");
  await expect.poll(field(N[0], "beh"), LOAD).toBe(2);
  // 치던 숫자를 떠나지 않고 늘리기를 누름: 친 값에서 하나 더
  await num(page, N[1], "태도 지적").fill("4");
  await page.getByRole("button", { name: `${N[1]} 태도 지적한 번수 한 번 늘리기` }).click();
  await expect.poll(field(N[1], "beh"), LOAD).toBe(5);
});

test("저장이 끝나기 전에 다음 학생을 눌러도 모두 저장 · 결석으로 바꾸면 과제가 D, 되돌리면 넣은 과제 그대로", async ({ page }) => {
  await wipe();
  await open(page, { w: 360, h: 740 });
  await page.route(API, async (r: Route) => { if (act(r.request()) === "recordSave") await new Promise((ok) => setTimeout(ok, 700)); await r.continue(); });
  await item(page, "hw").click();
  for (const n of N.slice(0, 6)) await btn(page, n, "A").click();
  await btn(page, N[0], "C").click(); // 앞 저장이 끝나기 전에 같은 칸을 다시
  await expect(count(page, "hw")).toHaveText("6/15");
  await expect.poll(field(N[0], "hw"), LOAD).toBe("C");
  for (const n of N.slice(1, 6)) await expect.poll(field(n, "hw"), LOAD).toBe("A");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await fits(page, "과제 360");
  await item(page, "att").click();
  await btn(page, N[1], "결석").click();
  await item(page, "hw").click();
  await expect(btn(page, N[1], "D")).toBeDisabled();
  await expect(btn(page, N[1], "D")).toHaveClass("abs");
  await expect(count(page, "hw")).toHaveText("5/14");
  await expect.poll(field(N[1], "att"), LOAD).toBe("결석");
  expect(await field(N[1], "hw")(), "넣은 과제는 남아 있음").toBe("A");
  await item(page, "att").click();
  await btn(page, N[1], "출석").click();
  await item(page, "hw").click();
  await expect(btn(page, N[1], "A")).toHaveAttribute("aria-pressed", "true");
});

test("PC 와 같은 칸을 동시에: 덮지 않고 고르는 창(390 · 360 에서 화면 안) · 모두 출석은 다른 분이 넣은 학생을 빼고 이름을 알림", async ({ page }) => {
  await wipe();
  await open(page);
  await put(N[0], "att", "지각"); // PC 에서 먼저 바꿈(이 화면은 아직 모름)
  await btn(page, N[0], "결석").click();
  const d = page.locator("dialog[open]");
  await expect(page.getByTestId("weekly-conflict")).toBeVisible(LOAD);
  await expect(d).toContainText("지각"); await expect(d).toContainText("결석");
  await inside(page, d, "고르는 창 390"); await shot(page, "06_겹쳤을때_창");
  await page.setViewportSize({ width: 360, height: 740 });
  await inside(page, d, "고르는 창 360");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "그대로 두기" }).click();
  await expect(btn(page, N[0], "지각")).toHaveAttribute("aria-pressed", "true", LOAD);
  expect(await field(N[0], "att")()).toBe("지각");
  await put(N[0], "att", "출석");
  await btn(page, N[0], "결석").click();
  await page.getByRole("button", { name: "내 값(결석)으로 바꾸기" }).click();
  await expect.poll(field(N[0], "att"), LOAD).toBe("결석");
  // 모두 출석: 그사이 둘이 바뀜
  await put(N[3], "att", "지각"); await put(N[4], "att", "결석");
  await page.getByRole("button", { name: "남은 학생 모두 출석 (14명)" }).click();
  await expect(page.locator("#toasts")).toContainText(`${N[3]}, ${N[4]}: 그사이 다른 분이 출결을 먼저 넣어 그대로 두었습니다.`, LOAD);
  await shot(page, "07_모두출석_뺀학생");
  await expect(count(page, "att")).toHaveText("15/15", LOAD);
  expect([await field(N[3], "att")(), await field(N[4], "att")(), await field(N[5], "att")(), await field(N[0], "att")()]).toEqual(["지각", "결석", "출석", "결석"]);
});

test("인터넷이 끊긴 채 셋을 넣음: 안 보낸 칸 수가 굴려도 보임 · 다시 이으면 저절로 보내고 사라짐 · 느린 연결도 2초 뒤 알림", async ({ page }) => {
  await wipe();
  await open(page);
  let cut = true, slow = 0;
  await page.route(API, async (r) => { if (cut) return r.abort("internetdisconnected"); if (slow && act(r.request()) === "recordSave") await new Promise((ok) => setTimeout(ok, slow)); return r.continue(); });
  await item(page, "hw").click();
  for (const n of N.slice(0, 3)) await btn(page, n, "A").click();
  await expect(bar(page)).toContainText("아직 안 보낸 칸 3개", LOAD);
  await fits(page, "안 보낸 칸 390");
  await page.locator("main").evaluate((m) => { m.scrollTop = m.scrollHeight; });
  await expect(bar(page)).toBeInViewport({ ratio: 1 });
  const top = await page.evaluate(() => [".wkp-unsent", ".wkp-items"].map((q) => { const b = document.querySelector(q)!.getBoundingClientRect(), x = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!x?.closest(q); }));
  expect(top, "굴려도 알림 · 항목 줄이 가려지지 않음").toEqual([true, true]);
  await page.locator("#toasts").getByRole("button", { name: "닫기" }).first().click().catch(() => {});
  await page.locator("main").evaluate((m) => { m.scrollTop = 0; });
  await shot(page, "05_안보낸칸");
  await item(page, "att").click();
  await page.getByRole("button", { name: /남은 학생 모두 출석/ }).click();
  await expect(page.locator("#toasts")).toContainText("모두 출석을 넣지 못했습니다", LOAD);
  await expect(count(page, "att")).toHaveText("0/15");
  cut = false;
  await expect(bar(page)).toHaveCount(0, LOAD);
  for (const n of N.slice(0, 3)) await expect.poll(field(n, "hw"), LOAD).toBe("A");
  slow = 4000;
  await item(page, "hw").click();
  await btn(page, N[5], "B").click();
  await expect(bar(page)).toHaveCount(0);
  await expect(bar(page)).toContainText("아직 안 보낸 칸 1개", { timeout: 3500 });
  await expect(bar(page)).toHaveCount(0, LOAD);
  await expect.poll(field(N[5], "hw"), LOAD).toBe("B");
});

test("담당이 아닌 반은 못 넣음(단추가 꺼짐 · 서버도 거절) · 제 반은 넣음", async ({ page, request }) => {
  await wipe();
  await open(page, { email: T1 });
  await expect(page.locator(".content")).toContainText("담당 선생님을 아직 정하지 않았습니다");
  await expect(btn(page, N[0], "출석")).toBeDisabled();
  await expect(page.getByRole("button", { name: /남은 학생 모두 출석/ })).toHaveCount(0);
  await item(page, "test").click();
  await expect(num(page, N[0], "테스트")).toBeDisabled();
  await item(page, "beh").click();
  await expect(page.getByRole("button", { name: `${N[0]} 태도 지적한 번수 한 번 늘리기` })).toBeDisabled();
  const tk = await token(request, T1);
  await expect(apiCall(request, "recordsPaste", { session_id: S.s1, class_id: S.A, field: "att", rows: [{ student_id: S.kid[N[0]], value: "출석", from: null }] }, tk, "weiz")).rejects.toThrow(/담당/);
  // 제 반은 넣을 수 있음
  await page.goto(`/#/weiz/class/${S.term}/week/now/${S.B}/${S.alg}/${S.w1}`);
  await item(page, "att").click(LOAD);
  await btn(page, "가상나반이", "지각").click();
  await expect(savest(page)).toHaveText("저장됨", LOAD);
  await expect.poll(async () => (await row("가상나반이", S.s1, S.B)).att, LOAD).toBe("지각");
});

test("한 명씩 넣기 · 주 · 과목 · 반 · 학기를 바꾼 뒤에도 고른 항목 그대로, 값은 섞이지 않음 · 뒤로 가기", async ({ page }) => {
  await wipe();
  await open(page);
  await item(page, "hw").click();
  await btn(page, N[0], "A").click();
  await expect(savest(page)).toHaveText("저장됨", LOAD);
  await page.getByRole("button", { name: "한 명씩 넣기" }).click();
  await expect(page.locator(".wkp-cards .card")).toHaveCount(15);
  await expect(page.getByLabel(`${N[0]} 과제`, { exact: true })).toHaveValue("A");
  await fits(page, "학생씩 390"); await shot(page, "08_학생씩_넣기");
  await page.getByRole("button", { name: "반 전체 넣기" }).click();
  await expect(item(page, "hw")).toHaveAttribute("aria-pressed", "true");
  const cond = async (l: string, v: string) => {
    const s = page.locator(".cond").getByLabel(l, { exact: true });
    if (!(await s.isVisible())) await page.locator(".cond-sum").click();
    await s.selectOption(v);
  };
  await cond("주", String(S.w2));
  await expect(page).toHaveURL(new RegExp(`/${S.w2}$`));
  await expect(count(page, "hw")).toHaveText("0/15", LOAD);
  await btn(page, N[0], "D").click();
  await expect(savest(page)).toHaveText("저장됨", LOAD);
  await cond("과목", String(S.phy));
  await expect(page).toHaveURL(new RegExp(`/${S.A}/${S.phy}/`));
  await expect(count(page, "hw")).toHaveText("0/15", LOAD);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/${S.A}/${S.alg}/${S.w2}$`));
  await expect(btn(page, N[0], "D")).toHaveAttribute("aria-pressed", "true", LOAD);
  await page.goBack();
  await expect(btn(page, N[0], "A")).toHaveAttribute("aria-pressed", "true", LOAD);
  expect(await field(N[0], "hw")()).toBe("A");
  await cond("반", String(S.B));
  await expect(page).toHaveURL(new RegExp(`/${S.B}/${S.alg}/`));
  await expect(count(page, "hw")).toHaveText("0/1", LOAD);
  await btn(page, "가상나반이", "C").click();
  await expect(savest(page)).toHaveText("저장됨", LOAD);
  await cond("반", String(S.A));
  await expect(count(page, "hw")).toHaveText("1/15", LOAD);
  await cond("학기", String(S.term2));
  await expect(page).toHaveURL(new RegExp(`/class/${S.term2}/week/now/`));
  await expect(count(page, "hw")).toHaveText("0/15", LOAD);
  await expect(btn(page, N[0], "A")).toHaveAttribute("aria-pressed", "false");
  await btn(page, N[0], "B").click();
  await expect(savest(page)).toHaveText("저장됨", LOAD);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/class/${S.term}/week/now/`));
  await expect(btn(page, N[0], "A")).toHaveAttribute("aria-pressed", "true", LOAD);
  expect(await field(N[0], "hw")(), "첫 학기 값은 그대로").toBe("A");
});

test("반을 옮긴 학생의 남은 기록: '반 옮김' 줄로 보이고 고쳐짐 · 넣은 수와 모두 출석에서는 뺌", async ({ page }) => {
  const n = N[14], phy = (await call("classTerm", { term_id: S.term })).sessions.find((x: J) => x.on_date === "2026-12-26" && x.start_t.startsWith("13")).id, c = (await call("classMeta")).courses[0].id;
  await call("recordSave", { session_id: phy, class_id: S.A, student_id: S.kid[n], field: "hw", value: "C" });
  const ver = (await call("rosterList", { course_id: c })).rows.find((x: J) => x.student_id === S.kid[n]).ver;
  const mv = await call("classMove", { course_id: c, student_id: S.kid[n], from_ver: ver, kind: "기타", to_class: S.B, on_date: "2026-12-26" });
  expect(mv.records.kept, "물리는 새 반에 수업이 없어 앞 반에 남음").toBe(1);
  await open(page, { path: `week/now/${S.A}/${S.phy}/${S.w1}` });
  await expect(line(page, n)).toContainText("반 옮김");
  await expect(count(page, "att")).toHaveText("0/14", LOAD);
  await page.getByRole("button", { name: "남은 학생 모두 출석" }).click();
  await expect(count(page, "att")).toHaveText("14/14", LOAD);
  expect((await row(n, phy)).att ?? null, "모두 출석이 앞 반에 남은 줄은 건드리지 않음").toBe(null);
  await item(page, "hw").click();
  await expect(count(page, "hw")).toHaveText("0/14", LOAD);
  await btn(page, n, "B").click();
  await expect.poll(async () => (await row(n, phy)).hw, LOAD).toBe("B");
  await expect(count(page, "hw")).toHaveText("0/14");
  await fits(page, "반 옮김 390"); await shot(page, "09_반옮김");
});
