// 실전특강 › 학생 리포트 › 발송 기록: '수업' 권한이 없거나 그 영역이 닫혀 있어도 '불러오는 중…'에 멈추지 않고 이 반 학생이 보인다(틀25). 자료는 모두 가상.
//   사진은 확인 앞에서 찍는다 — 같은 시험을 고치기 전 코드로 돌리면 고치기 전 모습이 남는다.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, ROLES, seedBase, seedNormal, sql, token } from "./click_audit_seed";
import { API, WEB } from "./urls";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
const TEACH = "snc-score@test.kr";

test.beforeEach(({ page }) => { test.setTimeout(300_000); page.setDefaultTimeout(45_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  const q = (action: string, body: J = {}) => call(request, owner, action, body, S.wsA);
  const m = await q("classMeta");
  S.course = m.courses[0].id;
  S.term = m.terms.find((t: J) => t.name === "가상 학기").id; S.past = m.terms.find((t: J) => t.name === "가상 지난 학기2");
  S.c1 = m.classes[0].id;
  // '성적·실전특강' 보기 권한만 있는 선생님
  await token(request, TEACH);
  await call(request, owner, "userSave", { email: TEACH, status: "approved", memberships: [{ workspace_id: S.wsA, area: "scores_weekly", role: "viewer", center_ids: null }] });
});

async function open(page: Page, path: string, email = OWNER.email): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(`/#/${S.wsA}/${path}`);
  await expect(page.locator(".main h1, .main h2").first()).toBeVisible();
}
const shot = async (page: Page, n: string) => {
  for (const w of [1280, 1707]) {
    await page.setViewportSize({ width: w, height: 897 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/shots/sends_no_class/${n}_${w}.png` });
  }
};
const flip = (on: boolean) => sql(`update core.workspace_areas set ready = ${on} where workspace_id = '${S.wsA}' and area = 'class'`);
const sentOn = (page: Page) => page.getByLabel("가상학생11 보낸 날", { exact: true });
const row = (page: Page) => page.locator("main table.t.wide tbody tr", { hasText: "가상학생11" });
/** 못 고치는 분: 칸이 하나도 없이 글만 · 표 위에 보기 전용 한 줄 */
const textOnly = async (page: Page, why: string) => {
  await expect(page.getByTestId("view-only")).toContainText(why);
  await expect(page.locator("main table.t.wide").locator("input, textarea")).toHaveCount(0);
};
const sends = () => `class/${S.term}/reportsend/${S.c1}`;
test.afterEach(() => flip(true));

test("25 '성적·실전특강' 보기만 있는 선생님: 학생 · 안내 문구가 보이고 칸은 잠김, 서버는 저장을 막음", async ({ page }) => {
  await open(page, sends(), TEACH);
  await row(page).waitFor({ timeout: 20_000 }).catch(() => {}); // 고치기 전에는 끝까지 안 보임 — 사진은 그때 모습
  await shot(page, "1_성적권한만");
  await expect(row(page)).toBeVisible();
  await textOnly(page, "'수업' 입력 권한이 있는 분");
  await expect(page.locator("main").getByText("불러오는 중…")).toHaveCount(0);
  await expect(row(page).locator(".snd-text")).toContainText("가상학생11");
  await expect(page.locator("main").getByRole("columnheader", { name: "학부모 연락처" }), "학생 권한이 없으면 연락처 칸도 없음").toHaveCount(0);
  const sid = (await call(page.request, S.owner, "rosterList", { course_id: S.course }, S.wsA)).rows.find((x: J) => x.name === "가상학생11").student_id;
  const r = await page.request.post(API, { headers: { origin: WEB }, data: { action: "sendSave", token: await token(page.request, TEACH), ws: S.wsA, term_id: S.term, student_id: sid, kind: "report", k: 1, field: "note", value: "가상", from: "" } });
  expect(r.status()).toBe(403);
});

for (const [who, email] of [["보기", ROLES[2].email], ["관리", ROLES[0].email], ["원장", OWNER.email]] as const) {
  test(`25 '수업' 영역이 닫혀 있을 때 — ${who} 계정: 발송 기록에 학생이 보임, 다시 열면 전과 같음`, async ({ page }) => {
    await open(page, sends(), email);
    await expect(row(page)).toBeVisible();
    const names = () => page.locator("main table.t.wide tbody tr td:first-child").allInnerTexts();
    const all = await names();
    flip(false);
    await page.reload();
    await row(page).waitFor({ timeout: 20_000 }).catch(() => {}); // 고치기 전에는 끝까지 안 보임 — 사진은 그때 모습
    await shot(page, `2_수업닫힘_${who}`);
    await expect(row(page)).toBeVisible();
    expect(await names()).toEqual(all);
    if (who === "원장") await expect(sentOn(page)).toBeEnabled(); else await textOnly(page, who === "관리" ? "영역이 닫혀 있어" : "입력 권한이 있는 분");
    flip(true);
    await page.reload();
    await expect(row(page)).toBeVisible();
    expect(await names()).toEqual(all);
    if (who === "보기") await textOnly(page, "입력 권한이 있는 분"); else await expect(sentOn(page)).toBeEnabled();
  });
}

test("25 원래 되던 길: 원장이 보낸 날 · 메모를 넣으면 새로 고침 뒤에도 그대로", async ({ page }) => {
  await open(page, sends());
  await sentOn(page).fill("2026-12-20");
  await page.getByLabel("가상학생11 메모", { exact: true }).fill("가상 메모");
  await page.getByLabel("가상학생11 메모", { exact: true }).press("Tab");
  await page.waitForTimeout(1500);
  await page.reload();
  await sentOn(page).waitFor();
  await shot(page, "3_원장");
  await expect(sentOn(page)).toHaveValue("2026-12-20");
  await expect(page.getByLabel("가상학생11 메모", { exact: true })).toHaveValue("가상 메모");
});

test("133 리포트 뒤 반을 옮긴 학생도 그 리포트의 발송 기록에 남음: 조건 줄의 수 = 표의 줄 수", async ({ page }) => {
  const q = (action: string, body: J = {}) => call(page.request, S.owner, action, body, S.wsA);
  const main = page.locator("main"), rows = main.locator("table.t.wide tbody tr"), note = page.locator(".head .cond").getByText(/^보낸 학생 \d+ \/ \d+명$/);
  const one = async (name: string) => (await q("rosterList", { course_id: S.course })).rows.find((x: J) => x.name === name);
  const move = async (name: string, to: number, kind: string) => { const r = await one(name); await q("classMove", { course_id: S.course, student_id: r.student_id, to_class: to, kind, note: "", from_ver: r.ver }); };
  const c2 = (await q("classMeta")).classes[1].id;
  const same = async (what: string) => {
    await expect(note).toBeVisible();
    const m = (await note.innerText()).match(/(\d+) \/ (\d+)명/)!, n = await rows.count();
    const sent = await rows.locator("input[type=date]").evaluateAll((l) => l.filter((x) => (x as HTMLInputElement).value).length);
    expect.soft([Number(m[1]), Number(m[2])], `${what}: 조건 줄의 수 = 표의 [보낸 줄, 줄]`).toEqual([sent, n]);
  };
  await open(page, sends());
  await expect(row(page)).toBeVisible();
  const before = await rows.locator("td:first-child").allInnerTexts();
  const heads = async () => (await main.locator("table.t.wide thead th").allInnerTexts()).map((x) => x.replace(/[▲▼]/g, "").trim());
  expect(await heads(), "옮긴 학생이 없으면 칸도 없음").not.toContain("지금 반");
  await same("옮기기 전");
  await q("sendSave", { term_id: S.term, student_id: (await one("가상학생12")).student_id, kind: "report", k: 1, field: "sent_on", value: "2026-12-21", from: "" });
  // 가1반 학생 하나는 가2반으로, 가2반 학생 하나는 가1반으로(오늘 — 리포트 기간이 끝난 뒤)
  await move("가상학생12", c2, "하락");
  await move("가상학생21", S.c1, "승급");
  try {
    await page.reload();
    await expect(row(page)).toBeVisible();
    await shot(page, "4_반옮긴뒤_가1반");
    await same("가1반");
    const got = rows.filter({ hasText: "가상학생12" });
    await expect.soft(got, "옮긴 학생이 줄에 남음").toHaveCount(1, { timeout: 3_000 });
    await expect.soft(rows.filter({ hasText: "가상학생21" }), "뒤에 온 학생은 넣지 않음").toHaveCount(0, { timeout: 3_000 });
    if (process.env.BEFORE) return;
    expect(await rows.locator("td:first-child").allInnerTexts(), "옮기기 전과 같은 학생").toEqual(before);
    // 그때 반과 지금 반은 칸이 따로(한 칸에 두 가지를 넣지 않음)
    const at = (await heads()).indexOf("반");
    expect((await heads())[at + 1]).toBe("지금 반");
    await expect(got.locator("td").nth(at)).toHaveText("가1반"); await expect(got.locator("td").nth(at + 1)).toHaveText("가2반");
    await expect(row(page).locator("td").nth(at + 1), "옮기지 않은 학생은 같은 반").toHaveText("가1반");
    await expect(main.locator("[data-now-class]"), "옮긴 학생 한 명").toHaveCount(1);
    await expect(page.getByLabel("가상학생12 보낸 날", { exact: true })).toHaveValue("2026-12-21");
    await expect(got.locator("textarea"), "안내 문구는 리포트를 낸 반").toHaveValue(/가1반/);
    // 옮긴 학생 줄에서도 저장됨 · 새로 고쳐도 그대로
    await page.getByLabel("가상학생12 메모", { exact: true }).fill("가상 옮긴 뒤 메모");
    await page.getByLabel("가상학생12 메모", { exact: true }).press("Tab");
    await expect.poll(async () => (await q("reportExtra", { term_id: S.term, k: 1 })).sends.map((x: J) => x.note)).toContain("가상 옮긴 뒤 메모");
    await page.reload();
    await expect(page.getByLabel("가상학생12 메모", { exact: true })).toHaveValue("가상 옮긴 뒤 메모");
    // 새 반의 이 리포트에는 나오지 않고, 그 반도 수와 줄이 같음
    await page.goto(`/#/${S.wsA}/class/${S.term}/reportsend/${c2}`);
    await expect(rows.filter({ hasText: "가상학생21" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "가상학생12" })).toHaveCount(0);
    await same("가2반");
    // 안내장 발송 기록은 지금 반 학생(수도 같은 학생으로 셈)
    await page.goto(`/#/${S.wsA}/class/${S.term}/letter/sends/${S.c1}`);
    await expect(rows.filter({ hasText: "가상학생21" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "가상학생12" })).toHaveCount(0);
    await same("안내장 가1반");
  } finally {
    for (const [n, to] of [["가상학생12", S.c1], ["가상학생21", c2]] as const) await move(n, to, "바로잡음");
  }
});

test("두 반을 따로 둔 과정의 발송 기록: [수학 반] · [과학 반] 두 칸, 그 뒤 과학 반만 옮기면 [지금 과학 반] 칸만 더함", async ({ page }) => {
  const q = (action: string, body: J = {}) => call(page.request, S.owner, action, body, S.wsA), tb = page.locator("main table.t.wide");
  const split = (value: boolean) => q("setupCell", { kind: "course", id: S.course, field: "split_sci", value, from: !value });
  const move = async (what: string, to: number | null) => { const r = (await q("rosterList", { course_id: S.course })).rows.find((x: J) => x.name === "가상학생12"); await q("classMove", { course_id: S.course, student_id: r.student_id, what, to_class: to, kind: "기타", note: "", from_ver: r.ver }); };
  const over = () => tb.evaluate((t) => { const b = t.closest<HTMLElement>(".tbox")!; return Math.max(0, b.scrollWidth - b.clientWidth - 1); });
  const heads = async () => (await tb.locator("thead th").allInnerTexts()).map((x) => x.replace(/[▲▼]/g, "").trim()).filter((x) => x.endsWith("반"));
  const c2 = (await q("classMeta")).classes[1].id;
  await split(true);
  try {
    await open(page, sends());
    await expect(row(page)).toBeVisible();
    expect(await heads()).toEqual(["수학 반", "과학 반"]);
    await move("sci", c2);
    await page.reload();
    await expect(row(page)).toBeVisible();
    expect(await heads(), "옮긴 쪽만").toEqual(["수학 반", "과학 반", "지금 과학 반"]);
    const at = (await tb.locator("thead th").allInnerTexts()).findIndex((x) => x.includes("수학 반")), got = tb.locator("tbody tr", { hasText: "가상학생12" });
    for (const [j, x] of ["가1반", "가1반", "가2반"].entries()) await expect(got.locator("td").nth(at + j)).toHaveText(x);
    await expect(tb.locator("[data-now-class]")).toHaveCount(1);
    await shot(page, "5_두반_과학만옮긴뒤");
    // 수학 반도 옮기면 [지금 수학 반]도. 1280 에서도 [글 복사]까지 밀지 않고 보임
    await move("math", c2);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.reload();
    await expect(row(page)).toBeVisible();
    expect(await heads()).toEqual(["수학 반", "과학 반", "지금 수학 반", "지금 과학 반"]);
    await shot(page, "6_두반_둘다옮긴뒤");
    for (const width of [1280, 1707]) { await page.setViewportSize({ width, height: 897 }); await expect.poll(over, { message: `${width} 에서 표가 옆으로 넘친 px` }).toBe(0); }
  } finally { await move("math", S.c1).catch(() => {}); await move("sci", null).catch(() => {}); await split(false); }
});
