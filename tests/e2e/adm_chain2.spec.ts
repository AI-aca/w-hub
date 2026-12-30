// 항목 116 끝까지 해 보는 시험 묶음 2~4 — 화면에서 누른 것이 진짜 서버 함수까지 가고 AI 만 시험 서버 안의 가짜(tests/local/fake_ai.ts)가 받는다.
//   2. 자소서: 첨삭 달 때 '고친 자소서도 함께 저장할까요?'([취소] = 색만 · [저장] = 글 먼저 저장 뒤 색, 옛 일 174) · AI 도움받기 · 체크리스트(103·168)
//   3. 예상질문(자소서 기반): [만들기] → 가짜 AI → 질문이 화면에 · [다시 만들기] 확인 창 → 새로 만듦(184)
//   4. 열람 계정: 단추가 보이지 않고, 서버에 직접 보내도 403 · 가짜 AI 를 부르지 않음
// 자료는 모두 가상. 입시 영역·AI 키 자리·지시문은 이 시험 DB 에만 넣는다. 사진은 SHOTS_DIR 아래 adm_chain2/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { testDb } from "./test_db";

test.describe.configure({ mode: "serial" });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/adm_chain2`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb({ max: 1 });
type J = Record<string, unknown>;
const S: Record<string, string | number> = {};
const SCH = "가상끝과학고", Q = "가상 동기", VW = "ch-vw@test.kr";
const OLD = "가상 실험을 하며 빛의 굴절을 탐구했습니다. 가상 동아리에서 친구들과 가설을 세우고 결과를 비교하며 과학의 재미를 알게 되었습니다.";
/** fake_ai.ts FAKE_PROMPTS 와 같은 표지(화면 시험은 Deno 파일을 가져오지 않아 같은 글을 여기 둔다) */
const PROMPTS: Record<string, string> = { essay_help: "<<ESSAY>>", essay_check: "<<ESSAY>>", iq_ps: "<<IQ>>" };
const AI_CALLS = SIGN.replace(/\/sign$/, "/ai-calls");

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function raw(rq: APIRequestContext, action: string, body: J, tk: string) {
  const r = await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } });
  return { status: r.status(), json: await r.json() as J };
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = String(S.owner)): Promise<J> {
  const { json } = await raw(rq, action, body, tk);
  if (json.ok === false) throw new Error(`${action}: ${json.error}`);
  return json;
}
async function open(page: Page, email: string, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const aiKinds = async (rq: APIRequestContext) => ((await (await rq.get(AI_CALLS)).json()) as { kind: string }[]).map((c) => c.kind);
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const edUrl = () => `/#/weiz/essay/${S.sid}/${S.tid}`;
const iqUrl = () => `/#/weiz/interview/${S.sid}/${S.tid}`;
/** 쓰는 칸에서 글을 골라 첨삭할 문장으로(화면이 mouseup 으로 고른 곳을 읽음) */
const pickText = (page: Page, s: string) => page.getByRole("textbox", { name: "자소서 글" }).evaluate((el: HTMLTextAreaElement, q: string) => {
  const i = el.value.indexOf(q); el.focus(); el.setSelectionRange(i, i + q.length); el.dispatchEvent(new Event("mouseup", { bubbles: true }));
}, s);

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  const vals = Object.entries(PROMPTS).map(([k, v]) => `('weiz', 'admission', '${k}', 1000, '${v}')`).join(", ");
  sql(`insert into ai.prompts (workspace_id, area, key, version, content) values ${vals}`);
});
test.afterAll(async () => {
  await db.end();
  sql(`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission' and version = 1000`);
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`);
});

test("준비: 열람 계정 · 가상 학생(과학고 지원, 자소서 글 최종제출) · 지원학교 문항", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as { workspace_id: string; id: number }[]).find((c) => c.workspace_id === "weiz")!.id;
  await token(request, VW, "끝열람");
  await call(request, "userSave", { email: VW, status: "approved", memberships: [
    { workspace_id: "weiz", area: "admission", role: "viewer", center_ids: null }, { workspace_id: "weiz", area: "students", role: "viewer", center_ids: null }] });
  S.vw = await token(request, VW, "끝열람");
  S.sid = (await call(request, "studentSave", { name: "가상끝갑", center_id: cid, school_name: "가상끝중학교" })).id as number;
  await call(request, "studentTrackSave", { student_id: S.sid, school_year: 2028 });
  await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [{ label: Q, content: "가상 지원 동기를 쓰세요.", limit_chars: 100, details: [] }] });
  const r = ((await call(request, "admList")).rows as { student_id: number; track_id: number; ver: number }[]).find((x) => x.student_id === S.sid)!;
  S.tid = r.track_id;
  await call(request, "admProfileSave", { track_id: r.track_id, ver: r.ver, target_school: SCH });
  sql(`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${S.tid}, '${SCH}', '${Q}', '${OLD}', '학생')`);
  sql(`update admission.profiles set essay_status = '최종제출' where track_id = ${S.tid}`);
});

test("2-1. 첨삭 달 때 고친 글이 있으면 '함께 저장할까요?' — [취소]는 글을 저장하지 않고 색만 · [저장]은 글을 먼저 저장한 뒤 색(옛 일 174)", async ({ page }) => {
  test.setTimeout(120_000);
  const essays = async () => (await db`select count(*)::int as n from admission.essays where track_id = ${S.tid}`)[0].n;
  await open(page, "owner@test.kr", edUrl());
  const ta = page.getByRole("textbox", { name: "자소서 글" });
  await expect(ta).toHaveValue(OLD);
  await page.getByRole("tab", { name: /문장 표시/ }).click();
  // [취소]: 글은 그대로(저장 줄 수 같음), 색만 단다
  const NEW1 = OLD + " 가상 고친 줄 하나.";
  await ta.fill(NEW1);
  await pickText(page, "가상 실험");
  await page.getByRole("button", { name: "색·메모 달기" }).click();
  const q1 = dlg(page, "고친 자소서도 함께 저장할까요?");
  await expect(q1).toBeVisible();
  await shot(page, "2-1_함께저장_묻기");
  await q1.getByRole("button", { name: "취소" }).click();
  const a1 = dlg(page, "첨삭 달기");
  await a1.getByLabel("메모(2,000자까지)").fill("가상 색만 단 첨삭");
  await a1.getByRole("button", { name: "저장" }).click();
  await expect(page.locator(".toast").last()).toContainText("첨삭을 달았습니다.");
  expect(await essays(), "[취소] — 글은 저장하지 않음").toBe(1);
  expect((await db`select memo from admission.annotations where track_id = ${S.tid} order by id desc limit 1`)[0].memo).toBe("가상 색만 단 첨삭");
  // [저장]: 고친 글이 먼저 저장되고 그 뒤에 색
  const NEW2 = OLD + " 가상 고친 줄 둘.";
  await ta.fill(NEW2);
  await pickText(page, "가상 동아리");
  await page.getByRole("button", { name: "색·메모 달기" }).click();
  await dlg(page, "고친 자소서도 함께 저장할까요?").getByRole("button", { name: "저장" }).click();
  const conf = dlg(page, "자소서 저장"), a2 = dlg(page, "첨삭 달기");
  // 다음에 뜨는 창을 기다린 뒤 고름(PR #195 검수 11 — 보자마자 보면 아직 안 뜬 확인 창을 지나침): 글 저장 확인 창이 뜨면 [저장], 아니면 바로 색 창
  await conf.or(a2).first().waitFor({ timeout: 10_000 });
  if (await conf.isVisible()) await conf.getByRole("button", { name: "저장" }).click();
  await expect(a2, "글을 저장한 뒤 색 창이 열림").toBeVisible({ timeout: 10_000 });
  await a2.getByLabel("메모(2,000자까지)").fill("가상 글과 함께 단 첨삭");
  await a2.getByRole("button", { name: "저장" }).click();
  await expect(page.locator(".toast").last()).toContainText("첨삭을 달았습니다.");
  await expect.poll(async () => (await db`select content from admission.essays where track_id = ${S.tid} order by id desc limit 1`)[0].content, "[저장] — 고친 글이 저장됨").toBe(NEW2);
  expect((await db`select quote from admission.annotations where track_id = ${S.tid} order by id`).map((r) => r.quote)).toEqual(["가상 실험", "가상 동아리"]);
  await expect(page.locator("mark.ps-mk")).toHaveCount(2);
  await shot(page, "2-1_첨삭_둘");
});

test("2-2. 자소서 AI 도움받기 · 체크리스트: 화면에서 누름 → 진짜 서버 작업 → 가짜 AI → 결과가 화면에(옛 일 103·168)", async ({ page, request }) => {
  test.setTimeout(120_000);
  await request.delete(AI_CALLS);
  await open(page, "owner@test.kr", edUrl());
  // 고친 글을 저장하지 않은 채 AI 도움받기(기능 지도 728): AI 는 지금 칸의 글을 받지만 글은 저장하지 않고(피드백만), 칸의 고친 글 · [저장하기]는 그대로 남음
  const n0 = (await db`select count(*)::int as n from admission.essays where track_id = ${S.tid}`)[0].n;
  const ta = page.getByRole("textbox", { name: "자소서 글" });
  const UNSAVED = (await ta.inputValue()) + " 가상 저장 안 한 줄.";
  await ta.fill(UNSAVED);
  await page.getByRole("tab", { name: "AI 의견 받기" }).click();
  await page.locator(".ps-side").getByRole("button", { name: "AI 의견 받기" }).click();
  await expect(page.locator("#toasts")).toContainText("AI 결과를 받았습니다.", { timeout: 30_000 });
  expect((await db`select count(*)::int as n from admission.essays where track_id = ${S.tid}`)[0].n, "AI 도움받기는 글을 저장하지 않음").toBe(n0);
  await expect(ta, "결과를 받은 뒤에도 칸의 고친 글 그대로").toHaveValue(UNSAVED);
  await expect(page.getByRole("button", { name: "저장", exact: true }), "나중 [저장] 대상으로 남음").toBeEnabled();
  const res = page.getByLabel("AI 의견 받기 결과");
  await expect(res.locator("h4")).toHaveText("가상 AI 결과");
  await expect(res.locator("li b")).toHaveText("AI 조언");
  await shot(page, "2-2_AI도움받기");
  await page.getByRole("tab", { name: "빠진 것 점검" }).click();
  await page.locator(".ps-side").getByRole("button", { name: "AI로 빠진 것 점검하기" }).click();
  await expect(page.locator("#toasts")).toContainText("AI 결과를 받았습니다.", { timeout: 30_000 });
  await expect(page.locator(".ps-side")).toContainText("가상 AI 결과");
  await shot(page, "2-2_체크리스트");
  expect(await aiKinds(request), "가짜 AI 를 두 번 거침").toEqual(["ESSAY", "ESSAY"]);
});

test("3. 예상질문(자소서 기반): [만들기] → 가짜 AI → 질문이 화면에 · [다시 만들기] 확인 창 → 다시 만듦(옛 일 184)", async ({ page, request }) => {
  test.setTimeout(120_000);
  await request.delete(AI_CALLS);
  await open(page, "owner@test.kr", iqUrl());
  // 앞 시험이 생기부 기반 질문을 만들어 두어 처음엔 그 탭이 열린다(질문이 있는 탭 먼저 — 입시 둘러보기 117) → 자소서 기반 탭을 고른다
  await page.getByRole("tablist", { name: "예상질문 종류" }).getByRole("tab", { name: /자소서로 만든/ }).click();
  await page.getByRole("button", { name: "질문 만들기", exact: true }).click();
  const mk = dlg(page, "자소서 예상질문 만들기");
  await expect(mk, "처음 만들 때도 요금 확인 창").toContainText("AI 요금이 듭니다");
  await mk.getByRole("button", { name: "만들기" }).click();
  await expect(page.getByText("가상 AI 면접 질문 1").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: /Q2\. \[가상 대분류 - 가상 AI 중분류 2\] 가상 AI 소제목 2/ }), "둘째 질문도 목록에").toBeVisible();
  await shot(page, "3_예상질문_만듦");
  await page.getByRole("button", { name: "다시 만들기" }).click();
  const d = dlg(page, "자소서 예상질문 다시 만들기");
  await expect(d).toContainText("되돌릴 수 없습니다");
  await d.getByRole("button", { name: "다시 만들기" }).click();
  await expect.poll(async () => (await aiKinds(request)).length, { timeout: 30_000 }).toBe(2);
  await expect(page.getByRole("button", { name: "다시 만들기" })).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByText("가상 AI 면접 질문 1").first()).toBeVisible();
  expect(await aiKinds(request)).toEqual(["IQ", "IQ"]);
  expect((await db`select count(*)::int as n from admission.interviews where track_id = ${S.tid} and kind = 'ps'`)[0].n, "한 묶음으로 바뀜").toBe(1);
});

test("4. 열람 계정: 첨삭·AI·만들기 단추가 없고, 서버에 직접 보내도 403 · 가짜 AI 를 부르지 않음", async ({ page, request }) => {
  test.setTimeout(120_000);
  await request.delete(AI_CALLS);
  await open(page, VW, edUrl());
  await expect(page.getByRole("textbox", { name: "자소서 글" }), "글은 읽기만(essayedit.ts readonly)").not.toBeEditable();
  await expect(page.getByRole("button", { name: "저장", exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: /문장 표시/ }).click();
  await expect(page.getByRole("button", { name: "색·메모 달기" })).toHaveCount(0);
  // 열람은 AI 도움받기·체크리스트 탭 자체가 없음(피드백·첨삭만 — 입시 둘러보기 117)
  for (const t of ["AI 의견 받기", "빠진 것 점검"]) await expect(page.locator(".ps-side").getByRole("tab", { name: t })).toHaveCount(0);
  await shot(page, "4_열람_자소서");
  await page.goto(iqUrl());
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByText("가상 AI 면접 질문 1").first(), "질문은 읽을 수 있음").toBeVisible();
  for (const b of [/만들기/, /질문과 답 삭제/]) await expect(page.getByRole("button", { name: b })).toHaveCount(0);
  await shot(page, "4_열람_예상질문");
  const vw = String(S.vw);
  for (const [action, body] of [
    ["admEssayAi", { track_id: S.tid, kind: "help", school: SCH, label: Q, text: OLD, req: crypto.randomUUID() }],
    ["admAnnotSave", { track_id: S.tid, school: SCH, label: Q, quote: "가상 실험", occurrence: 0, color: "red", memo: "가상" }],
    ["admIqAi", { track_id: S.tid, kind: "ps", req: crypto.randomUUID() }],
  ] as [string, J][]) {
    const r = await raw(request, action, body, vw);
    expect(r.status, `${action} 열람 계정은 403`).toBe(403);
  }
  expect(await aiKinds(request), "가짜 AI 를 부르지 않음").toEqual([]);
});
