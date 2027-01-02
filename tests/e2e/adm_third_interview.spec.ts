// 입시 › 면접을(를) 셋째 길로 걸음(목록 94번): 화면을 열어 둔 사이 다른 선생님(또는 학생)이 줄을 넣거나 빼거나 같은 줄을 고친 뒤, 이어 치거나 누름.
//   값이 누른 그 줄에 들어가는지 · 다른 분 값을 말없이 덮지 않는지 · 까닭을 알리는지를 화면과 DB 로 본다. '다른 분'은 서버에 바로 보낸 저장이다. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { prepare, resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_third_interview");
const A = "가상면접갑", B = "가상면접을", C = "가상면접병", Q1 = "📝 Q1. [가상 대분류 - 가상 중분류 1] 가상 소제목 1", ANS = "가상 답입니다. 가상 표시할 문장입니다.";
const WS = { weiz: { name: "작업공간 A", s1: "가상면과학고", s2: "가상둘과학고" }, yonsei: { name: "작업공간 B", s1: "가상면외고", s2: "가상둘외고" } } as const;
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[];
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

/** 날짜 카드(이름으로 찾음 — 카드 글로 찾으면 고르기 칸에 적힌 '이미 잡힌 일정'의 날짜가 걸림) */
const day = (p: Page, d = "") => p.locator(`.content .card${d && `[aria-label^="${d}"]`}[aria-label$=" 모의면접"]`), slots = async () => (await db`select to_char(d.day_date, 'MM-DD') as d, s.slot_time as t, s.student_id::text as s from admission.mock_interview_slots s join admission.mock_interview_days d on d.id = s.day_id order by 1, 2`).map((x) => [x.d, x.t, x.s]);
const mock = (ws: Ws) => `/#/${ws}/interview/mock?${ws === "weiz" ? "kind=sci&" : ""}y=2028`, iv = (ws: Ws) => (ws === "weiz" ? "가상면접관가" : "가상면접관나");
const dayOf = async (ws: Ws) => (await db`select id::int as id, ver from admission.mock_interview_days where workspace_id = ${ws} and school_year = 2028 order by day_date limit 1`)[0], assign = async (ws: Ws, n: string, slot_time = "09:00") => call(ws, "admMockSlotSave", { day_id: (await dayOf(ws)).id, slot_time, interviewer: iv(ws), slot_id: "", ver: 0, student_id: S[`${ws} ${n}`] });
const notes = (p: Page) => p.getByLabel("첨삭 메모", { exact: true });

