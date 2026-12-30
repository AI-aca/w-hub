// 붙여넣기 자리: 가운데 · 맨 앞의 빈 줄은 그 자리 학생의 것(버리면 아래 점수가 한 칸씩 다른 학생에게 갔다) · 빈칸은 있던 값을 지우지 않음 · 값이 있는 칸을 바꾸면 먼저 묻기(총괄 12-27).
// 그리고 고친 화면(주간 기록 · 모의고사 · 내신 · 학생·반편성)의 원래 되던 길: 한 칸씩 · 고치기 · 비우기 · Enter/화살표 · 보통 붙여넣기 · 새로 고침 · 바뀐 내역 · 다른 화면. 자료는 모두 가상.
import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const N = ["가상학생11", "가상학생12", "가상학생13"];
test.beforeEach(({ page }) => { test.setTimeout(300_000); page.setDefaultTimeout(90_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  const m = await call(request, owner, "classMeta", {}, S.wsA);
  S.term = (m.terms as J[]).find((t) => t.name === "가상 학기")!.id;
  S.cls = (m.classes as J[])[0].id; S.sub = (m.subjects as J[]).find((x) => x.name === "대수")!.id;
  // 내신 시험에 셋째 학생도(붙여넣기 세 줄)
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, updated_by)
    select assessment_id, '${S.ids[2]}', center_id, school_id, grade_at, 72, '정상', '담당A', 'owner@test.kr' from assess.attempts where student_id = '${S.ids[1]}' and kind = 'naesin'`);
});
async function open(page: Page, path: string): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${path}`);
  await expect(page.locator(".main h1")).toBeVisible();
}
const sent = (page: Page, action: string, f: () => Promise<void>) =>
  Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && (r.request().postData() ?? "").includes(`"${action}"`)), f()]);
const paste = (el: Locator, text: string) => el.evaluate((x: HTMLElement, t) => {
  x.focus();
  const d = new DataTransfer(); d.setData("text/plain", t);
  x.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
}, text);
const put = async (page: Page, action: string, el: Locator, v: string) => { await el.fill(v); await sent(page, action, () => el.press("Tab")); };
const values = (els: Locator[], v: string[]) => Promise.all(els.map((el, i) => expect(el).toHaveValue(v[i])));
const dlg = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const over = (page: Page) => dlg(page, "이미 값이 있는 칸을 바꿉니다");
const toasts = (page: Page) => page.locator("#toasts");
/** 바뀐 내역 옆 창에 이 글이 있음 */
async function logged(page: Page, ...texts: string[]): Promise<void> {
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click();
  const d = dlg(page, "바뀐 내역");
  for (const t of texts) await expect(d).toContainText(t);
  await d.getByRole("button", { name: "닫기", exact: true }).first().click();
  await expect(d).toHaveCount(0);
}
/** 그 화면의 글(불러오기가 끝난 뒤) */
async function textOf(page: Page, hash: string, sel = ".main"): Promise<string> {
  await page.goto(`/#/${hash}`);
  await expect(page.locator(".main h1")).toBeVisible();
  await expect(page.locator(".main .loading, .main[aria-busy]")).toHaveCount(0);
  await page.waitForTimeout(800);
  return (await page.locator(sel).first().innerText()).replace(/\s+/g, " ");
}
const shot = async (page: Page, n: string) => {
  for (const w of [1707, 1280]) {
    await page.setViewportSize({ width: w, height: 897 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `test-results/shots/paste_place/${n}_${w}.png` });
  }
  await page.setViewportSize({ width: 1707, height: 897 });
};
const focusIs = (page: Page, el: Locator) => expect(el).toBeFocused();

const week = () => `${S.wsA}/class/${S.term}/week/now/${S.cls}/${S.sub}`;
const test3 = (page: Page) => N.map((n) => page.getByLabel(`${n} 테스트`, { exact: true }));

