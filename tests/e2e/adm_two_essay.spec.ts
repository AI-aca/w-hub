// 입시 › 자소서 · 학생 링크를 두 길로 걸음(검수 표 155 ~ 165 · 199 ~ 204줄): ① 적용 학년도로 거른 채 문항 고치기 · 지우기 = 누른 그 줄만
//   ② 답이 오기 전에 다음 일을 함 — 늦은 답이 지금 보는 학생 · 묶음을 바꾸거나 친 글을 지우지 않는다. 진짜 시험 서버에 저장하고 DB 로 확인한다. AI 만 가짜 응답. 자료는 모두 가상.
//   값이 다른 학생에게 들어가는 길(첨삭 함께 저장 · 자소서 저장 · 링크 복사)은 adm_right_student.spec.ts
import { expect as base, request as rqNew, type Locator, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { prepare, resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_two_essay");
const A = "가상자소갑", B = "가상자소을", Q = "가상 문항", T = "가상 표시할 문장입니다.", IQ = [1, 2].map((i) => `📝 Q${i}. [가상 대분류 - 가상 중분류] 가상 소제목 ${i}`);
const WS = { weiz: { name: "작업공간 A", s: "가상자소과학고", o: "가상둘과학고" }, yonsei: { name: "작업공간 B", s: "가상자소외고", o: "가상둘외고" } } as const;
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[];
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

let tk = "";
const call = (ws: Ws, a: string, b: J = {}) => apiCall(S.rq, a, b, tk, ws), tid = (ws: Ws, n: string) => S[`${ws} ${n}`] as number, sid = (ws: Ws, n: string) => S[`${ws} ${n} 학생`] as string;
const qs = [{ label: Q, content: "가상 내용", limit_chars: 20, details: [] }];
test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  await db`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`;
  const rq = S.rq = await rqNew.newContext(); tk = await token(rq, OWNER, "원장");
  for (const ws of BOTH) {
    await db`insert into ai.prompts (workspace_id, area, key, version, content) values (${ws}, 'admission', 'essay_help', 1000, '가상 지시문')`;
    await call(ws, "admEssaySchoolSave", { school_name: WS[ws].s, school_year: null, include_spaces: true, questions: qs });
    for (const n of [A, B]) {
      const id = S[`${ws} ${n} 학생`] = (await call(ws, "studentSave", { name: n, school_name: "가상중학교" })).id;
      await call(ws, "studentTrackSave", { student_id: id, school_year: 2028 });
      const r = ((await call(ws, "admList")).rows as J[]).find((x) => x.student_id === id)!; S[`${ws} ${n}`] = r.track_id;
      await call(ws, "admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: WS[ws].s });
    }
  }
});
test.beforeEach(async () => {
  for (const t of ["annotations", "essays", "ai_results", "interview_answers", "interviews"]) await db`delete from admission.${db(t)}`;
  await db`update admission.profiles set essay_teacher_lock = false, essay_status = '작성중'`;
  for (const ws of BOTH) for (const n of [A, B]) {
    for (const k of [1, 2]) await db`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_at) values (${tid(ws, n)}, ${WS[ws].s}, ${Q}, ${`${n} ${k}째 글. ${T}`}, '학생', now() - ${`${10 - k} minutes`}::interval)`;
    for (const k of ["ps", "record"]) await db`insert into admission.interviews (track_id, kind, questions_json, base_version, model, created_by) values (${tid(ws, n)}, ${k}, ${db.json(IQ.map((_, i) => ({ qNum: String(i + 1), mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: `가상 소제목 ${i + 1}`, mainQuestion: `${k} 가상 질문 ${i + 1}`, intention: "가상 의도", tailQuestions: [] })) as never)}, '가상', 'test-model', ${OWNER})`;
  }
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const at = (ws: Ws, n: string) => `#/${ws}/essay/${sid(ws, n)}/${tid(ws, n)}`, go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h);
const head = (p: Page) => p.locator(".head"), toasts = (p: Page) => p.locator("#toasts"), late = (p: Page) => p.waitForTimeout(1200), body = (p: Page) => p.getByRole("textbox", { name: "자소서 글" });
const last = (n: string) => `${n} 2째 글. ${T}`;
/** action 의 첫 답을 붙잡음(got = 보낸 것 모두). fake = 서버에 보내지 않고 이 답을 줌 */
async function hold(p: Page, action: string, pred: (b: J) => boolean = () => true, fake?: J) {
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; }), got: J[] = [];
  await p.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null; if (b?.action !== action) return r.fallback();
    got.push(b); if (n || !pred(b)) return fake ? r.fulfill({ json: fake }) : r.fallback();
    n++; if (fake) { await gate; return r.fulfill({ json: fake }); }
    const res = await r.fetch(); await gate; return r.fulfill({ response: res });
  });
  return { free: () => free(), sent: () => n, got };
}
async function openEssay(p: Page, ws: Ws, n: string, first = true): Promise<void> {
  if (first) await openAs(p, OWNER, `/${at(ws, n)}`, 60_000); else await go(p, at(ws, n));
  await expect(head(p)).toContainText(n); await expect(body(p)).toHaveValue(last(n));
}
async function pick(p: Page): Promise<void> {
  await p.getByRole("tab", { name: /^문장 표시/ }).click();
  await body(p).evaluate((el: HTMLTextAreaElement) => { const s = el.value.indexOf("가상 표시할"); el.focus(); el.setSelectionRange(s, s + 6); el.dispatchEvent(new Event("mouseup", { bubbles: true })); });
  await expect(p.getByRole("button", { name: "색·메모 달기" })).toBeVisible();
}
/** 을에게 글을 치고 늦은 답을 놓음 → 을의 글 · 고른 문장 · 이름이 그대로 */
async function typeThen(p: Page, free: () => void, name: string): Promise<void> {
  await body(p).press("End"); await body(p).pressSequentially(" 더 씀"); await pick(p); free(); await late(p); await shot(p, name);
  await expect(head(p)).toContainText(B); await expect(body(p), "을에게 치던 글").toHaveValue(`${last(B)} 더 씀`);
}