for (const ws of BOTH) {
  const W = WS[ws], sid = (n: string) => S[`${ws} ${n}`] as string, cell = (p: Page, d: string, t: string) => day(p, d).getByLabel(new RegExp(` ${t} ${iv(ws)} 학생$`));

  test(`${W.name} 모의면접: 다른 분이 먼저 학생을 넣은 칸에 내가 다른 학생을 고름: 덮지 않고 알리고, 칸은 다른 분이 넣은 학생`, async ({ page: p }) => {
    await days(); await openAs(p, OWNER, mock(ws), 60_000); await expect(cell(p, "", "09:00")).toHaveValue(""); await assign(ws, B); await cell(p, "", "09:00").selectOption(sid(A)); await expect(toasts(p)).toContainText(/다른 분|먼저|그사이/); await late(p); await shot(p, `${ws}_1_칸_먼저`);
    expect(await slots()).toEqual([["07-20", "09:00", sid(B)]]); await expect(cell(p, "", "09:00")).toHaveValue(sid(B));
  });

  test(`${W.name} 모의면접: 앞 날짜가 끼어든 뒤 이어 배정함: 누른 날짜의 칸에`, async ({ page: p }) => {
    await days(); await openAs(p, OWNER, mock(ws), 60_000); await expect(day(p)).toHaveCount(1); const d = await dayOf(ws);
    await call(ws, "admMockDaySave", { school_year: 2028, ...(ws === "weiz" ? { kind: "sci" } : {}), day_date: "2027-07-10", category: "", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: [iv(ws)] });
    await cell(p, "", "09:00").selectOption(sid(A)); await expect(day(p)).toHaveCount(2); await shot(p, `${ws}_2_날짜_끼어듦`); await cell(p, "7/20", "09:30").selectOption(sid(B)); await late(p);
    expect(await slots()).toEqual([["07-20", "09:00", sid(A)], ["07-20", "09:30", sid(B)]]); expect((await dayOf(ws)).id).not.toBe(d.id);
  });

  test(`${W.name} 모의면접: 날짜를 지우려는 사이 다른 분이 학생을 넣음: 그대로 지우지 않고 다시 물음`, async ({ page: p }) => {
    await days(); await openAs(p, OWNER, mock(ws), 60_000); await day(p).locator("[data-act=mock-day-edit]").click(); await assign(ws, B); await p.locator("[data-act=mock-day-delete]").click(); const q = p.getByRole("dialog", { name: "모의면접 날짜 삭제" }); await expect(q).toBeVisible(); await q.getByRole("button", { name: /삭제/ }).last().click(); await expect(q).toContainText("그사이 다른 분이 잡힌 학생을"); await shot(p, `${ws}_3_날짜삭제`);
    expect(await slots()).toEqual([["07-20", "09:00", sid(B)]]); await q.getByRole("button", { name: "취소" }).click(); await late(p); expect(await slots()).toHaveLength(1);
  });

  test(`${W.name} 모의면접: 실제 면접일을 다른 분이 먼저 넣음 → 내가 다른 날을 넣음: 덮지 않고 알림`, async ({ page: p }) => {
    await days(); await db`delete from admission.mock_interview_schools`; await openAs(p, OWNER, mock(ws), 60_000); const f = p.getByLabel(`${W.s1} 실제 면접일`, { exact: true }); await expect(f).toBeVisible(); await call(ws, "admMockSchoolSave", { school_year: 2028, school_name: W.s1, actual_date: "10/18", ver: 0 });
    await f.fill("2027-10-20"); await p.getByRole("button", { name: `${W.s1} 면접일 저장` }).click(); await expect(toasts(p)).toContainText(/다른 분|먼저|그사이/); await late(p); await shot(p, `${ws}_4_면접일`); expect((await db`select school_name as n, actual_date as d from admission.mock_interview_schools`).map((x) => [x.n, x.d])).toEqual([[W.s1, "10/18"]]); await expect(f).toHaveValue("2027-10-18");
  });

  test(`${W.name} 예상질문: 지우려는 사이 학생이 답을 더 씀: 그대로 지우지 않고 다시 물음`, async ({ page: p }) => {
    await openAs(p, OWNER, `/${at(ws, A)}`, 60_000); await expect(p.locator(".iq-list")).toBeVisible(); await db`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${S[`${ws} ${A} 등록`]}, 'ps', ${Q1.replace("Q1", "Q2").replace("중분류 1", "중분류 2").replace("소제목 1", "소제목 2")}, '그사이 쓴 가상 답')`;
    await p.locator("[data-act=iq-reset]").click(); await p.getByRole("dialog").getByRole("button", { name: "삭제", exact: true }).click(); await late(p); await shot(p, `${ws}_5_질문삭제`); expect(Number((await db`select count(*)::int as n from admission.interview_answers where track_id = ${S[`${ws} ${A} 등록`]}`)[0].n), "답 둘이 그대로").toBe(2); await expect(p.getByRole("dialog")).toContainText(/그사이|늘|2/);
  });

  test(`${W.name} 예상질문 답의 첨삭을 다른 분이 먼저 고침 · 앞에 첨삭이 끼어듦: 덮지 않고, 누른 그 첨삭만`, async ({ page: p }) => {
    const t = S[`${ws} ${A} 등록`], basis = ((await call(ws, "admIqGet", { track_id: t })).sets as J[])[0].basis ?? "", add = (quote: string, memo: string) => call(ws, "admIqAnnotSave", { track_id: t, kind: "ps", basis, question_title: Q1, quote, occurrence: 0, color: "red", memo }), memos = async () => (await db`select memo from admission.interview_annotations where track_id = ${t} order by id`).map((x) => x.memo);
    const a = await add("표시할", "내 첫 가상 메모"); await add("문장입니다", "내 둘째 가상 메모"); await openAs(p, OWNER, `/${at(ws, A)}`, 60_000); const li = (x: string) => notes(p).locator("li").filter({ hasText: x }), d = p.getByRole("dialog"); await li("내 첫").getByRole("button", { name: "고치기" }).click(); await call(ws, "admIqAnnotSave", { track_id: t, id: a.id, ver: a.ver, color: "blue", memo: "다른 분이 고친 가상 메모" });
    await d.locator("textarea").fill("내가 고친 가상 메모"); await d.getByRole("button", { name: "저장", exact: true }).click(); await late(p); await shot(p, `${ws}_6_첨삭`); expect(await memos()).toEqual(["다른 분이 고친 가상 메모", "내 둘째 가상 메모"]); await expect(d).toContainText(/다른|먼저|그사이/); await expect(d.locator("textarea")).toHaveValue("내가 고친 가상 메모");
    await p.reload(); await expect(li("내 둘째")).toHaveCount(1); await add(A, "끼어든 가상 메모"); await li("내 둘째").getByRole("button", { name: "삭제" }).click(); await d.getByRole("button", { name: "삭제", exact: true }).click(); await expect(li("내 둘째")).toHaveCount(0); expect(await memos()).toEqual(["다른 분이 고친 가상 메모", "끼어든 가상 메모"]);
  });

  // 목록 98번: 옛 질문이 보이는 화면에서, 다른 분이 방금 새로 만든 묶음을 모르고 다시 만들거나 지움. AI 는 부르지 않게 누르기 앞에서 열쇠를 뺌
  const renew = async () => { await db`delete from admission.interview_answers`; await db`update admission.interviews set questions_json = ${db.json(qs("방금새로만든") as never)}, created_at = now() where track_id = ${S[`${ws} ${A} 등록`]} and kind = 'ps'`; };
  const now = async () => (await db`select questions_json->0->>'mainQuestion' as q, (select count(*)::int from core.jobs where kind = 'iq_ps') as n from admission.interviews where track_id = ${S[`${ws} ${A} 등록`]} and kind = 'ps'`)[0];
  const sure = (p: Page, t: string) => p.getByRole("dialog").getByRole("button", { name: t, exact: true });
  async function noKey(run: () => Promise<void>) { const k = await db`delete from core.settings where key = 'gemini_key' returning value`; try { await run(); } finally { for (const x of k) await db`insert into core.settings (key, value) values ('gemini_key', ${db.json(x.value as never)})`; } }

  test(`${W.name} 예상질문 [다시 만들기]: 다른 분이 방금 새로 만든 질문을 모르고 누름: 만들지 않고 알리고 새 질문이 보임`, async ({ page: p }) => {
    await openAs(p, OWNER, `/${at(ws, A)}`, 60_000); await expect(p.locator(".iq-grid")).toContainText(`${A}에게`); await renew();
    await noKey(async () => { await p.getByRole("button", { name: "다시 만들기", exact: true }).click(); await sure(p, "다시 만들기").click(); await late(p); });
    await shot(p, `${ws}_7_다시만들기`); await expect(toasts(p)).toContainText(/다른 분/); await expect(p.locator(".iq-grid")).toContainText("방금새로만든에게"); expect(await now()).toEqual({ q: "방금새로만든에게 묻는 가상 질문 1", n: 0 });
  });

  test(`${W.name} 예상질문 [삭제]: 다른 분이 방금 새로 만든 질문을 모르고 누름: 지우지 않고 알리고 새 질문이 보임`, async ({ page: p }) => {
    await openAs(p, OWNER, `/${at(ws, A)}`, 60_000); await expect(p.locator(".iq-grid")).toContainText(`${A}에게`); await renew();
    await p.locator("[data-act=iq-reset]").click(); await sure(p, "삭제").click(); await late(p); await shot(p, `${ws}_8_삭제`);
    expect((await now())?.q, "방금 만든 질문이 남음").toBe("방금새로만든에게 묻는 가상 질문 1"); await expect(toasts(p)).toContainText(/다른 분/); await expect(p.locator(".iq-grid")).toContainText("방금새로만든에게");
  });
}