test("주간 기록 원래 되던 길: 한 칸씩 · Enter/화살표 · 고치기 · 비우기 · 보통 붙여넣기 · 새로 고침 · 바뀐 내역 · 다른 화면", async ({ page }) => {
  await open(page, `${S.wsA}/home`);
  const prog = '.hm-prog [data-key="weekly"]', stu = `${S.wsA}/class/${S.ids[1]}`;
  expect(await textOf(page, `${S.wsA}/home`, prog)).toContain("0 / 4칸");
  const before = await textOf(page, stu);
  await page.goto(`/#/${week()}`);
  const t = test3(page);
  await t[0].fill("90"); await sent(page, "recordSave", () => t[0].press("Enter")); await focusIs(page, t[1]);
  await t[1].fill("80"); await sent(page, "recordSave", () => t[1].press("ArrowDown")); await focusIs(page, t[2]);
  await put(page, "recordSave", t[2], "70");
  await t[2].focus(); await t[2].press("ArrowUp"); await focusIs(page, t[1]);
  await put(page, "recordSave", t[1], "81"); // 고치기
  await put(page, "recordSave", t[2], ""); // 비우기
  await page.reload(); await values(t, ["90", "81", ""]);
  // 빈칸 없는 보통 붙여넣기(빈 항목이라 묻지 않음)
  await page.getByRole("button", { name: "엑셀에서 붙여넣기" }).click();
  const d = dlg(page, "엑셀에서 붙여넣기");
  await d.getByLabel("붙여넣을 항목").selectOption("hw");
  await d.getByLabel("붙여넣을 내용").fill("A\nB\nC\n");
  await sent(page, "recordsPaste", () => d.getByRole("button", { name: "넣기", exact: true }).click());
  await expect(d).toContainText("3명에게 넣었습니다(표 순서대로).");
  await d.getByRole("button", { name: "닫기" }).last().click();
  await page.reload();
  await values(N.map((n) => page.getByLabel(`${n} 과제`, { exact: true })), ["A", "B", "C"]);
  await logged(page, "81", N[1]);
  await page.goto(`/#/${S.wsA}/class/${S.term}/week/item/${S.cls}/${S.sub}/test`);
  await expect.poll(() => page.locator('.main input[type="number"]').evaluateAll((a) => a.map((x) => (x as HTMLInputElement).value))).toEqual(expect.arrayContaining(["90", "81"]));
  expect(await textOf(page, `${S.wsA}/home`, prog)).toContain("1 / 4칸"); // 홈
  // 학생 화면: 그 점수가 든 최종 점수가 다시 계산됨
  const fin = (x: string) => /최종 점수 ([\d.]+)/.exec(x)?.[1];
  expect(fin(before)).toBeTruthy(); const after = fin(await textOf(page, stu)); expect(after).toBeTruthy(); expect(after).not.toBe(fin(before));
});

