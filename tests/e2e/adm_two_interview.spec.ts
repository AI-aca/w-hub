// 입시 › 면접을 두 길로 걸음(검수 표 167 ~ 182줄): ① 지원학교로 거른 채 [질문 만들기] = 누른 그 학생 것만 ② 답이 오기 전에 다음 일을 함 —
//   늦은 답을 붙잡아 둔 채 다른 학생 · 다른 학년도 · 다른 작업공간으로 옮겨도, 늦은 답이 지금 보는 것을 바꾸지 않는다. 진짜 시험 서버에 저장하고 DB 로 확인한다. AI 만 가짜 응답. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_two_interview");
const A = "가상면접갑", B = "가상면접을", C = "가상면접병", Q1 = "📝 Q1. [가상 대분류 - 가상 중분류 1] 가상 소제목 1", ANS = "가상 답입니다. 가상 표시할 문장입니다.";
const WS = { weiz: { name: "작업공간 A", s1: "가상면과학고", s2: "가상둘과학고" }, yonsei: { name: "작업공간 B", s1: "가상면외고", s2: "가상둘외고" } } as const;
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[], other = (ws: Ws): Ws => (ws === "weiz" ? "yonsei" : "weiz");
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

let tk = "";
const call = (ws: Ws, a: string, b: J = {}) => apiCall(S.rq, a, b, tk, ws);
test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  await db`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`;
  const rq = S.rq = await rqNew.newContext(); tk = await token(rq, OWNER, "원장");
  for (const ws of BOTH) {
    for (const k of ["iq_ps", "iq_record"]) await db`insert into ai.prompts (workspace_id, area, key, version, content) values (${ws}, 'admission', ${k}, 1000, ${`가상 지시문 ${ws} ${k}`})`;
    for (const s of [WS[ws].s1, WS[ws].s2]) await call(ws, "admEssaySchoolSave", { school_name: s, school_year: null, include_spaces: true, questions: [{ label: "가상 문항", content: "가상 내용", limit_chars: 800, details: [] }] });
    for (const [k, n] of [A, B, C].entries()) {
      const id = S[`${ws} ${n}`] = (await call(ws, "studentSave", { name: n, school_name: "가상중학교" })).id;
      await call(ws, "studentTrackSave", { student_id: id, school_year: 2028 });
      const r = ((await call(ws, "admList")).rows as J[]).find((x) => x.student_id === id)!, t = S[`${ws} ${n} 등록`] = r.track_id, sch = k === 2 ? WS[ws].s2 : WS[ws].s1;
      await call(ws, "admProfileSave", { track_id: t, ver: r.ver, track_ver: r.track_ver, target_school: sch });
      await db`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${t}, ${sch}, '가상 문항', '가상 자소서 글', '학생')`;
      await db`update admission.profiles set essay_status = '최종제출' where track_id = ${t}`; // 자소서로 만든 질문은 최종 제출 뒤에만 다시 만든다
    }
  }
  for (const y of [2028, 2029]) for (const [k, q] of [["전체", `가상 공통 ${y}`], [WS.yonsei.s1, `가상 학교 ${y}`]]) await db`insert into admission.common_interview_questions (workspace_id, school_year, school_name, question, sort_order) values ('yonsei', ${y}, ${k}, ${q}, 1)`;
});
const qs = (n: string) => [1, 2].map((i) => ({ qNum: String(i), mainCategory: "가상 대분류", subCategory: `가상 중분류 ${i}`, subTitle: `가상 소제목 ${i}`, mainQuestion: `${n}에게 묻는 가상 질문 ${i}`, intention: "가상 의도", tailQuestions: ["가상 꼬리"] }));
/** 갑 · 을에게 질문 묶음과 답(이름이 든 글) */
test.beforeEach(async () => {
  await db`delete from admission.interview_annotations`; await db`delete from admission.interview_answers`; await db`delete from admission.interviews`;
  for (const ws of BOTH) for (const n of [A, B]) {
    await db`insert into admission.interviews (track_id, kind, questions_json, base_version, model, created_by) values (${S[`${ws} ${n} 등록`]}, 'ps', ${db.json(qs(n) as never)}, '자소서 최신버전', 'test-model', ${OWNER})`;
    await db`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${S[`${ws} ${n} 등록`]}, 'ps', ${Q1}, ${`${n} ${ANS}`})`;
  }
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const go = (page: Page, h: string) => page.evaluate((x) => { location.hash = x; }, h), at = (ws: Ws, n: string) => `#/${ws}/interview/${S[`${ws} ${n}`]}/${S[`${ws} ${n} 등록`]}`;
const head = (p: Page) => p.locator(".head h1, .head h2").first(), toasts = (p: Page) => p.locator("#toasts"), late = (p: Page) => p.waitForTimeout(1200);
const openKid = async (page: Page, ws: Ws, n: string) => { await go(page, at(ws, n)); await expect(head(page)).toContainText(n); await expect(page.locator(".iq-list")).toBeVisible(); };
async function hold(page: Page, action: string, pred: (b: J) => boolean = () => true, fake?: (b: J) => J) {
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; }), got: J[] = [];
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null; if (b?.action !== action) return r.fallback();
    got.push(b); if (n || !pred(b)) return fake ? r.fulfill({ json: fake(b) }) : r.fallback();
    n++; if (fake) { await gate; return r.fulfill({ json: fake(b) }); }
    const res = await r.fetch(); await gate; return r.fulfill({ response: res });
  });
  return { free: () => free(), sent: () => n, got };
}
const count = async (ws: Ws, n: string, t: "interviews" | "interview_annotations") => (await db`select count(*)::int as n from admission.${db(t)} where track_id = ${S[`${ws} ${n} 등록`]}`)[0].n as number;