test("작업공간 A 예상질문 목록의 [다시 만들기]: 다른 분이 방금 새로 만든 질문을 모르고 누름: 만들지 않고 알림", async ({ page: p }) => {
  await db`delete from admission.interview_answers`; await openAs(p, OWNER, "/#/weiz/interview/ps?kind=sci&y=2028", 60_000); const r = p.locator("tbody tr").filter({ hasText: A }).first(); await expect(r.locator('[data-act="iq-redo"]')).toBeVisible();
  const t = S[`weiz ${A} 등록`]; await db`update admission.interviews set questions_json = ${db.json(qs("방금새로만든") as never)}, created_at = now() where track_id = ${t} and kind = 'ps'`;
  const k = await db`delete from core.settings where key = 'gemini_key' returning value`;
  try { await r.locator('[data-act="iq-redo"]').click(); await p.getByRole("dialog").getByRole("button", { name: "다시 만들기", exact: true }).click(); await late(p); } finally { for (const x of k) await db`insert into core.settings (key, value) values ('gemini_key', ${db.json(x.value as never)})`; }
  await shot(p, "weiz_9_목록_다시만들기"); await expect(toasts(p)).toContainText(/다른 분/); expect((await db`select count(*)::int as n from core.jobs where kind = 'iq_ps'`)[0].n).toBe(0);
});