test("주간 기록 붙여넣기: 가운데 빈 줄은 그 학생 것 · 미리 보기 · 묻기 · 줄 수 다름 · 틀린 줄 · 맨 앞 빈 줄 · 이름으로", async ({ page }) => {
  await open(page, week());
  const t = test3(page);
  for (const [i, v] of ["90", "80", "70"].entries()) if (await t[i].inputValue() !== v) await put(page, "recordSave", t[i], v);
  await page.getByRole("button", { name: "엑셀에서 붙여넣기" }).click();
  const d = dlg(page, "엑셀에서 붙여넣기"), box = d.getByLabel("붙여넣을 내용"), go = d.getByRole("button", { name: "넣기", exact: true });
  const pv = d.getByRole("table", { name: "넣기 전 미리 보기" }).locator("tbody tr");
  let n = 0;
  page.on("request", (r) => { if ((r.postData() ?? "").includes('"recordsPaste"')) n++; });
  await d.getByLabel("붙여넣을 항목").selectOption("test");
  // 넣지 않는 것: 줄이 더 많음 · 읽히지 않는 줄 · 범위 밖 · 한 줄에 두 수
  await box.fill("1\n2\n3\n4"); await expect(d.getByRole("alert")).toContainText("붙여넣은 줄(4)이 학생(3명)보다 많습니다");
  await go.click(); await expect(d).toContainText("아무것도 넣지 않았습니다");
  for (const bad of ["91\n결시\n73", "91\n101\n73", "91\n8 0\n73"]) { await box.fill(bad); await go.click(); await expect(d).toContainText(`2번째 줄 ${N[1]}`); await expect(d).toContainText("아무것도 넣지 않았습니다"); }
  await box.fill("91\n82"); await expect(d.getByRole("alert")).toContainText("적습니다. 아래쪽 학생 1명은 그대로");
  expect(n).toBe(0);
  // 가운데 빈 줄
  await box.fill("91\n\n７３점\n");
  await expect(pv).toHaveCount(3);
  await expect(pv.nth(0)).toContainText(`${N[0]}`); await expect(pv.nth(0)).toContainText("91");
  await expect(pv.nth(1)).toContainText(`${N[1]}`); await expect(pv.nth(1)).toContainText("그대로 둠");
  await expect(pv.nth(2)).toContainText(`${N[2]}`); await expect(pv.nth(2)).toContainText("73");
  await shot(page, "1_주간기록_미리보기");
  await go.click();
  await expect(over(page)).toContainText("2칸이 바뀝니다");
  await over(page).getByRole("button", { name: "취소" }).click();
  expect(n).toBe(0);
  await go.click();
  await sent(page, "recordsPaste", () => over(page).getByRole("button", { name: "계속" }).click());
  await expect(d).toContainText("2명에게 넣었습니다(표 순서대로). 빈 줄 1명은 있던 값을 그대로 두었습니다.");
  // 맨 앞 빈 줄 · 이름으로(값 없는 이름은 그대로)
  await box.fill("\n82"); await go.click();
  await sent(page, "recordsPaste", () => over(page).getByRole("button", { name: "계속" }).click());
  await expect(d).toContainText("1명에게 넣었습니다");
  await box.fill(`${N[2]}\t74\n${N[0]}\t\n${N[1]}\t83`); await go.click();
  await sent(page, "recordsPaste", () => over(page).getByRole("button", { name: "계속" }).click());
  await expect(d).toContainText("2명에게 넣었습니다(이름으로 맞춤)");
  await page.reload();
  await values(test3(page), ["91", "83", "74"]);
});

