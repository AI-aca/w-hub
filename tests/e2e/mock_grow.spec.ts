// 모의고사 입력표 나눠 그리기(input.ts shownRows) 화면 시험: 같은 시험에서 보기를 바꾸면 위쪽 줄부터 그리고 나머지를 이어 그린다.
//   ① 그리는 도중 보기를 또 바꿔도 끝까지 그린다(검수 PR #38-3: 14줄에서 멈추고 '그리는 중' 문구가 남던 것)
//   ② 그리는 도중 위쪽 칸에 쓴 값·붙여넣은 값이 저장되고, 옆 칸은 그대로다
// 자료는 SQL 로 넣는 가짜 자료(학생 '그리기01~60', 수학·과학 각 100문항, 모든 칸 0점). 파일마다 DB 를 비운다(resetDb).
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const N = 60, Q = 100;
const nm = (i: number) => `그리기${String(i).padStart(2, "0")}`;
let ex = 0;

async function examId(rq: APIRequestContext): Promise<number> {
  const cred = await (await rq.get(`${SIGN}?email=owner@test.kr`)).text();
  const tk = (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "mockList", token: tk, ws: "weiz" } })).json()).rows[0].id;
}
/** 다 그려졌는지: 줄 수와 '그리는 중' 문구. 이름표로 칸을 계속 찾으면 그 찾기가 그리기를 붙잡으므로 줄 수만 센다. */
async function allDrawn(page: Page): Promise<void> {
  await page.waitForFunction((n) => document.querySelectorAll("table.mk tbody tr").length === n, N, { polling: 200, timeout: 20_000 });
  await expect(page.getByText("그리는 중")).toHaveCount(0);
}
const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });
/** 화면 안에서 보기 단추를 차례로 누른다(사이에 그림 frames 번). Playwright 의 누르기는 그림 2번보다 느려 '그리는 도중'을 못 만든다. */
async function clicks(page: Page, names: string[], frames: number): Promise<void> {
  await page.evaluate(async ([ns, n]) => {
    const raf = () => new Promise<void>((ok) => requestAnimationFrame(() => ok()));
    for (const [i, name] of (ns as string[]).entries()) {
      if (i) for (let k = 0; k < (n as number); k++) await raf();
      [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) => b.textContent?.trim() === name)!.click();
    }
  }, [names, frames] as [string[], number]);
}

test("준비: 60명 × 수학·과학 100문항 시험(모든 칸 0점)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock';
    insert into assess.assessments (workspace_id, kind, school_year, round, title, config) values ('weiz', 'mock', 2028, 1, '그리기', '{"conv":{"math":"1.2","sci":"2/3"}}');
    insert into assess.sections (assessment_id, key, name, sort) select a.id, k, n, s from assess.assessments a, (values ('math', '수학', 0), ('sci', '과학', 1)) v(k, n, s) where a.title = '그리기';
    insert into assess.items (assessment_id, section_id, no, area, max, sort)
      select x.assessment_id, x.id, g::text, case x.key when 'math' then (array['기하','조합','대수'])[1 + g % 3] else (array['물리','화학','생명과학','지구과학'])[1 + g % 4] end, 5, g
      from assess.sections x, generate_series(1, ${Q}) g where x.assessment_id = (select id from assess.assessments where title = '그리기');
    insert into people.students (workspace_id, name, center_id) select 'weiz', '그리기' || lpad(g::text, 2, '0'), (select id from org.centers where workspace_id = 'weiz' order by sort limit 1) from generate_series(1, ${N}) g;
    insert into assess.attempts (assessment_id, center_id, student_id) select (select id from assess.assessments where title = '그리기'), s.center_id, s.id from people.students s where s.name like '그리기%' order by s.name;
    insert into assess.item_scores (attempt_id, item_id, score) select t.id, i.id, 0 from assess.attempts t join assess.items i on i.assessment_id = t.assessment_id;`);
  ex = await examId(request);
});

async function open(page: Page): Promise<void> {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/mock/${ex}/input`);
  await allDrawn(page); // 처음 열 때는 한 번에 그림(수학만)
}

test("그리는 도중 보기를 또 바꿔도 끝까지 그림(바로·그림 1번 뒤·그림 2번 뒤)", async ({ page }) => {
  await open(page);
  for (const frames of [0, 1, 2]) {
    await clicks(page, ["전체", "과학만"], frames);
    await allDrawn(page);
    await expect(page.getByLabel(`${nm(N)} 과학 ${Q}번`)).toBeAttached();
    await tab(page, "수학만").click();
    await allDrawn(page);
  }
  // 전체 → 바로 수학만 → 바로 전체
  await clicks(page, ["전체", "수학만", "전체"], 1);
  await allDrawn(page);
  await expect(page.getByLabel(`${nm(N)} 과학 ${Q}번`)).toBeAttached();
});

test("그리는 도중 위쪽 칸 입력·붙여넣기: 그 칸만 저장되고 옆 칸은 그대로", async ({ page }) => {
  await open(page);
  // 입력: 보기를 바꾸자마자 1번 줄 수학 1번에 3
  await tab(page, "전체").click();
  const c = page.getByLabel(`${nm(1)} 수학 1번`);
  await c.fill("3");
  await c.blur();
  // 붙여넣기: 다시 보기를 바꾸자마자 2번 줄 수학 2번부터 2줄 × 2칸
  await tab(page, "수학만").click();
  await page.getByLabel(`${nm(2)} 수학 2번`).evaluate((el) => {
    const dt = new DataTransfer();
    dt.setData("text", "4\t4\n4\t4");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  // 이미 값이 있는 칸을 바꾸는 붙여넣기는 저장 전에 확인 창(모의고사 걷기 12-22 · 총괄 결정 1) → [계속]
  await page.getByRole("dialog", { name: "이미 값이 있는 칸을 바꿉니다" }).getByRole("button", { name: "계속" }).click();
  await expect(page.locator("#toasts")).toContainText("4칸을 붙여넣어", { timeout: 10_000 });
  await allDrawn(page);
  // 다시 불러와 서버 값 확인
  await page.reload();
  await allDrawn(page);
  const v = async (i: number, q: number) => await page.getByLabel(`${nm(i)} 수학 ${q}번`).inputValue();
  expect([await v(1, 1), await v(1, 2)]).toEqual(["3", "0"]);
  expect([await v(2, 1), await v(2, 2), await v(2, 3), await v(2, 4)]).toEqual(["0", "4", "4", "0"]);
  expect([await v(3, 2), await v(3, 3), await v(4, 2)]).toEqual(["4", "4", "0"]);
});