for (const ws of BOTH) {
  const W = WS[ws];

  test(`${W.name} 169 [질문과 답 삭제] 답이 오기 전에 다른 학생을 엶: 누른 학생 것만 지우고, 보던 학생의 화면 · 고른 질문은 그대로`, async ({ page }) => {
    await openAs(page, OWNER, `/${at(ws, A)}`, 60_000); await expect(page.locator(".iq-list")).toBeVisible();
    const h = await hold(page, "admIqReset"); await page.locator("[data-act=iq-reset]").click(); await page.getByRole("dialog").getByRole("button", { name: "삭제", exact: true }).click(); await expect.poll(h.sent).toBe(1);
    await openKid(page, ws, B); await page.locator(".iq-item").nth(1).click(); await expect(page.locator(".iq-item").nth(1)).toHaveAttribute("aria-pressed", "true");
    const reads = await hold(page, "admIqGet", () => false); h.free(); await expect(toasts(page)).toContainText("삭제했습니다"); await late(page); await shot(page, `${ws}_169_다른학생`);
    expect(reads.got.filter((b) => b.track_id === S[`${ws} ${A} 등록`]).length, "을을 보는 동안 갑을 다시 부르지 않음").toBe(0);
    await expect(head(page)).toContainText(B); await expect(page.locator(".iq-item").nth(1), "고른 질문 그대로").toHaveAttribute("aria-pressed", "true", { timeout: 2000 });
    expect([await count(ws, A, "interviews"), await count(ws, B, "interviews")]).toEqual([0, 1]);
  });

  test(`${W.name} 170 첨삭 지우기 답이 오기 전에 다른 학생을 엶: 그 학생의 첨삭은 그대로`, async ({ page }) => {
    for (const n of [A, B]) await call(ws, "admIqAnnotSave", { track_id: S[`${ws} ${n} 등록`], kind: "ps", basis: ((await call(ws, "admIqGet", { track_id: S[`${ws} ${n} 등록`] })).sets as J[])[0].basis ?? "", question_title: Q1, quote: "가상 표시할 문장", occurrence: 0, color: "red", memo: `${n} 메모` });
    await openAs(page, OWNER, `/${at(ws, A)}`, 60_000); const notes = page.getByLabel("첨삭 메모", { exact: true }); await expect(notes).toContainText(`${A} 메모`);
    const h = await hold(page, "admIqAnnotDelete"); await notes.getByRole("button", { name: "삭제" }).click(); await page.getByRole("dialog").getByRole("button", { name: "삭제", exact: true }).click(); await expect.poll(h.sent).toBe(1);
    await openKid(page, ws, B); await expect(notes).toContainText(`${B} 메모`); h.free(); await late(page); await expect(notes).toContainText(`${B} 메모`); await shot(page, `${ws}_170_다른학생`);
    expect([await count(ws, A, "interview_annotations"), await count(ws, B, "interview_annotations")]).toEqual([0, 1]);
  });

  test(`${W.name} 170 첨삭 고치기를 저장하는 사이 다른 학생으로 나가려 함: 누른 학생의 첨삭만 바뀜`, async ({ page }) => {
    for (const n of [A, B]) await call(ws, "admIqAnnotSave", { track_id: S[`${ws} ${n} 등록`], kind: "ps", basis: ((await call(ws, "admIqGet", { track_id: S[`${ws} ${n} 등록`] })).sets as J[])[0].basis ?? "", question_title: Q1, quote: "가상 표시할 문장", occurrence: 0, color: "red", memo: `${n} 메모` });
    await openAs(page, OWNER, `/${at(ws, A)}`, 60_000); const notes = page.getByLabel("첨삭 메모", { exact: true });
    const h = await hold(page, "admIqAnnotSave"); await notes.getByRole("button", { name: "고치기" }).click(); await page.getByRole("dialog").locator("textarea").fill("가상 고친 메모"); await page.getByRole("dialog").getByRole("button", { name: "저장", exact: true }).click(); await expect.poll(h.sent).toBe(1);
    await go(page, at(ws, B)); await late(page); await shot(page, `${ws}_170_저장중_옮김`); h.free(); await late(page);
    const m = async (n: string) => (await db`select memo from admission.interview_annotations where track_id = ${S[`${ws} ${n} 등록`]}`).map((x) => x.memo); expect([await m(A), await m(B)]).toEqual([["가상 고친 메모"], [`${B} 메모`]]);
  });

  test(`${W.name} 172 [학생 링크 복사] 답이 오기 전에 다른 학생의 링크를 복사: 마지막에 누른 학생의 링크`, async ({ page }) => {
    await page.addInitScript(() => { const w = window as unknown as { __c: string[] }; w.__c = []; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__c.push(t); return Promise.resolve(); } } }); });
    const copied = () => page.evaluate(() => (window as unknown as { __c: string[] }).__c);
    await openAs(page, OWNER, `/${at(ws, A)}`, 60_000); const b = page.locator("[data-act=adm-link-copy]"), h = await hold(page, "admLink", (x) => x.track_id === S[`${ws} ${A} 등록`]); await b.click(); await expect.poll(h.sent).toBe(1);
    await openKid(page, ws, B); await b.click(); await expect.poll(copied).toHaveLength(1); h.free(); await late(page);
    expect((await copied()).at(-1), "복사되어 있는 것은 을의 링크").toContain((await call(ws, "admLink", { track_id: S[`${ws} ${B} 등록`] })).token);
  });

  test(`${W.name} 167 목록의 답이 오기 전에 작업공간을 옮김: 옮긴 작업공간의 학생`, async ({ page }) => {
    const to = other(ws); await openAs(page, OWNER, `/#/${ws}/home`, 60_000);
    const h = await hold(page, "admIqList", (b) => b.ws === ws); await go(page, `#/${ws}/interview`); await expect.poll(h.sent).toBe(1);
    await go(page, `#/${to}/interview`); const tb = page.locator(".adm-list tbody"); await expect(tb).toContainText(A); h.free(); await late(page);
    await expect(tb.getByRole("row", { name: new RegExp(A) }).first()).toContainText(WS[to].s1); expect(await tb.innerText()).not.toContain(W.s1);
  });

  test(`${W.name} 174 모의면접 칸에 학생을 넣는 답이 오기 전에 작업공간을 옮김: 돌아오면 이 작업공간의 일정`, async ({ page }) => {
    await days(); const to = other(ws), kind = ws === "weiz" ? "?kind=sci" : "";
    await openAs(page, OWNER, `/#/${ws}/interview/mock${kind}`, 60_000); const day = page.locator(".content .card[aria-label$=' 모의면접']"); await expect(day).toHaveCount(1);
    const h = await hold(page, "admMockSlotSave"); await day.getByLabel(new RegExp(` 09:00 ${ws === "weiz" ? "가상면접관가" : "가상면접관나"} 학생$`)).selectOption(S[`${ws} ${A}`] as string); await expect.poll(h.sent).toBe(1);
    await go(page, `#/${to}/home`); await late(page); h.free(); await late(page); await go(page, `#/${ws}/interview/mock${kind}`); await expect(day.first()).toBeVisible(); await late(page); await shot(page, `${ws}_174_돌아온뒤`);
    const t = await page.locator(".content").innerText(); expect(t, "이 작업공간의 면접관").toContain(ws === "weiz" ? "가상면접관가" : "가상면접관나"); expect(t, "옮겼던 작업공간의 면접관은 안 보임").not.toContain(ws === "weiz" ? "가상면접관나" : "가상면접관가");
    expect((await db`select d.workspace_id as w from admission.mock_interview_slots s join admission.mock_interview_days d on d.id = s.day_id`)[0]?.w).toBe(ws);
  });

  test(`${W.name} 173 · 175 날짜를 지우는 답이 오기 전에 학년도를 바꿈: 고른 학년도의 일정이 보임`, async ({ page }) => {
    await days(); const kind = ws === "weiz" ? "kind=sci&" : "";
    await openAs(page, OWNER, `/#/${ws}/interview/mock?${kind}y=2028`, 60_000); const day = page.locator(".content .card[aria-label$=' 모의면접']"); await expect(day).toHaveCount(1);
    const h = await hold(page, "admMockDayDelete"); await day.locator("[data-act=mock-day-edit]").click(); await page.locator("[data-act=mock-day-delete]").click(); await page.getByRole("dialog").getByRole("button", { name: /삭제/ }).last().click(); await expect.poll(h.sent).toBe(1);
    await go(page, `#/${ws}/interview/mock?${kind}y=2029`); await late(page); h.free(); await late(page); await shot(page, `${ws}_175_다른학년도`);
    await expect(page.getByLabel("입시 학년도", { exact: true })).toHaveValue("2029"); await expect(day, "2029 에는 날짜 하나").toHaveCount(1);
    expect((await db`select school_year::int as y from admission.mock_interview_days where workspace_id = ${ws}`).map((x) => x.y)).toEqual([2029]);
  });

  test(`${W.name} 176 실제 면접일을 저장하는 답이 오기 전에 학년도를 바꿈: 고른 학년도에는 그 날짜가 없음`, async ({ page }) => {
    await days(); await db`delete from admission.mock_interview_schools`; const kind = ws === "weiz" ? "kind=sci&" : "", iv = page.getByLabel(`${W.s1} 실제 면접일`, { exact: true });
    await openAs(page, OWNER, `/#/${ws}/interview/mock?${kind}y=2028`, 60_000); await expect(iv).toBeVisible();
    const h = await hold(page, "admMockSchoolSave"); await iv.fill("2027-10-20"); await page.getByRole("button", { name: `${W.s1} 면접일 저장` }).click(); await expect.poll(h.sent).toBe(1);
    await go(page, `#/${ws}/interview/mock?${kind}y=2029`); await late(page); h.free(); await late(page);
    if (await iv.count()) await expect(iv, "2029 의 칸은 비어 있음").toHaveValue(""); expect((await db`select school_year::int as y from admission.mock_interview_schools where workspace_id = ${ws}`).map((x) => x.y)).toEqual([2028]);
  });

  test(`${W.name} 182 지시문 저장 답이 오기 전에 작업공간을 옮김: 누른 작업공간의 지시문만 바뀌고, 돌아오면 그 글`, async ({ page }) => {
    const to = other(ws); await openAs(page, OWNER, `/#/${ws}/interview/settings`, 60_000); if (ws === "yonsei") await page.getByRole("tab", { name: "예상질문 지시문" }).click();
    const t = page.getByRole("table", { name: "AI 지시문 목록" }); await t.getByRole("button", { name: /고치기$/ }).first().click(); const d = page.getByRole("dialog").first(); await d.getByLabel("지시문 내용").fill(`가상 고친 지시문 ${ws}`);
    const h = await hold(page, "admPromptSave"); await d.getByRole("button", { name: "저장", exact: true }).click(); await page.getByRole("dialog", { name: "지시문 저장" }).getByRole("button", { name: /저장|확인/ }).last().click(); await expect.poll(h.sent).toBe(1);
    await go(page, `#/${to}/home`); await late(page); h.free(); await late(page); await go(page, `#/${to}/interview/settings`); await late(page); await shot(page, `${ws}_182_옮긴뒤`);
    const v = await db`select workspace_id as w from ai.prompts where version > 1000 and key in ('iq_ps', 'iq_record')`; expect(v.map((x) => x.w)).toEqual([ws]); await db`delete from ai.prompts where version > 1000 and key in ('iq_ps', 'iq_record')`;
  });

  test(`${W.name} 182 지시문 [고치기]를 잇달아 엶(앞 답이 늦음): 나중에 연 지시문의 글이고, 저장도 그 지시문에만`, async ({ page }) => {
    await openAs(page, OWNER, `/#/${ws}/interview/settings`, 60_000); if (ws === "yonsei") await page.getByRole("tab", { name: "예상질문 지시문" }).click();
    const fix = page.getByRole("table", { name: "AI 지시문 목록" }).getByRole("button", { name: /고치기$/ }), d = page.getByRole("dialog"), h = await hold(page, "admPromptGet"); await expect(fix.nth(1)).toBeVisible(); await fix.nth(0).click(); await expect.poll(h.sent).toBe(1);
    await page.keyboard.press("Escape"); await expect(d).toHaveCount(0); await fix.nth(1).click(); await expect.poll(() => h.got.length).toBe(2); const key = h.got[1].key as string, text = d.getByLabel("지시문 내용"); await expect(text).toHaveValue(`가상 지시문 ${ws} ${key}`); await text.fill(`가상 둘째에 쓰던 글 ${ws}`);
    h.free(); await late(page); await shot(page, `${ws}_182_잇달아`); expect(h.got[0].key).not.toBe(key); await expect(text).toHaveValue(`가상 둘째에 쓰던 글 ${ws}`);
    await d.first().getByRole("button", { name: "저장", exact: true }).click(); await page.getByRole("dialog", { name: "지시문 저장" }).getByRole("button", { name: /저장|확인/ }).last().click();
    await expect.poll(async () => (await db`select workspace_id as w, key from ai.prompts where version > 1000 and key in ('iq_ps', 'iq_record')`).map((x) => [x.w, x.key])).toEqual([[ws, key]]); await db`delete from ai.prompts where version > 1000 and key in ('iq_ps', 'iq_record')`;
  });

  test(`${W.name} 169 질문 [다시 만들기] 답이 오기 전에 다른 학생을 엶: 옮긴 학생에게 '만드는 중'이 없고, 그 학생 번호로 묻지 않음`, async ({ page }) => {
    await openAs(page, OWNER, `/${at(ws, A)}`, 60_000); await expect(page.locator(".iq-list")).toBeVisible();
    const h = await hold(page, "admIqAi", () => true, () => ({ ok: true, job_id: "00000000-0000-4000-8000-000000000009" })), j = await hold(page, "admIqAiJob", () => false, () => ({ ok: true, job: { id: "x", status: "running", message: "가상 진행 중", error: null } }));
    await page.locator(".head").getByRole("button", { name: "다시 만들기", exact: true }).click(); await page.getByRole("dialog").getByRole("button", { name: "다시 만들기" }).click(); await expect.poll(h.sent).toBe(1);
    await openKid(page, ws, B); h.free(); await page.waitForTimeout(3500); await shot(page, `${ws}_169_만들기`); await expect(page.locator("main, .content").first()).not.toContainText(/만드는 중|가상 진행 중/, { timeout: 1500 });
    expect(j.got.filter((b) => b.track_id === S[`${ws} ${B} 등록`])).toHaveLength(0); await expect(page.locator(".head").getByRole("button", { name: "다시 만들기", exact: true })).toBeEnabled();
  });

  test(`${W.name} 171 [인쇄]한 채 다른 학생을 엶: 종이는 누른 학생의 질문과 답`, async ({ page }) => {
    await openAs(page, OWNER, `/${at(ws, A)}`, 60_000); await expect(page.locator(".iq-list")).toBeVisible(); await page.evaluate(() => { window.print = () => {}; }); await page.locator(".head").getByRole("button", { name: "인쇄", exact: true }).click();
    const paper = page.locator("#paper-print"); await expect(paper).toContainText(`${A}에게 묻는 가상 질문 1`); await openKid(page, ws, B); await late(page); const t = (await paper.count()) ? await paper.innerText() : ""; expect(t).not.toContain(`${B}에게`); if (t) expect(t).toContain(`${A} ${ANS}`);
    await page.evaluate(() => dispatchEvent(new Event("afterprint"))); await expect(paper).toHaveCount(0); await page.locator(".head").getByRole("button", { name: "인쇄", exact: true }).click(); await expect(paper).toContainText(`${B}에게 묻는 가상 질문 1`); expect(await paper.innerText()).not.toContain(`${A}에게`);
  });
}
/** 작업공간마다 2028 · 2029 학년도에 모의면접 날짜 하나씩(면접관 이름으로 작업공간을 가림) */
async function days(): Promise<void> {
  await db`delete from admission.mock_interview_slots`; await db`delete from admission.mock_interview_days`;
  for (const ws of BOTH) for (const y of [2028, 2029]) await call(ws, "admMockDaySave", { school_year: y, ...(ws === "weiz" ? { kind: "sci" } : {}), day_date: `${y - 1}-07-20`, category: "", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: [ws === "weiz" ? "가상면접관가" : "가상면접관나"] });
}