for (const ws of BOTH) {
  const W = WS[ws];

  test(`${W.name} 155 자소서 목록 답이 오기 전에 작업공간을 옮겼다 돌아옴 · 끝낸 학생도 보기를 켰다 끔: 이 작업공간의 목록`, async ({ page: p }) => {
    const to: Ws = ws === "weiz" ? "yonsei" : "weiz"; await openAs(p, OWNER, `/#/${ws}/home`, 60_000);
    const h = await hold(p, "admEssayList"); await go(p, `#/${ws}/essay`); await expect.poll(h.sent).toBe(1);
    await go(p, `#/${to}/essay`); await expect(p.locator(".adm-list tbody")).toContainText(WS[to].s); h.free(); await late(p);
    const tb = p.locator(".adm-list tbody"); await expect(tb).toContainText(WS[to].s); expect(await tb.innerText()).not.toContain(W.s);
    await go(p, `#/${ws}/essay`); await expect(tb).toContainText(W.s); await late(p); await shot(p, `${ws}_155_돌아온뒤`); expect(await tb.innerText()).not.toContain(WS[to].s);
    await expect(tb.locator("tr").filter({ hasText: A }), "자소서 칸(상태)도 채워짐").toContainText("작성중");
  });

  test(`${W.name} 157 이전 버전을 되돌리고 저장하는 답이 오기 전에 다른 학생을 엶: 되돌린 글은 그 학생에게만`, async ({ page: p }) => {
    await openEssay(p, ws, A); await p.getByLabel("이전 버전", { exact: true }).selectOption({ index: 2 });
    await p.getByRole("dialog", { name: "이전 버전으로 되돌리기" }).getByRole("button", { name: "되돌리기" }).click(); await expect(body(p)).toHaveValue(`${A} 1째 글. ${T}`);
    const h = await hold(p, "admEssaySave"); await head(p).getByRole("button", { name: "저장", exact: true }).click(); await p.getByRole("dialog", { name: "자소서 저장" }).getByRole("button", { name: "저장", exact: true }).click(); await expect.poll(h.sent).toBe(1);
    await go(p, at(ws, B)); await p.getByRole("button", { name: "고친 글 버리고 열기" }).click(); await expect(body(p)).toHaveValue(last(B)); h.free(); await late(p);
    await expect(body(p)).toHaveValue(last(B)); await expect(head(p)).toContainText(B);
    const c = async (n: string) => (await db`select content from admission.essays where track_id = ${tid(ws, n)} order by id desc limit 1`)[0].content; expect([await c(A), await c(B)]).toEqual([`${A} 1째 글. ${T}`, last(B)]);
  });

  for (const what of ["달기", "지우기"]) test(`${W.name} 159 첨삭 ${what} 답이 오기 전에 다른 학생을 엶: 그 학생에게만 달리거나 지워지고, 옮긴 학생의 글 · 고른 문장은 그대로`, async ({ page: p }) => {
    for (const n of [A, B]) await call(ws, "admAnnotSave", { track_id: tid(ws, n), school: W.s, label: Q, quote: "가상 표시할", occurrence: 0, color: "red", memo: `${n} 가상 메모`, req: crypto.randomUUID() });
    const count = async (n: string) => (await db`select count(*)::int as n from admission.annotations where track_id = ${tid(ws, n)}`)[0].n;
    await openEssay(p, ws, A); await pick(p); const h = await hold(p, what === "달기" ? "admAnnotSave" : "admAnnotDelete");
    if (what === "달기") { await p.getByRole("button", { name: "색·메모 달기" }).click(); await p.getByRole("dialog", { name: "첨삭 달기" }).getByRole("button", { name: "저장", exact: true }).click(); }
    else { await p.locator(".ps-alist").getByRole("button", { name: "삭제", exact: true }).click(); await p.getByRole("dialog", { name: "첨삭 삭제" }).getByRole("button", { name: "삭제", exact: true }).click(); }
    await expect.poll(h.sent).toBe(1); await go(p, at(ws, B));
    if (what === "달기") await p.getByRole("dialog").filter({ hasText: "끝까지" }).getByRole("button", { name: "옮기기", exact: true }).click();
    await expect(body(p)).toHaveValue(last(B)); await typeThen(p, h.free, `${ws}_159_${what}`);
    await expect(p.getByRole("button", { name: "색·메모 달기" }), "을에서 고른 문장 그대로").toBeVisible(); expect([await count(A), await count(B)]).toEqual([what === "달기" ? 2 : 0, 1]);
  });

  test(`${W.name} 160 [학생이 못 고치게 하기] 답이 오기 전에 다른 학생을 엶: 그 학생만 잠기고, 옮긴 학생은 그대로`, async ({ page: p }) => {
    await openEssay(p, ws, A); const h = await hold(p, "admEssayLock"); await head(p).getByRole("button", { name: "학생이 못 고치게 하기" }).click();
    await p.getByRole("dialog", { name: "학생이 못 고치게 하기" }).getByRole("button", { name: "못 고치게 하기", exact: true }).click(); await expect.poll(h.sent).toBe(1);
    await go(p, at(ws, B)); await p.getByRole("dialog").filter({ hasText: "끝까지" }).getByRole("button", { name: "옮기기", exact: true }).click(); await expect(body(p)).toHaveValue(last(B)); await typeThen(p, h.free, `${ws}_160`);
    await expect(head(p)).not.toContainText("학생이 못 고침"); await expect(head(p).getByRole("button", { name: "학생이 못 고치게 하기" })).toBeEnabled();
    const l = async (n: string) => (await db`select essay_teacher_lock as l from admission.profiles where track_id = ${tid(ws, n)}`)[0].l; expect([await l(A), await l(B)]).toEqual([true, false]);
  });

  test(`${W.name} 161 [다시 고치게 돌려주기] 답이 오기 전에 다른 학생을 엶: 그 학생만 돌려주고, 옮긴 학생은 그대로`, async ({ page: p }) => {
    await submitted(ws); await openEssay(p, ws, A); const h = await hold(p, "admEssayUnlock"); await p.getByRole("button", { name: /다시 고치게 돌려주기$/ }).click();
    await p.getByRole("dialog", { name: "다시 고치게 돌려주기" }).getByRole("button", { name: "돌려주기", exact: true }).click(); await expect.poll(h.sent).toBe(1);
    await openEssay(p, ws, B, false); await typeThen(p, h.free, `${ws}_161`); await expect(p.getByRole("button", { name: /다시 고치게 돌려주기$/ }), "을은 아직 제출한 그대로").toBeVisible();
    const st = async (n: string) => (((await call(ws, "admEssayList", {})).rows as J[]).find((x) => x.track_id === tid(ws, n))!).essay_status; expect([await st(A), await st(B)]).toEqual(["작성중", "최종제출"]);
  });

  test(`${W.name} 158 [AI 의견 받기] 답이 오기 전에 다른 학생을 엶: 옮긴 학생에게 '만드는 중'이 뜨지 않고, 그 학생 번호로 묻지 않음`, async ({ page: p }) => {
    await openEssay(p, ws, A); await p.getByRole("tab", { name: "AI 의견 받기" }).click();
    const h = await hold(p, "admEssayAi", () => true, { ok: true, job_id: "00000000-0000-4000-8000-000000000008" }), j = await hold(p, "admEssayAiJob", () => false, { ok: true, job: { id: "x", status: "running", message: "가상 진행 중", error: null, school: W.s, label: Q, body: null, kind: "help" } });
    await p.locator(".ps-side").getByRole("button", { name: "AI 의견 받기", exact: true }).click(); await expect.poll(h.sent).toBe(1);
    await openEssay(p, ws, B, false); await p.getByRole("tab", { name: "AI 의견 받기" }).click(); h.free(); await p.waitForTimeout(3500); await shot(p, `${ws}_158_다른학생`);
    await expect(p.locator(".ps-side")).not.toContainText(/만드는 중|진행 중/, { timeout: 1500 }); expect(j.got.filter((b) => b.track_id === tid(ws, B)), "을의 번호로 갑의 작업을 묻지 않음").toHaveLength(0);
    await expect(p.locator(".ps-side").getByRole("button", { name: "AI 의견 받기", exact: true })).toBeEnabled();
  });

  test(`${W.name} 158 AI 가 다 된 것을 확인하는 사이 다른 학생을 열어 글을 침: 친 글이 그대로 남고, 앞 학생으로 바뀌지 않음`, async ({ page: p }) => {
    await openEssay(p, ws, A); await p.getByRole("tab", { name: "AI 의견 받기" }).click(); const h = await hold(p, "admEssayAiJob", () => true, { ok: true, job: { id: "x", status: "done", message: "가상 끝", error: null, school: W.s, label: Q, body: null, kind: "help" } });
    await hold(p, "admEssayAi", () => false, { ok: true, job_id: "00000000-0000-4000-8000-000000000008" }); await p.locator(".ps-side").getByRole("button", { name: "AI 의견 받기", exact: true }).click(); await expect.poll(h.sent).toBe(1);
    await openEssay(p, ws, B, false); await typeThen(p, h.free, `${ws}_158_확인중`);
  });

  test(`${W.name} 165 적용 학년도로 거른 채 문항 고치기 · 지우기: 누른 그 줄만 바뀌고 안 보이는 줄은 그대로`, async ({ page: p }) => {
    await db`delete from admission.essay_schools where school_name = ${W.o}`;
    for (const y of [null, 2028, 2029]) await call(ws, "admEssaySchoolSave", { school_name: W.o, school_year: y, include_spaces: true, questions: [{ label: `가상 ${y ?? "기본"}`, content: "가상 내용", limit_chars: 100, details: [] }] });
    await openAs(p, OWNER, `/#/${ws}/essay/settings`, 60_000); await p.getByRole("tablist", { name: "적용 학년도 거르기" }).getByRole("tab", { name: "2028학년도" }).click();
    const row = p.locator("tr").filter({ hasText: W.o }); await expect(row).toHaveCount(1); await p.getByRole("button", { name: `${W.o} 2028 고치기` }).click();
    const d = p.getByRole("dialog", { name: "자소서 문항 고치기" }); await expect(d.getByLabel("1번 문항 이름", { exact: true })).toHaveValue("가상 2028"); await d.getByLabel("1번 문항 이름", { exact: true }).fill("가상 고친 2028"); const g = await hold(p, "admSciSettings"); await d.getByRole("button", { name: "자소서 문항 저장" }).click();
    await p.getByRole("dialog", { name: "문항 이름 확인" }).getByRole("button").last().click(); await expect(d).toHaveCount(0); await expect(row, "거른 채 그대로").toHaveCount(1);
    const now = async () => (await db`select s.school_year as y, q.label as l from admission.essay_schools s join admission.essay_questions q on q.school_id = s.id where s.school_name = ${W.o} and s.workspace_id = ${ws} order by s.school_year nulls first`).map((x) => `${x.y ?? "기본"} ${x.l}`);
    expect(await now()).toEqual(["기본 가상 기본", "2028 가상 고친 2028", "2029 가상 2029"]); await shot(p, `${ws}_165_거른채`);
    await p.getByRole("button", { name: `${W.o} 2028 삭제` }).click(); await p.getByRole("dialog", { name: "문항 삭제" }).getByRole("button", { name: "삭제", exact: true }).click(); await expect(toasts(p)).toContainText("삭제했습니다"); await expect(row).toHaveCount(0); g.free(); await late(p); await expect(row, "늦게 온 목록이 지운 줄을 되살리지 않음").toHaveCount(0);
    expect(await now()).toEqual(["기본 가상 기본", "2029 가상 2029"]);
  });

  test(`${W.name} 165 문항을 저장한 바로 뒤(목록이 새로 오기 전) [고치기] · [여러 학교 한 번에 고치기]: 방금 저장한 글로 열림 · 여러 학교로 저장한 바로 뒤 [삭제]도 됨`, async ({ page: p }) => {
    await db`delete from admission.essay_schools where school_name = ${W.o}`;
    await call(ws, "admEssaySchoolSave", { school_name: W.o, school_year: 2027, include_spaces: true, questions: [{ label: "가상 처음", content: "가상 내용", limit_chars: 100, details: [] }] });
    await openAs(p, OWNER, `/#/${ws}/essay/settings`, 60_000); await p.getByRole("tablist", { name: "적용 학년도 거르기" }).getByRole("tab", { name: "2027학년도" }).click();
    const d = p.getByRole("dialog", { name: "자소서 문항 고치기" }), all = p.getByRole("dialog", { name: /^여러 .* 한 번에 고치기$/ }), text = (x: Locator) => x.getByLabel(/1번 문항 내용$/), open = p.getByRole("button", { name: `${W.o} 2027 고치기` });
    await open.click(); await text(d).fill("방금 고친 가상 내용"); let g = await hold(p, "admSciSettings");
    await d.getByRole("button", { name: "자소서 문항 저장" }).click(); await expect(d).toHaveCount(0); await open.click(); await p.waitForTimeout(500); g.free();
    await expect(text(d), "방금 저장한 글로 열림").toHaveValue("방금 고친 가상 내용"); await shot(p, `${ws}_165_바로_고치기`);
    await text(d).fill("두 번째로 고친 가상 내용"); g = await hold(p, "admSciSettings"); await d.getByRole("button", { name: "자소서 문항 저장" }).click(); await expect(d).toHaveCount(0);
    await p.getByRole("button", { name: /^여러 .* 한 번에 고치기$/ }).click(); await p.waitForTimeout(500); g.free();
    await expect(text(all), "여러 학교 창도 방금 저장한 글").toHaveValue("두 번째로 고친 가상 내용"); await text(all).fill("여러 학교 창에서 고친 가상 내용"); g = await hold(p, "admSciSettings");
    await all.getByRole("button", { name: "바뀐 학교 모두 저장" }).click(); await expect(all).toHaveCount(0);
    expect((await db`select q.content as c from admission.essay_schools s join admission.essay_questions q on q.school_id = s.id where s.school_name = ${W.o} and s.workspace_id = ${ws}`).map((x) => x.c)).toEqual(["여러 학교 창에서 고친 가상 내용"]);
    await p.getByRole("button", { name: `${W.o} 2027 삭제` }).click(); await p.getByRole("dialog", { name: "문항 삭제" }).getByRole("button", { name: "삭제", exact: true }).click(); await expect(toasts(p)).toContainText("삭제했습니다."); g.free(); await late(p);
    await expect(p.locator("tr").filter({ hasText: W.o })).toHaveCount(0); expect(await db`select id from admission.essay_schools where school_name = ${W.o} and workspace_id = ${ws}`).toHaveLength(0);
  });
}
/** 두 학생이 링크로 최종 제출한 것으로 */
async function submitted(ws: Ws): Promise<void> {
  for (const n of [A, B]) { const l = await call(ws, "admLink", { track_id: tid(ws, n) }); const g = await stu(l.token, "stuEssayGet"); await stu(l.token, "stuEssaySubmit", { base: g.base, school: WS[ws].s, items: [] }); }
}
async function stu(link: string, action: string, b: J = {}): Promise<J> {
  const j = await (await S.rq.post(API, { data: { action, link, ...b } })).json() as J; if (j.ok === false) throw new Error(`${action}: ${j.error}`); return j;
}

