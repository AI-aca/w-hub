// 학생·반편성: 점수 · 지난 반 · 담임 칸의 머리로 차례를 바꾼 채 그 칸을 고치고 바로 옆 칸을 치면, 앞 저장의 답이 와도 줄이 옮겨 가지 않아 친 글이 잘리지 않는다(틀317).
//   머리를 다시 누르면 새 값으로 차례를 세운다. 두 너비(1707 · 1280). 자료는 모두 가상. 서버에 든 값까지 본다.
import { type APIRequestContext, expect as baseExpect, type Page, test } from "@playwright/test";
import { call as callAs, type J, OWNER, seedBase, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { hold } from "./late_kit";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "default", timeout: 90_000 });
const S: J = {}, KIDS = ["가상차례가", "가상차례나", "가상차례다"], LAST = KIDS[2], STAFF = ["가상가쌤", "가상나쌤", "가상다쌤", "가상라쌤"];
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const api = (rq: APIRequestContext) => (action: string, body: J = {}) => callAs(rq, S.owner, action, body, S.wsA);

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  const wsA = (me.workspaces as J[])[0].id as string, cA = (me.centers as J[]).find((c) => c.workspace_id === wsA)!.id;
  Object.assign(S, { owner, wsA });
  sql(`update core.workspace_areas set ready = true where workspace_id = '${wsA}'`);
  const c = api(request);
  for (const name of STAFF) await c("staffSave", { name });
  await c("classSetup", { kind: "course", name: "가상 차례과정" });
  S.course = (await c("classMeta")).courses[0].id;
  await c("classSetup", { kind: "term", course_id: S.course, name: "가상 차례학기", starts_on: plus(-40), ends_on: plus(60) });
  await c("classSetup", { kind: "class", course_id: S.course, name: "가상1반" });
  const m = await c("classMeta");
  S.term = m.terms[0].id;
  S.staff = STAFF.map((n) => (m.staff as J[]).find((x) => x.name === n)!.id);
  for (const name of KIDS) {
    S[name] = (await c("studentSave", { name, center_id: cA, school_name: "가상중" })).id;
    await c("rosterAdd", { course_id: S.course, student_ids: [S[name]] });
  }
});

const rows = (page: Page) => page.locator("table.roster tbody tr").evaluateAll((l) => l.map((r) => (/가상차례./.exec(r.textContent ?? "") ?? [""])[0]));
const fill = async (page: Page, col: string, v: string) => { const b = page.getByLabel(`${LAST} ${col}`, { exact: true }); await b.fill(v); await b.blur(); };
const choose = (page: Page, col: string, label: string) => page.getByLabel(`${LAST} ${col}`, { exact: true }).selectOption({ label });
interface Way { head: RegExp; edit: (page: Page) => Promise<void>; next: string; text: [string, string]; got: (r: J) => unknown; want: unknown }
const WAYS: Record<string, Way> = {
  "점수": { head: /^대수/, edit: (p) => fill(p, "대수", "95"), next: "기하", text: ["5", "5"], got: (r) => r.scores.geo, want: 55 },
  "지난 반": { head: /^지난 반/, edit: (p) => fill(p, "지난 반", "가0"), next: "대수", text: ["6", "1"], got: (r) => r.scores.alg, want: 61 },
  "담임": { head: /^학생 담임/, edit: (p) => choose(p, "담임", STAFF[0]), next: "메모", text: ["가상앞글", "가상뒷글"], got: (r) => r.note, want: "가상앞글가상뒷글" },
};

for (const w of [1707, 1280] as const) for (const [name, way] of Object.entries(WAYS)) {
  test(`너비 ${w}: ${name} 차례로 둔 채 그 칸을 고치고 바로 옆 칸을 치면, 답이 와도 줄이 그대로이고 친 글이 모두 저장됨`, async ({ page, request }) => {
    const c = api(request), m0 = (await c("classMeta")).classes[0];
    for (const [i, k] of KIDS.entries()) {
      const put = (field: string, value: unknown, more: J = {}) => c("rosterSave", { course_id: S.course, student_id: S[k], field, value, ...more });
      await put("alg", way.next === "대수" ? "" : String(90 - i * 10)); await put("geo", ""); await put("prev_class", `가${i + 1}`); await put("note", "");
      await put("homeroom_staff_id", S.staff[i + 1], { term_id: S.term }); await put("class_id", m0.id); // 담임은 학기 것: 학기를 적지 않으면 앞 걸음이 화면에서 고른 이 학기의 담임이 남는다
    }
    await page.setViewportSize(w === 1707 ? { width: 1707, height: 897 } : { width: 1280, height: 800 });
    await prepare(page);
    await page.goto("/");
    await loginAs(page, OWNER.email, OWNER.email);
    await page.goto(`/#/${S.wsA}/class/${S.term}/roster`);
    const head = page.locator("table.roster thead th.sort").filter({ hasText: way.head });
    await head.click();
    await expect.poll(() => rows(page)).toEqual(KIDS);

    const h = await hold(page, "rosterSave");
    await way.edit(page);
    await h.ready;
    const next = page.getByLabel(`${LAST} ${way.next}`, { exact: true });
    await next.click();
    await next.pressSequentially(way.text[0]);
    await h.late();
    expect(await rows(page), "답이 온 뒤에도 줄이 그 자리").toEqual(KIDS);
    await expect(next, "커서가 그 칸에 남음").toBeFocused();
    await page.keyboard.type(way.text[1]);
    await next.blur();
    await expect.poll(async () => way.got(((await c("rosterList", { course_id: S.course, term_id: S.term })).rows as J[]).find((r) => r.name === LAST)!), { message: "친 글이 모두 저장됨" }).toEqual(way.want);

    // 머리를 다시 누르면 새 값으로 차례를 세운다
    await head.click();
    const now = [LAST, KIDS[0], KIDS[1]];
    await expect.poll(() => rows(page), { message: "거꾸로" }).toEqual([...now].reverse());
    await head.click();
    await expect.poll(() => rows(page), { message: "새 차례" }).toEqual(now);
  });
}
