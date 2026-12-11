// 4-B 속도 재기(평소 시험에서는 건너뜀 — MOCK_PERF=1 일 때만): 응시 150명 × 수학 200·과학 200문항(점수 60,000칸) 입력표.
//   잰 것: 입력표 처음 그리기(수학만 30,000칸) · 다른 메뉴 0.3초 다녀오기(5-B 검수 M-1) · '전체'(60,000칸) 바꾸기 · 칸 하나 저장 뒤 다시 그리기 · 종합성적 탭 · 붙여넣기 5,000칸(서버) · 화면 메모리.
//   결과는 console 과 test-results/mock_perf.json 에 남긴다. 숫자는 이 PC·로컬 서버 기준(실서버 왕복은 더 걸림).
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.skip(!process.env.MOCK_PERF, "MOCK_PERF=1 일 때만");
test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(rq: APIRequestContext, email: string, action: string, body: J = {}): Promise<J> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}`)).text();
  const tk = (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body }, timeout: 120_000 })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const out: Record<string, number | string> = {};
const N = 150, Q = 200;

test("150명 × 200문항(수학·과학) 입력표 속도", async ({ page, request }) => {
  test.setTimeout(600_000);
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock';
    insert into assess.assessments (workspace_id, kind, school_year, round, title, config) values ('weiz', 'mock', 2028, 1, '속도', '{"conv":{"math":"1.2","sci":"2/3"}}');
    insert into assess.sections (assessment_id, key, name, sort) select a.id, k, n, s from assess.assessments a, (values ('math', '수학', 0), ('sci', '과학', 1)) v(k, n, s) where a.title = '속도';
    insert into assess.items (assessment_id, section_id, no, area, max, sort)
      select x.assessment_id, x.id, g::text, case x.key when 'math' then (array['기하','조합','대수'])[1 + g % 3] else (array['물리','화학','생명과학','지구과학'])[1 + g % 4] end, 1, g
      from assess.sections x, generate_series(1, ${Q}) g where x.assessment_id = (select id from assess.assessments where title = '속도');
    insert into people.students (workspace_id, name, center_id) select 'weiz', '속도' || lpad(g::text, 3, '0'), (select id from org.centers where workspace_id = 'weiz' order by sort limit 1) from generate_series(1, ${N}) g;
    insert into assess.attempts (assessment_id, center_id, student_id) select (select id from assess.assessments where title = '속도'), s.center_id, s.id from people.students s where s.name like '속도%' order by s.name;
    insert into assess.item_scores (attempt_id, item_id, score) select t.id, i.id, (t.id + i.id) % 2 from assess.attempts t join assess.items i on i.assessment_id = t.assessment_id;`);
  const ex = (await call(request, "owner@test.kr", "mockList")).rows[0].id;
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  // 입력표 처음 그리기(수학만, 30,000칸)
  let t0 = Date.now();
  await page.goto(`/#/weiz/mock/${ex}/input`);
  await expect(page.locator("table.mk tbody tr")).toHaveCount(N, { timeout: 120_000 });
  await expect(page.getByLabel(`속도${String(N).padStart(3, "0")} 수학 ${Q}번`)).toBeVisible({ timeout: 120_000 });
  out.open_math_ms = Date.now() - t0;
  console.log("[속도] 처음", out.open_math_ms);
  out.inputs_math = await page.locator("table.mk input").count();
  // 다른 메뉴에 0.3초 갔다 오기(5-B 검수 M-1 과 같은 길 — 모의고사에도 같은 멈춤이 있는지)
  await page.goto("/#/weiz/home");
  await expect(page.locator("table.mk")).toHaveCount(0);
  await page.waitForTimeout(300);
  await page.evaluate(() => { const w = window as unknown as { __lt: number[] }; w.__lt = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => w.__lt.push(Math.round(e.duration)))).observe({ type: "longtask", buffered: false }); });
  t0 = Date.now();
  await page.goto(`/#/weiz/mock/${ex}/input`);
  await expect(page.getByLabel(`속도${String(N).padStart(3, "0")} 수학 ${Q}번`)).toBeVisible({ timeout: 120_000 });
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  out.back_quick_ms = Date.now() - t0;
  out.back_quick_long_ms = Math.max(0, ...(await page.evaluate(() => (window as unknown as { __lt: number[] }).__lt)));
  console.log("[속도] 돌아오기", out.back_quick_ms, out.back_quick_long_ms);
  // 칸 하나 저장(수학만 보기, 30,000칸): 기본 보기
  {
    const cell = page.getByLabel("속도005 수학 2번");
    await cell.fill((await cell.inputValue()) === "1" ? "0" : "1");
    await page.evaluate(() => { const w = window as unknown as { __lt: number[] }; w.__lt = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => w.__lt.push(Math.round(e.duration)))).observe({ type: "longtask", buffered: false }); });
    t0 = Date.now();
    const done = page.waitForResponse((res) => res.request().postDataJSON()?.action === "mockCell", { timeout: 120_000 });
    await cell.blur();
    await done;
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    out.save_redraw_math_ms = Date.now() - t0;
    out.longtasks_math = await page.evaluate(() => (window as unknown as { __lt: number[] }).__lt.join("/"));
    if (process.env.MOCK_PROF) { // CPU 기록: 칸 하나 저장 동안 가장 오래 걸린 함수
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Profiler.enable"); await cdp.send("Profiler.start");
      await page.evaluate(async () => {
        const el = document.querySelector<HTMLInputElement>('input[aria-label="속도006 수학 2번"]')!;
        el.focus(); el.value = el.value === "1" ? "0" : "1"; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
        await new Promise((ok) => setTimeout(ok, 3000));
      });
      const { profile } = await cdp.send("Profiler.stop") as { profile: { nodes: { id: number; callFrame: { functionName: string; url: string; lineNumber: number }; hitCount?: number }[]; samples: number[]; timeDeltas: number[] } };
      const self = new Map<number, number>();
      profile.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0)));
      const top = profile.nodes.map((n) => [`${n.callFrame.functionName || "(anon)"} ${n.callFrame.url.split("/").pop()}:${n.callFrame.lineNumber}`, Math.round((self.get(n.id) ?? 0) / 1000)] as [string, number])
        .filter((x) => !/idle|program/.test(x[0])).sort((a, b) => b[1] - a[1]).slice(0, 15);
      console.log("[속도] 프로필", JSON.stringify(top));
    }
  }
  // '전체'(60,000칸)
  t0 = Date.now();
  await page.getByRole("tab", { name: "전체", exact: true }).click();
  await expect(page.getByLabel(`속도001 과학 ${Q}번`)).toBeAttached({ timeout: 120_000 });
  out.switch_all_ms = Date.now() - t0;
  console.log("[속도] 전체", out.switch_all_ms);
  // 보기를 바꾸면 위쪽 줄부터 나눠 그린다(input.ts shownRows) → 마지막 줄까지 다 그려진 때도 따로 잰다
  //   (이름표로 칸 찾기를 계속 되풀이하면 그 찾기가 화면 그리기를 붙잡아 늦어지므로, 줄 수만 0.2초마다 센다)
  await page.waitForFunction((n) => document.querySelectorAll("table.mk tbody tr").length === n, N, { polling: 200, timeout: 120_000 });
  out.switch_all_full_ms = Date.now() - t0;
  console.log("[속도] 전체 다 그림", out.switch_all_full_ms);
  out.inputs_all = await page.locator("table.mk input").count();
  // 칸 하나 저장 → 서버 응답 → 다시 그리기(자동 계산 열까지) 끝날 때까지. 3번 재서 가운데 값(Playwright 가 6만 칸에서 칸을 찾는 시간 포함)
  const saves: number[] = [];
  await page.evaluate(() => { (window as unknown as { __lt: number[] }).__lt = []; });
  for (const i of [0, 1, 2]) {
    const cell = page.getByLabel(`속도00${i + 1} 수학 1번`);
    await cell.fill((await cell.inputValue()) === "1" ? "0" : "1"); // 지금 값과 다른 값
    t0 = Date.now();
    const done = page.waitForResponse((res) => res.request().postDataJSON()?.action === "mockCell", { timeout: 120_000 });
    await cell.blur();
    await done; // 응답을 받으면 화면은 그 자리에서 다시 그린다(app.redraw) → 다음 그림 두 번까지 기다림
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    saves.push(Date.now() - t0);
    console.log("[속도] 저장", saves.at(-1));
  }
  out.longtasks_all = await page.evaluate(() => (window as unknown as { __lt: number[] }).__lt.join("/")); // 수학만 저장 뒤부터 쌓인 화면 멈춤(전체 바꾸기 포함)
  out.save_redraw_ms = saves.sort((a, b) => a - b)[1];
  out.save_redraw_all_ms = saves.join("/");
  // 한 글자 칠 때(저장 전) 걸리는 시간: 입력 이벤트는 다시 그리지 않음
  t0 = Date.now();
  await page.getByLabel("속도010 수학 5번").pressSequentially("1");
  out.keypress_ms = Date.now() - t0;
  // 종합성적 탭
  t0 = Date.now();
  await page.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name: "종합성적", exact: true }).click();
  await expect(page.locator("table.res tbody tr")).toHaveCount(N, { timeout: 120_000 });
  out.total_tab_ms = Date.now() - t0;
  out.heap_mb = await page.evaluate(() => Math.round(((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1048576));
  // 서버: mockGet 크기·시간, 붙여넣기 5,000칸(25명 × 200문항, 모두 바뀌는 값)
  t0 = Date.now();
  const sh = await call(request, "owner@test.kr", "mockGet", { id: ex });
  out.mockGet_ms = Date.now() - t0;
  out.mockGet_kb = Math.round(JSON.stringify(sh).length / 1024);
  const cells = sh.takers.slice(0, 25).flatMap((t: J) => sh.items.math.map((it: J, i: number) => ({ attempt_id: t.id, item_id: it.id, value: 1 - (t.m[i] ?? 0), from: t.m[i] })));
  t0 = Date.now();
  const r = await call(request, "owner@test.kr", "mockPaste", { id: ex, cells });
  out.paste5000_ms = Date.now() - t0;
  out.paste5000_changed = r.changed;
  console.log("[속도]", JSON.stringify(out));
  writeFileSync(`${import.meta.dirname}/../../test-results/mock_perf.json`, JSON.stringify(out, null, 1));
});