for (const ws of BOTH) test(`${WS[ws].name} 모의면접 [날짜 고치기]: 창을 연 사이 다른 분이 면접관을 바꿈 → 나는 끝 시각만 고쳐 저장: 바꾼 면접관이 되돌아가지 않음`, async ({ page: p }) => {
  await days(); await openAs(p, OWNER, mock(ws), 60_000); await day(p).locator("[data-act=mock-day-edit]").click(); const d = p.getByRole("dialog", { name: "날짜 고치기" }); await expect(d.getByLabel("면접관", { exact: true })).toHaveValue(iv(ws)); const x = await dayOf(ws);
  await call(ws, "admMockDaySave", { id: x.id, ver: x.ver, school_year: 2028, ...(ws === "weiz" ? { kind: "sci" } : {}), day_date: "2027-07-20", category: "", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: [iv(ws), "가상더한면접관"] });
  await d.getByLabel("끝", { exact: true }).fill("11:00"); await d.getByRole("button", { name: "저장", exact: true }).click(); await late(p); await shot(p, `${ws}_10_날짜고치기`); await expect(d.getByRole("alert")).toContainText(/다른 분|먼저|그사이/);
  const g = (await db`select interviewers::text as w, end_time as e from admission.mock_interview_days where id = ${x.id}`)[0]; expect([g.w.includes("가상더한면접관"), g.e]).toEqual([true, "10:00"]);
});