// ── 학생 링크 ──
async function openStu(p: Page, ws: Ws, n = A): Promise<void> { await prepare(p); await p.goto(`/?student=${(await call(ws, "admLink", { track_id: tid(ws, n) })).token}`); await expect(p.getByRole("button", { name: "본인 자소서 쓰기" })).toBeVisible({ timeout: 60_000 }); }
const menu = (p: Page, n: string) => p.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: n, exact: true });
for (const ws of BOTH) {
  const W = WS[ws];

  test(`${W.name} 199 학생 [최종본으로 제출하기] 답이 오기 전: 칸을 고칠 수 없고, 제출은 한 번 · 끝나면 잠김`, async ({ page: p }) => {
    await openStu(p, ws); await p.getByRole("button", { name: "본인 자소서 쓰기" }).click(); await expect(body(p)).toHaveValue(last(A)); await body(p).fill("학생이 고치고 바로 제출하는 가상 글");
    const h = await hold(p, "stuEssaySubmit"); await p.getByRole("button", { name: "모든 문항을 최종본으로 제출하기" }).click();
    await p.getByRole("dialog", { name: "최종 제출 — 1차 경고" }).getByRole("button", { name: "진행", exact: true }).click(); await p.getByRole("dialog", { name: "최종 제출 — 최종 경고" }).getByRole("button").last().click(); await expect.poll(h.sent).toBe(1);
    await expect(body(p), "제출하는 동안 못 고침").not.toBeEditable(); await expect(p.getByRole("button", { name: "제출 중…" })).toBeDisabled(); h.free();
    await expect(toasts(p)).toContainText("제출"); await late(p); await shot(p, `${ws}_199_제출뒤`); await expect(body(p)).toHaveValue("학생이 고치고 바로 제출하는 가상 글"); await expect(body(p)).not.toBeEditable(); expect(h.got).toHaveLength(1);
  });

  test(`${W.name} 199 학생 [저장] 답이 오기 전에 이어 씀: 이어 쓴 글이 남고 아직 저장 전이라고 알림 · 다시 저장하면 그 글`, async ({ page: p }) => {
    await openStu(p, ws); await p.getByRole("button", { name: "본인 자소서 쓰기" }).click(); await expect(body(p)).toHaveValue(last(A)); await body(p).fill("학생이 먼저 쓴 가상 글"); const put = async () => { await p.getByRole("button", { name: "저장", exact: true }).first().click(); await p.getByRole("dialog", { name: "자소서 저장" }).getByRole("button", { name: "저장", exact: true }).click(); };
    const h = await hold(p, "stuEssaySave"); await put(); await expect.poll(h.sent).toBe(1); await body(p).fill("학생이 먼저 쓴 가상 글 이어 씀"); h.free(); await expect(toasts(p)).toContainText("아직 저장 전입니다"); await late(p); await shot(p, `${ws}_199_이어씀`);
    await expect(body(p)).toHaveValue("학생이 먼저 쓴 가상 글 이어 씀"); const now = async () => (await db`select content from admission.essays where track_id = ${tid(ws, A)} order by id desc limit 1`)[0].content; expect(await now()).toBe("학생이 먼저 쓴 가상 글"); await put(); await expect.poll(now).toBe("학생이 먼저 쓴 가상 글 이어 씀");
  });

  test(`${W.name} 204 학생 예상질문: 저장하지 않은 답도 [인쇄] 종이에 나옴`, async ({ page: p }) => {
    await openStu(p, ws); await menu(p, ws === "weiz" ? "예상질문 연습" : "과제 및 예상질문 연습").click(); await p.getByLabel(ws === "weiz" ? "내 예상질문 연습" : "내 과제 및 예상질문 연습").getByRole("button", { name: "연습하기" }).nth(0).click(); await p.getByLabel("내 답").fill("저장하지 않은 가상 답"); await p.evaluate(() => { window.print = () => {}; });
    await p.getByRole("button", { name: "인쇄", exact: true }).click(); await expect(p.locator("#paper-print")).toContainText("저장하지 않은 가상 답");
  });

  test(`${W.name} 201 학생 [보기] 답이 오기 전에 닫고 [본인 자소서 쓰기]를 열어 글을 침: 친 글이 그대로`, async ({ page: p }) => {
    await openStu(p, ws); const h = await hold(p, "stuEssayGet"); await p.getByRole("button", { name: "보기", exact: true }).first().click(); await expect.poll(h.sent).toBe(1);
    await menu(p, "자소서").click(); await p.getByRole("button", { name: "본인 자소서 쓰기" }).click(); h.free(); await expect(body(p)).toHaveValue(last(A)); await body(p).fill("학생이 치던 가상 글"); await late(p); await shot(p, `${ws}_201_쓰던글`);
    await expect(body(p)).toHaveValue("학생이 치던 가상 글");
  });

  test(`${W.name} 203 · 204 학생 예상질문: 한 묶음의 답이 오기 전에 닫고 다른 묶음을 엶 → 다른 묶음 · 고른 질문 · 친 답이 그대로`, async ({ page: p }) => {
    await openStu(p, ws); await menu(p, ws === "weiz" ? "예상질문 연습" : "과제 및 예상질문 연습").click(); const go2 = p.getByLabel(ws === "weiz" ? "내 예상질문 연습" : "내 과제 및 예상질문 연습").getByRole("button", { name: "연습하기" }), h = await hold(p, "stuIqGet");
    await go2.nth(0).click(); await expect.poll(h.sent).toBe(1); await p.getByRole("button", { name: "← 닫기" }).click(); await go2.nth(1).click(); const list = p.getByLabel("질문 목록"); h.free(); await expect(list).toBeVisible();
    const name = await p.getByRole("heading", { name: /예상 질문 연습$/ }).innerText(); await list.getByRole("button").nth(1).click(); await p.getByLabel("내 답").fill("학생이 치던 가상 답"); await late(p); await shot(p, `${ws}_203_다른묶음`);
    await expect(p.getByRole("heading", { name: /예상 질문 연습$/ })).toHaveText(name); await expect(list.getByRole("button").nth(1), "고른 질문 그대로").toHaveAttribute("aria-current", "true", { timeout: 1500 }); await expect(p.getByLabel("내 답")).toHaveValue("학생이 치던 가상 답");
  });

  test(`${W.name} 203 학생 [답 저장] 답이 오기 전에 닫음: 저장됐다고 알리고 '실패'가 뜨지 않음 · 같은 묶음을 다시 열면 저장한 답`, async ({ page: p }) => {
    await openStu(p, ws); await menu(p, ws === "weiz" ? "예상질문 연습" : "과제 및 예상질문 연습").click(); const go2 = p.getByLabel(ws === "weiz" ? "내 예상질문 연습" : "내 과제 및 예상질문 연습").getByRole("button", { name: "연습하기" }); await go2.nth(0).click(); await p.getByLabel("내 답").fill("학생이 저장한 가상 답");
    const h = await hold(p, "stuIqSave"); await p.getByRole("button", { name: "답 저장" }).click(); await p.getByRole("dialog", { name: "답 저장" }).getByRole("button", { name: "저장", exact: true }).click(); await expect.poll(h.sent).toBe(1);
    await p.getByRole("button", { name: "← 닫기" }).click(); const q = p.getByRole("dialog", { name: "창 닫기" }); if (await q.isVisible().catch(() => false)) await q.getByRole("button", { name: "닫기", exact: true }).last().click();
    await expect(go2.first()).toBeVisible(); h.free(); await late(p); await shot(p, `${ws}_203_닫은뒤`);
    await expect(toasts(p)).toContainText("저장했습니다"); await expect(p.locator("body")).not.toContainText("답 저장 실패");
    await go2.nth(0).click(); await expect(p.getByLabel("내 답")).toHaveValue("학생이 저장한 가상 답");
  });
}