test("모의고사 성적 입력: 원래 되던 길 · 가운데/맨 앞 빈칸은 자리를 지키고 있던 점수 그대로 · 설정 커트라인 빈칸", async ({ page }) => {
  await open(page, `${S.wsA}/mock/${S.mock}/input`);
  const c = (r: number, k: number) => page.locator(`.main input[data-gr="${r}"][data-gc="${k}"]`);
  const col = [c(0, 0), c(1, 0), c(2, 0)];
  await expect(col[0]).toBeVisible();
  for (const [i, v] of ["9", "8", "7"].entries()) if (await col[i].inputValue() !== v) { await col[i].fill(v); await sent(page, "mockCell", () => col[i].press("Enter")); await focusIs(page, c(i + 1, 0)); }
  await c(0, 0).focus(); await c(0, 0).press("End"); await c(0, 0).press("ArrowRight"); await focusIs(page, c(0, 1));
  if (await c(3, 0).inputValue() !== "") await put(page, "mockCell", c(3, 0), ""); // 비우기
  await page.reload(); await values([...col, c(3, 0)], ["9", "8", "7", ""]);
  // 가운데 빈칸
  await paste(col[0], "6\n\n5\n");
  await expect(over(page)).toContainText("2칸이 바뀝니다");
  await sent(page, "mockPaste", () => over(page).getByRole("button", { name: "계속" }).click());
  await expect(toasts(page)).toContainText("빈칸 1개는 있던 값을 그대로");
  await page.reload(); await values(col, ["6", "8", "5"]);
  // 맨 앞 빈칸(앞을 떼면 첫 학생에게 들어갔다) · 넷째 학생은 빈칸이었으니 채우기만
  await paste(c(2, 0), "\n4\n");
  await sent(page, "mockPaste", async () => {}).catch(() => undefined);
  await expect(c(3, 0)).toHaveValue("4");
  await page.reload(); await values([...col, c(3, 0)], ["6", "8", "5", "4"]);
  await logged(page, "8", "6");
  await page.goto(`/#/${S.wsA}/mock/${S.mock}/total`);
  await expect(page.locator(".main table").first()).toContainText(N[0]);
  // 종합성적 · 학생 화면: 넣은 칸(첫 학생 수학 네 칸)의 합과 같음 · 홈: 응시 인원 그대로
  await page.goto(`/#/${S.wsA}/mock/${S.mock}/input`); await expect(c(0, 0)).toBeVisible();
  const sum = (await page.locator('.main input[data-gr="0"]').evaluateAll((a) => a.map((x) => Number((x as HTMLInputElement).value)))).reduce((a, b) => a + b, 0).toFixed(1);
  expect(sum).toBe("13.5");
  await textOf(page, `${S.wsA}/mock/${S.mock}/total`);
  await expect(page.locator(".main table tr", { hasText: N[0] }).first()).toContainText(sum);
  await textOf(page, `${S.wsA}/mock/${S.ids[0]}`);
  await expect(page.locator(".main table tr", { hasText: "2026학년도 1차".replace("2026", String(year)) }).first()).toContainText(sum);
  expect(await textOf(page, `${S.wsA}/home`)).toContain("최근 모의고사에 넣은 학생 6 명");
  // 설정: 커트라인 수학만 비운 두 칸
  await page.goto(`/#/${S.wsA}/mock/${S.mock}/settings`);
  const m = page.locator('.main input[data-gc="41"]').first(), s = page.locator('.main input[data-gc="42"]').first();
  await expect(m).toHaveValue("20");
  await paste(m, "\t17");
  await sent(page, "mockSetupPaste", () => dlg(page, "붙여넣기로 계산 값 바꾸기").getByRole("button", { name: "붙여넣기", exact: true }).click());
  await page.reload(); await expect(m).toHaveValue("20"); await expect(s).toHaveValue("17");
});