// ── 공통과제(작업공간 B) 학생 링크 ──
async function asg(p: Page): Promise<string> {
  const t = S[`yonsei ${A} 등록`]; await db`delete from admission.assignment_answers`; const g = ((await call("yonsei", "admAsgSettings", {})).sets as J[]).find((x) => x.school_year === 2028);
  if (!g?.items?.length) await call("yonsei", "admAsgSave", { school_year: 2028, sig: g?.sig ?? "", items: [{ label: "공통과제 1", content: "가상 과제 하나" }, { label: "공통과제 2", content: "가상 과제 둘" }] });
  const link = (await call("yonsei", "admLink", { track_id: t })).token as string; await prepare(p); await p.goto(`/?student=${link}`); await p.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "과제 및 예상질문 연습" }).click();
  await p.getByLabel("내 과제 및 예상질문 연습").getByRole("button", { name: "연습하기" }).first().click(); await expect(p.getByLabel("공통과제 1 내 답")).toBeVisible(); return link;
}
const answers = async () => (await db`select answer from admission.assignment_answers where track_id = ${S[`yonsei ${A} 등록`]} order by id`).map((x) => x.answer as string), box = (p: Page, n: number) => p.getByLabel(`공통과제 ${n} 내 답`);
test("작업공간 B 공통과제 답: 다른 기기에서 먼저 저장한 칸에 여기서 씀: 덮지 않고 알림 · 여기서 쓴 글은 남음 · [다시 불러오기]면 먼저 저장한 답", async ({ page: p }) => {
  const link = await asg(p), j = await (await S.rq.post(API, { data: { action: "stuAsgGet", link } })).json() as J, x = (j.items as J[])[0], r = await (await S.rq.post(API, { data: { action: "stuAsgSave", link, school_year: 2028, items: [{ label: x.label, answer: "휴대폰에서 쓴 가상 답", ver: x.ver }] } })).json() as J; expect(r.ok).toBe(true);
  await box(p, 1).fill("컴퓨터에서 쓴 가상 답"); await p.getByRole("button", { name: "답 저장" }).click(); await expect(p.getByRole("alert")).toContainText("다른 창에서 먼저 저장한 답"); await shot(p, "yonsei_11_공통과제_두기기"); expect(await answers()).toEqual(["휴대폰에서 쓴 가상 답"]); await expect(box(p, 1)).toHaveValue("컴퓨터에서 쓴 가상 답");
  await p.getByRole("button", { name: /^다시 불러오기/ }).click(); await expect(box(p, 1)).toHaveValue("휴대폰에서 쓴 가상 답");
});
test("작업공간 B 공통과제 답 인쇄: 저장 답이 오기 전에 인쇄 · 저장하는 사이 더 쓴 뒤 인쇄: 종이는 지금 칸의 글, 그 학생 것", async ({ page: p }) => {
  await asg(p); await p.evaluate(() => { const w = window as unknown as { __pr: string[] }; w.__pr = []; window.print = () => { w.__pr.push(document.querySelector<HTMLElement>("#paper-print")?.innerText ?? ""); dispatchEvent(new Event("afterprint")); }; });
  const printed = async () => (await p.evaluate(() => (window as unknown as { __pr: string[] }).__pr)).at(-1) ?? "", print = async (n: number) => { await p.getByRole("button", { name: "인쇄", exact: true }).click(); await expect.poll(() => p.evaluate(() => (window as unknown as { __pr: string[] }).__pr.length)).toBe(n); };
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; }); await p.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action !== "stuAsgSave" || n) return r.fallback(); n++; const res = await r.fetch(); await gate; return r.fulfill({ response: res }); });
  await box(p, 1).fill("첫째 가상 답"); await p.getByRole("button", { name: "답 저장" }).click(); await expect.poll(() => n).toBe(1); await print(1); expect(await printed()).toContain("첫째 가상 답"); await box(p, 2).fill("저장하는 사이 쓴 가상 답"); await print(2); const t = await printed(); expect([t.includes("첫째 가상 답"), t.includes("저장하는 사이 쓴 가상 답"), t.includes(A), t.includes(B)]).toEqual([true, true, true, false]);
  free(); await late(p); await shot(p, "yonsei_12_공통과제_인쇄"); await expect(box(p, 2), "더 쓴 답이 남음").toHaveValue("저장하는 사이 쓴 가상 답"); await print(3); expect(await printed()).toContain("저장하는 사이 쓴 가상 답"); expect(await answers()).toEqual(["첫째 가상 답"]);
});