test("작업공간 B 168 지원학교로 거른 채 목록의 [질문 만들기]: 보이는 그 학생 것만 보냄", async ({ page }) => {
  await db`delete from admission.interview_answers`; await db`delete from admission.interviews`;
  await openAs(page, OWNER, "/#/yonsei/interview", 60_000); await page.getByLabel("지원학교", { exact: true }).selectOption({ label: WS.yonsei.s2 }); const tr = page.locator(".adm-list tbody tr"); await expect(tr).toHaveCount(1); await expect(tr).toContainText(C);
  const ai = await hold(page, "admIqAi", () => false, () => ({ ok: true, job_id: "00000000-0000-4000-8000-000000000777" })); await hold(page, "admIqAiJob", () => false, (b) => ({ ok: true, job: { id: b.job_id, status: "done", message: "", error: null, count: 3 } }));
  await tr.locator("[data-act=iq-make][data-kind=ps]").first().click(); await shot(page, "yonsei_168_물음"); await expect(page.getByRole("dialog")).toContainText(C); await page.getByRole("dialog").getByRole("button", { name: "만들기", exact: true }).click();
  await expect.poll(() => ai.got.length).toBe(1); expect(ai.got[0].track_id).toBe(S[`yonsei ${C} 등록`]); await expect(tr).toHaveCount(1);
});
test("작업공간 B 178 공통과제 답이 오기 전에 다른 학생을 엶: 그 학생의 답", async ({ page }) => {
  await db`insert into admission.assignments (workspace_id, school_year, label, content) values ('yonsei', 2028, '가상 과제', '가상 과제 글')`;
  for (const n of [A, B]) await db`insert into admission.assignment_answers (track_id, label, answer) values (${S[`yonsei ${n} 등록`]}, '가상 과제', ${`${n}의 가상 과제 답`})`;
  await openAs(page, OWNER, "/#/yonsei/interview", 60_000); const h = await hold(page, "admAsgAnswers", (b) => b.track_id === S[`yonsei ${A} 등록`]); await openKid(page, "yonsei", A); await expect.poll(h.sent).toBe(1);
  await openKid(page, "yonsei", B); const c = page.locator("details.card").first(); await c.locator("summary").click(); await expect(c).toContainText(`${B}의 가상 과제 답`); h.free(); await late(page); await expect(c).toContainText(`${B}의 가상 과제 답`); await expect(c).not.toContainText(`${A}의`);
});
test("작업공간 B 180 공통면접질문 창에서 학년도를 잇달아 바꿈(앞 답이 늦음): 나중에 고른 학년도의 질문", async ({ page }) => {
  await openAs(page, OWNER, "/#/yonsei/interview", 60_000); await page.getByRole("button", { name: /공통면접질문/ }).first().click(); const d = page.getByRole("dialog", { name: "공통면접질문" }); await expect(d).toContainText("가상 공통 2028");
  const h = await hold(page, "admCiqGet", (b) => b.school_year === 2029), sel = d.locator("select").first(); await sel.selectOption("2029"); await expect.poll(h.sent).toBe(1); await sel.selectOption("2028"); await expect(d).toContainText("가상 공통 2028"); h.free(); await late(page);
  await expect(d).toContainText("가상 공통 2028"); await expect(d).not.toContainText("가상 공통 2029");
});
test("작업공간 B 공통면접질문 설정에서 저장하는 사이 학년도를 바꿈: 고른 학년도의 질문", async ({ page }) => {
  const id = (await call("yonsei", "studentSave", { name: "가상면접정", school_name: "가상중학교" })).id; await call("yonsei", "studentTrackSave", { student_id: id, school_year: 2029 }); // 고를 수 있는 학년도는 학생이 있는 해뿐
  await openAs(page, OWNER, "/#/yonsei/interview/settings", 60_000); await page.getByRole("tab", { name: "공통면접질문" }).click(); const y = page.getByLabel("공통면접질문 학년도", { exact: true }); await y.selectOption("2028"); const q = page.locator(".content textarea").first(); await expect(q).toHaveValue("가상 공통 2028"); await q.fill("가상 공통 2028 고침");
  const h = await hold(page, "admCiqSave"); await page.locator(".content, .head").getByRole("button", { name: "저장", exact: true }).first().click(); await page.getByRole("dialog", { name: "질문 삭제" }).getByRole("button", { name: "저장", exact: true }).click(); await expect.poll(h.sent).toBe(1);
  const g = await hold(page, "admCiqGet", (b) => b.school_year === 2029); await y.selectOption("2029"); await page.getByRole("dialog", { name: "다른 목록 열기" }).getByRole("button", { name: "확인", exact: true }).click(); await expect.poll(g.sent).toBe(1);
  h.free(); await expect(toasts(page)).toContainText("저장했습니다"); await expect(toasts(page), "더 고친 것이 없음").not.toContainText("저장 전"); g.free(); await late(page); await shot(page, "yonsei_ciq_저장중_학년도"); await expect(page.locator(".content")).not.toContainText("저장 전");
  await expect(y).toHaveValue("2029"); await expect(q).toHaveValue("가상 공통 2029"); expect((await db`select question as q from admission.common_interview_questions where school_year = 2028 and school_name = '전체'`).map((x) => x.q)).toEqual(["가상 공통 2028 고침"]);
});
