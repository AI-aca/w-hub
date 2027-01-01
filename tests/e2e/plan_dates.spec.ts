// 진도 표의 수업 날짜 · 주 종류 · 담당 선생님(옛 사이트에 있던 것을 되살림 — 총괄 결정 2027-01-01) + 실전특강 설정 선생님 카드의 안내 글.
//   바라는 날짜는 화면 셈을 쓰지 않고 시간표 자료(classTerm)에서 따로 센다. 자료는 모두 가상. 사진은 확인 앞에서 찍는다.
import { expect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const S: J = {}, ADMIN = "pd_admin@test.kr", VIEWER = "pd_viewer@test.kr", LOAD = { timeout: 30_000 };
let c: (action: string, body?: J) => Promise<J>;
test.describe.configure({ mode: "serial" });
test.beforeEach(({ request, page }) => { test.setTimeout(240_000); page.setDefaultTimeout(30_000); c = (a, b = {}) => call(request, S.owner, a, b, S.wsA); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  const q = (a: string, b: J = {}) => call(request, owner, a, b, S.wsA), m = await q("classMeta");
  S.term = m.terms.find((t: J) => t.name === "가상 학기").id; S.meta = m;
  await q("userSave", { email: ADMIN, name: "가상관리샘", status: "approved", memberships: [{ workspace_id: S.wsA, area: "class", role: "admin" }] });
  await q("userSave", { email: VIEWER, name: "가상보기샘", status: "approved", memberships: [{ workspace_id: S.wsA, area: "class", role: "viewer" }] });
});

async function open(page: Page, path: string, email: string = OWNER.email): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(`/#/${S.wsA}/class/${S.term}/${path}`);
  await expect(page.locator(".main h1, .main h2").first()).toBeVisible(LOAD);
  await expect(page.locator(".main .loading")).toHaveCount(0, LOAD);
}
async function shot(page: Page, n: string): Promise<void> {
  for (const w of [1280, 1707]) {
    await page.setViewportSize({ width: w, height: w === 1707 ? 897 : 800 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/shots/plan_dates/${n}_${w}.png` });
  }
}
const grid = (page: Page, cat = "수학") => page.getByRole("table", { name: `${cat} 진도 표` });
const heads = (page: Page, cat?: string) => grid(page, cat).locator("thead th").evaluateAll((L) => L.map((x) => (x as HTMLElement).innerText.replace(/\s+/g, " ").trim()));
/** 줄마다 [주차 이름, 수업 날짜 칸, 주 종류 칸] */
const rows = (page: Page, cat?: string) => grid(page, cat).locator("tbody tr").evaluateAll((L) => L.map((tr) => { const td = [...tr.children] as HTMLElement[]; return [(td[0].querySelector("button, b") as HTMLElement).innerText.trim(), td[1].innerText.replace(/\s*\n\s*/g, " / ").trim(), td[2].innerText.trim()]; }));
const md = (d: string) => `${d.slice(5)} (${"일월화수목금토"[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;
/** 시간표 자료에서 그 과목(반)의 수업 날 — 주차 이름마다 */
async function want(pick: (x: J) => boolean): Promise<Map<string, string[]>> {
  const m = new Map<string, string[]>();
  for (const s of (await c("classTerm", { term_id: S.term })).sessions as J[]) if (s.kind === "class" && s.cells.some(pick)) m.set(s.week_label, [...new Set([...(m.get(s.week_label) ?? []), s.on_date])].sort());
  return m;
}
const sub = (n: string): number => S.meta.subjects.find((x: J) => x.name === n).id;

test("과목별 보기(원장): 주차마다 수업 날짜 · 모의고사 보는 주 · 반 이름 아래 담당 선생님 · 새로 고쳐도 그대로", async ({ page }) => {
  await open(page, "math");
  await expect(grid(page)).toBeVisible(LOAD);
  await page.getByLabel("보기 과목", { exact: true }).selectOption({ label: "대수" });
  await expect.poll(() => heads(page), LOAD).toEqual(["주차", "수업 날짜", "주 종류", "가1반 담당 가상수학", "가2반 담당 정하지 않음"]);
  await shot(page, "1_과목별_대수");
  const w = await want((x) => x.subject_id === sub("대수")), mocks = ((await c("termMockDays", { term_id: S.term })).days as J[]).map((x) => x.date);
  expect([w.size, mocks.length]).toEqual([5, 3]);
  const both = await want(() => true), L = await rows(page);
  const exp = [...w].map(([k, d]) => { const all = both.get(k)!; return [k, d.map(md).join(" / "), mocks.some((x) => x >= all[0] && x <= all.at(-1)!) ? "모의고사 보는 주" : "보통 주"]; });
  expect(L.filter(([k]) => k !== "가상 1주차")).toEqual(exp);
  expect(exp.filter((x) => x[2] === "모의고사 보는 주")).toHaveLength(3);
  expect(L.find(([k]) => k === "가상 1주차"), "시간표에 없는 이름은 빈칸이 아니라 글로").toEqual(["가상 1주차", "시간표에 없음", "-"]);
  await expect(page.getByTestId("plan-lost"), "시간표의 이름은 모두 이 표에 있음").toHaveCount(0);
  // 진도 글을 적어도 날짜는 그대로, 새로 고쳐도 같음
  const box = page.getByLabel("1주 가1반", { exact: true });
  await box.fill("가상 진도 글"); await box.blur();
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await page.reload();
  await expect(box).toHaveValue("가상 진도 글", LOAD);
  await expect.poll(() => rows(page), LOAD).toEqual(L);
});

test("한 주에 수업이 두 번이면 날짜도 둘 · 시간표에서 날을 옮기면 진도 표도 따라 바뀜 · 휴강은 세지 않음", async ({ page }) => {
  const w = await want((x) => x.subject_id === sub("대수")), d0 = w.get("5주")![0], up = (n: number) => new Date(Date.parse(`${d0}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const cells = [{ class_id: S.meta.classes[0].id, subject_id: sub("대수") }];
  await c("sessionSave", { term_id: S.term, on_date: up(3), start_t: "19:00", end_t: "21:00", week_label: "5주", mock: false, cells });
  await c("sessionSave", { term_id: S.term, kind: "holiday", on_date: up(4), week_label: "5주", note: "가상 쉬는 날", cells: [] });
  await open(page, "math");
  await page.getByLabel("보기 과목", { exact: true }).selectOption({ label: "대수" });
  await expect.poll(async () => (await rows(page)).find((x) => x[0] === "5주")?.[1], LOAD).toBe(`${md(d0)} / ${md(up(3))}`);
  await shot(page, "2_수업_두번");
  await page.getByLabel("보기 과목", { exact: true }).selectOption({ label: "기하" }); // 더한 수업은 대수만 — 기하는 하루
  await expect.poll(async () => (await rows(page)).find((x) => x[0] === "5주")?.[1], LOAD).toBe(md(d0));
});

test("반별 보기 · 과학: 그 반의 날짜 · 과목 이름 아래 담당 · 주차 이름이 다르면 어느 이름인지 알림 → 이름을 맞추면 날짜가 나옴", async ({ page }) => {
  await open(page, "science");
  await page.getByRole("combobox", { name: "보기", exact: true }).selectOption({ label: "반별 보기" });
  await page.getByLabel("보기 반", { exact: true }).selectOption({ label: "가1반" });
  await expect.poll(() => heads(page, "과학"), LOAD).toEqual(["주차", "수업 날짜", "주 종류", "물리 담당 가상과학", "화학 담당 정하지 않음"]);
  const w = await want((x) => x.class_id === S.meta.classes[0].id && ["물리", "화학"].map(sub).includes(x.subject_id));
  const note = page.getByTestId("plan-lost");
  await shot(page, "3_과학_이름이_다름");
  expect(await rows(page, "과학")).toEqual([["가상 1주차", "시간표에 없음", "-"]]);
  await expect(note).toContainText(`1주(${md(w.get("1주")![0])})`);
  await expect(note).toContainText("두 곳의 주차 이름을 같게 적으면 수업 날짜가 나옵니다.");
  await page.getByRole("button", { name: "가상 1주차 이름 바꾸기 · 삭제" }).click();
  const dlg = page.getByRole("dialog", { name: "주차 이름 바꾸기" });
  await dlg.getByLabel("주차 이름").fill("1주");
  await dlg.getByRole("button", { name: "저장", exact: true }).click();
  await expect.poll(() => rows(page, "과학"), LOAD).toEqual([["1주", md(w.get("1주")![0]), "모의고사 보는 주"]]);
  await expect(note).not.toContainText("1주(");
  await expect(note).toContainText("2주(");
  await shot(page, "4_과학_이름을_맞춤");
});

test("보기 권한: 날짜와 담당 선생님이 그대로 보이고 고칠 수는 없음", async ({ page }) => {
  await open(page, "math", VIEWER);
  await page.getByLabel("보기 과목", { exact: true }).selectOption({ label: "대수" });
  await expect.poll(() => heads(page), LOAD).toEqual(["주차", "수업 날짜", "주 종류", "가1반 담당 가상수학", "가2반 담당 정하지 않음"]);
  expect((await rows(page)).find((x) => x[0] === "1주")![1]).toMatch(/^\d\d-\d\d \(토\)$/);
  await expect(page.getByLabel("1주 가1반", { exact: true })).toHaveAttribute("readonly", "");
});

test("실전특강 설정 선생님 카드: 원장님이 아니면 어디서 추가하는지 글 · 원장님은 단추", async ({ page }) => {
  const say = page.getByText("선생님 추가 · 고치기는 원장님이 관리 › 센터·학교·선생님에서 합니다."), card = page.locator(".card", { has: page.getByRole("heading", { name: "선생님", exact: true }) });
  await open(page, "setup", ADMIN);
  await expect(card).toContainText("가상수학", LOAD);
  await say.scrollIntoViewIfNeeded();
  await shot(page, "5_설정_선생님카드");
  await expect(say).toBeVisible();
  await expect(card.getByRole("link", { name: "관리에서 고치기" })).toHaveCount(0);
});
test("실전특강 설정 선생님 카드: 원장님께는 [관리에서 고치기]만", async ({ page }) => {
  await open(page, "setup");
  await expect(page.getByRole("link", { name: "관리에서 고치기" })).toBeVisible(LOAD);
  await expect(page.getByText("선생님 추가 · 고치기는 원장님이")).toHaveCount(0);
});