/** 작업공간마다 2028 · 2029 학년도에 모의면접 날짜 하나씩(면접관 이름으로 작업공간을 가림) */
async function days(): Promise<void> {
  await db`delete from admission.mock_interview_slots`; await db`delete from admission.mock_interview_days`;
  for (const ws of BOTH) for (const y of [2028, 2029]) await call(ws, "admMockDaySave", { school_year: y, ...(ws === "weiz" ? { kind: "sci" } : {}), day_date: `${y - 1}-07-20`, category: "", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: [ws === "weiz" ? "가상면접관가" : "가상면접관나"] });
}

// 목록 121번: 저장한 바로 뒤(목록이 새로 오기 전) 같은 것을 다시 엶 → 방금 저장한 값 · 이어 저장해도 '다른 분이 먼저'로 막히지 않음
for (const ws of BOTH) test(`${WS[ws].name} 모의면접 날짜를 고쳐 저장한 바로 뒤 다시 [날짜 고치기]: 방금 저장한 면접관으로 열리고 이어 저장됨`, async ({ page: p }) => {
  await days(); await openAs(p, OWNER, mock(ws), 60_000); const d = p.getByRole("dialog", { name: "날짜 고치기" }), who = d.getByLabel("면접관", { exact: true }), put = () => d.getByRole("button", { name: "저장", exact: true }).click(), id = (await dayOf(ws)).id;
  await day(p).locator("[data-act=mock-day-edit]").click(); await who.fill(`${iv(ws)}, 가상방금더한면접관`); const h = await holdNext(p, "admMockGet"); await put(); await expect(d).toHaveCount(0); await expect.poll(h.held).toBe(true);
  await day(p).locator("[data-act=mock-day-edit]").click(); await shot(p, `${ws}_121_날짜_다시_열기`); await expect.soft(who).toHaveValue(`${iv(ws)}, 가상방금더한면접관`);
  await d.getByLabel("끝", { exact: true }).fill("11:00"); await put(); await expect(d, "내 앞 저장을 다른 분 것으로 막지 않음").toHaveCount(0); h.free();
  const g = (await db`select interviewers::text as w, end_time as e from admission.mock_interview_days where id = ${id}`)[0]; expect([g.w.includes("가상방금더한면접관"), g.e]).toEqual([true, "11:00"]);
});
for (const ws of BOTH) test(`${WS[ws].name} 예상질문 답의 첨삭을 고쳐 저장한 바로 뒤 다시 [고치기]: 방금 저장한 메모로 열리고 이어 저장됨`, async ({ page: p }) => {
  const t = S[`${ws} ${A} 등록`], basis = ((await call(ws, "admIqGet", { track_id: t })).sets as J[])[0].basis ?? ""; await call(ws, "admIqAnnotSave", { track_id: t, kind: "ps", basis, question_title: Q1, quote: "표시할", occurrence: 0, color: "red", memo: "처음 가상 메모" });
  await openAs(p, OWNER, `/${at(ws, A)}`, 60_000); const d = p.getByRole("dialog", { name: "첨삭 고치기" }), fix = notes(p).getByRole("button", { name: "고치기" }), memo = d.locator("textarea"), put = () => d.getByRole("button", { name: "저장", exact: true }).click();
  await fix.click(); await memo.fill("방금 고친 가상 메모"); const h = await holdNext(p, "admIqGet"); await put(); await expect(d).toHaveCount(0); await expect.poll(h.held).toBe(true);
  await fix.click(); await shot(p, `${ws}_121_첨삭_다시_열기`); await expect.soft(memo).toHaveValue("방금 고친 가상 메모"); await memo.fill("두 번째 고친 가상 메모"); await put(); await expect(d, "내 앞 저장을 다른 분 것으로 막지 않음").toHaveCount(0); h.free();
  expect((await db`select memo from admission.interview_annotations where track_id = ${t}`).map((x) => x.memo)).toEqual(["두 번째 고친 가상 메모"]);
});