test("작업공간 A 두 학교에 지원한 학생을 새로 읽는 중에 [과학고 자소서] 목록에서 누름: 앞에 보던 영재학교가 아니라 과학고로 열림", async ({ page: p }) => {
  const G = "가상자소영재학교"; await call("weiz", "admEssaySchoolSave", { school_name: G, school_year: null, include_spaces: true, questions: qs });
  const set = async (gifted_school: string) => { const r = ((await call("weiz", "admList")).rows as J[]).find((x) => x.track_id === tid("weiz", A))!; await call("weiz", "admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: WS.weiz.s, gifted_school }); };
  await set(G);
  try {
    await openAs(p, OWNER, `/${at("weiz", A)}`, 60_000); const tab = (k: string) => p.getByRole("tablist", { name: "자소서 학교" }).getByRole("tab", { name: new RegExp(`^${k}`) }), row = p.locator(".adm-list tbody tr").filter({ hasText: A });
    await tab("영재학교").click(); await expect(tab("영재학교")).toHaveAttribute("aria-selected", "true"); await go(p, "#/weiz/essay"); await expect(p.getByRole("heading", { name: "과학고 자소서" })).toBeVisible();
    const h = await hold(p, "admEssayGet"); await go(p, at("weiz", A)); await expect.poll(h.sent).toBe(1); await go(p, "#/weiz/essay"); await row.locator("td").nth(1).click(); // 아직 읽는 중
    await expect(tab("과학고")).toHaveAttribute("aria-selected", "true"); h.free(); await late(p); await shot(p, "weiz_두학교_과학고로"); await expect(tab("과학고")).toHaveAttribute("aria-selected", "true");
  } finally { await set(""); }
});

// 목록 121번: 저장한 바로 뒤(자소서가 새로 오기 전) 같은 첨삭을 다시 엶
for (const ws of BOTH) test(`${WS[ws].name} 첨삭을 고쳐 저장한 바로 뒤 다시 [고치기]: 방금 저장한 메모로 열리고 이어 저장됨`, async ({ page: p }) => {
  await db`delete from admission.annotations`; await call(ws, "admAnnotSave", { track_id: tid(ws, A), school: WS[ws].s, label: Q, quote: "가상 표시할", occurrence: 0, color: "red", memo: "처음 가상 메모", req: crypto.randomUUID() });
  await openEssay(p, ws, A); const d = p.getByRole("dialog", { name: "첨삭 고치기" }), fix = p.locator(".ps-alist").getByRole("button", { name: "고치기", exact: true }), memo = d.locator("textarea"), put = () => d.getByRole("button", { name: "저장", exact: true }).click();
  await p.getByRole("tab", { name: /^문장 표시/ }).click(); await fix.click(); await memo.fill("방금 고친 가상 메모"); const h = await holdNext(p, "admEssayGet"); await put(); await expect(d).toHaveCount(0); await expect.poll(h.held).toBe(true);
  await fix.click(); await shot(p, `${ws}_121_첨삭_다시_열기`); await expect.soft(memo).toHaveValue("방금 고친 가상 메모"); await memo.fill("두 번째 고친 가상 메모"); await put(); await expect(d, "내 앞 저장을 다른 분 것으로 막지 않음").toHaveCount(0); h.free();
  expect((await db`select memo from admission.annotations where track_id = ${tid(ws, A)}`).map((x) => x.memo)).toEqual(["두 번째 고친 가상 메모"]);
});
