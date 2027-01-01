// 시간표 › 날짜별 회차: 반 하나만 보며 날짜 · 시간을 고치면 같은 회차의 안 보이는 다른 반도 함께 옮겨진다 — 그 반 이름을 대며 한 번 묻는다(틀314).
//   두 너비(1707 · 1280). 자료는 모두 가상. 서버에 든 값까지 본다.
import { type APIRequestContext, expect as baseExpect, type Page, test } from "@playwright/test";
import { call as callAs, type J, OWNER, seedBase, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "default", timeout: 90_000 });
const S: J = {}, ALL = ["가상가반", "가상나반", "가상다반"];
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const DAYS = { 1707: [plus(7), plus(8), plus(9)], 1280: [plus(17), plus(18), plus(19)] } as const;

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  const wsA = (me.workspaces as J[])[0].id as string;
  Object.assign(S, { owner, wsA });
  sql(`update core.workspace_areas set ready = true where workspace_id = '${wsA}'`);
  const c = (action: string, body: J = {}) => callAs(request as APIRequestContext, owner, action, body, wsA);
  await c("staffSave", { name: "가상옮김쌤" });
  await c("classSetup", { kind: "course", name: "가상 옮김과정" });
  const course = (await c("classMeta")).courses[0].id;
  await c("classSetup", { kind: "term", course_id: course, name: "가상 옮김학기", starts_on: plus(-40), ends_on: plus(90) });
  await c("classSetup", { kind: "subject", course_id: course, name: "대수", category: "수학" });
  for (const name of ALL) await c("classSetup", { kind: "class", course_id: course, name });
  const m = await c("classMeta"), cells = (names: string[]) => names.map((n) => ({ class_id: (m.classes as J[]).find((x) => x.name === n)!.id, subject_id: m.subjects[0].id, staff_id: m.staff[0].id }));
  S.term = m.terms[0].id;
  for (const [a, b] of [[DAYS[1707][0], DAYS[1707][1]], [DAYS[1280][0], DAYS[1280][1]]]) {
    await c("sessionSave", { term_id: S.term, on_date: a, start_t: "10:00", end_t: "12:00", week_label: "", cells: cells(ALL) });
    await c("sessionSave", { term_id: S.term, on_date: b, start_t: "10:00", end_t: "12:00", week_label: "", cells: cells(["가상가반"]) });
  }
});

const day = (d: string) => `${d} 10:00`;
for (const w of [1707, 1280] as const) {
  test(`너비 ${w}: 반 하나만 보며 회차의 날짜를 바꾸면 함께 옮겨질 다른 반을 묻고, [취소]하면 그대로`, async ({ page, request }) => {
    const [three, one, to] = DAYS[w];
    const held = async () => ((await callAs(request, S.owner, "classTerm", { term_id: S.term }, S.wsA)).sessions as J[]).map((s) => `${day(s.on_date)} ${s.cells.length}`);
    const row = (d: string) => page.locator("tr[data-ses]").filter({ hasText: d });
    const open = async (d: string) => {
      await row(d).getByRole("button", { name: /날짜·시간 고치기$/ }).click();
      return page.getByRole("dialog", { name: "회차 고치기", exact: true });
    };
    const asked = page.getByRole("dialog", { name: "다른 반 수업도 함께 옮겨집니다", exact: true }), filter = (p: Page) => p.locator(".head .cond").getByLabel("반", { exact: true });
    await page.setViewportSize(w === 1707 ? { width: 1707, height: 897 } : { width: 1280, height: 800 });
    await prepare(page);
    await page.goto("/");
    await loginAs(page, OWNER.email, OWNER.email);
    await page.goto(`/#/${S.wsA}/class/${S.term}/timetable/detail`);
    await filter(page).selectOption({ label: "가상가반" });

    let d = await open(three);
    await d.getByLabel("날짜", { exact: true }).fill(to);
    await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(asked).toContainText("지금 안 보이는 가상나반 · 가상다반 수업도 있습니다.");
    await expect(asked).not.toContainText("가상가반");
    await prPhoto(page, 0, "회차_다른반_물음", w);
    await asked.getByRole("button", { name: "취소", exact: true }).click();
    await expect(asked).toBeHidden();
    await expect(d, "고치던 창은 그대로").toBeVisible();
    expect(await held(), "취소하면 아무것도 바뀌지 않음").toContain(`${day(three)} 3`);
    expect(await held()).not.toContain(`${day(to)} 3`);

    await d.getByRole("button", { name: "저장", exact: true }).click();
    await asked.getByRole("button", { name: "그래도 바꾸기", exact: true }).click();
    await expect(d).toBeHidden();
    await expect.poll(held, { message: "세 반이 함께 옮겨짐(전과 같음)" }).toContain(`${day(to)} 3`);

    // 날짜 · 시간이 그대로면 묻지 않는다
    d = await open(to);
    await d.getByLabel("메모", { exact: true }).fill(`가상메모${w}`);
    await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(d).toBeHidden();
    await expect(asked).toHaveCount(0);

    // 그 반의 칸만 든 회차는 묻지 않는다
    d = await open(one);
    await d.getByLabel("끝", { exact: true }).fill("12:30");
    await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(d).toBeHidden();
    await expect(asked).toHaveCount(0);

    // 모든 반이 보이면 묻지 않는다
    await filter(page).selectOption({ label: "모든 반" });
    d = await open(to);
    await d.getByLabel("끝", { exact: true }).fill("12:30");
    await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(d).toBeHidden();
    await expect(asked).toHaveCount(0);
  });
}