test("내신 성적 입력: 점수 먼저 치고 이름 고르기 · 고치기 · 비우기 · 줄 삭제 · Enter · 붙여넣기 자리 · 묻기 · 바뀐 내역 · 학생 화면", async ({ page }) => {
  await open(page, `${S.wsA}/naesin?c=${S.cA}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`);
  const sc = N.map((n) => page.getByLabel(`가상중 중2 ${n} 점수`, { exact: true }));
  await values(sc, ["100", "85", "72"]);
  // 줄 삭제 → 새 줄(점수를 먼저, 이름을 나중에)
  await page.getByRole("button", { name: `가상중 중2 ${N[2]} 줄 삭제` }).click();
  await sent(page, "naesinRowDelete", () => dlg(page, "줄 삭제").getByRole("button", { name: "삭제", exact: true }).click());
  await expect(sc[2]).toHaveCount(0);
  await page.getByRole("button", { name: "+ 줄 추가" }).click();
  await page.getByRole("menuitem", { name: "1줄", exact: true }).click();
  await page.getByLabel("새 줄 학교").first().selectOption({ label: "가상중" });
  await page.getByLabel("새 줄 학년").first().selectOption("2");
  await page.getByLabel("새 줄 점수").first().fill("70");
  await page.getByLabel("새 줄 이름").first().fill(N[2]);
  await sent(page, "naesinRowAdd", () => page.getByRole("option", { name: new RegExp(`^${N[2]}`) }).first().click());
  await expect(sc[2]).toHaveValue("70");
  await page.reload(); await values(sc, ["100", "85", "70"]);
  // 고치기 · Enter · 비우기
  await sc[0].fill("90"); await sent(page, "naesinCell", () => sc[0].press("Enter")); await focusIs(page, sc[1]);
  await put(page, "naesinCell", sc[1], "");
  await page.reload(); await values(sc, ["90", "", "70"]);
  // 보통 붙여넣기: 빈칸만 채우면 묻지 않음
  await paste(sc[1], "80\n70\n"); await expect(toasts(page)).toContainText("2칸을 붙여넣어"); await expect(over(page)).toHaveCount(0);
  // 값이 있는 칸은 묻기 · 가운데 빈 줄은 그대로
  await paste(sc[0], "91\n\n73\n");
  await expect(over(page)).toContainText("2칸이 바뀝니다");
  await shot(page, "2_내신_묻기");
  await over(page).getByRole("button", { name: "취소" }).click();
  await values(sc, ["90", "80", "70"]);
  await paste(sc[0], "91\n\n73\n");
  await sent(page, "naesinPaste", () => over(page).getByRole("button", { name: "계속" }).click());
  await expect(toasts(page)).toContainText("빈칸 1개는 있던 값을 그대로");
  await page.reload(); await values(sc, ["91", "80", "73"]);
  // 맨 앞 빈 줄
  await paste(sc[1], "\n74\n");
  await sent(page, "naesinPaste", () => over(page).getByRole("button", { name: "계속" }).click());
  await page.reload(); await values(sc, ["91", "80", "74"]);
  await logged(page, "74", N[2]);
  await page.goto(`/#/${S.wsA}/naesin/${S.ids[2]}`); // 학생 화면 내신 탭
  await expect(page.locator(".main")).toContainText("74");
  // 통계: (91 + 80 + 74) / 3 = 81.7 · 홈: 점수 넣은 줄
  expect(await textOf(page, `${S.wsA}/naesin/stats?c=${S.cA}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`)).toContain("가상중 2 3 81.7");
  expect(await textOf(page, `${S.wsA}/home`)).toContain("내신 점수 입력 4 / 4과목");
});

test("기출 문항 입력표: 가운데 빈칸은 있던 글 그대로 · 칸 안 줄바꿈이 있어도 아래로 밀리지 않음", async ({ page }) => {
  await open(page, `${S.wsA}/analysis/input`);
  await page.getByRole("link", { name: /^가상중 2학년 1학기 중간/ }).click();
  const q = [1, 2].map((i) => page.getByLabel(`${i}번째 줄 문항 내용`));
  await values(q, ["가상 문항 1", "가상 문항 2"]);
  await paste(q[0], "\n가상 고친 문항 2\n");
  await expect(toasts(page)).toContainText("빈칸 1개는 있던 값을 그대로");
  await page.reload(); await values(q, ["가상 문항 1", "가상 고친 문항 2"]);
  await paste(q[0], '"가상 첫\n줄바꿈"\n가상 둘째\n');
  await expect(toasts(page)).toContainText("2칸을 붙여넣어");
  await page.reload(); await values(q, ["가상 첫 줄바꿈", "가상 둘째"]);
});

test("학생·반편성 점수 칸 원래 되던 길: 넣기 · Enter/화살표 · 고치기 · 비우기 · 새로 고침 · 바뀐 내역", async ({ page }) => {
  await open(page, `${S.wsA}/class/${S.term}/roster`);
  const a = N.map((n) => page.getByLabel(`${n} 대수`, { exact: true }));
  await a[0].fill("30"); await sent(page, "rosterSave", () => a[0].press("Enter")); await focusIs(page, a[1]);
  await put(page, "rosterSave", a[1], "20.5"); await put(page, "rosterSave", a[0], "31"); await put(page, "rosterSave", a[1], "");
  await a[1].press("ArrowDown"); await focusIs(page, a[2]); await a[2].press("ArrowUp"); await focusIs(page, a[1]);
  await page.reload(); await values(a.slice(0, 2), ["31", ""]);
  await expect(page.locator(".main table tr", { hasText: N[0] }).first().locator("td.tot")).toHaveText(/^\d/);
  await logged(page, N[0], "31");
});
