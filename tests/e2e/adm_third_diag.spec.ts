// 입시 › 생기부 파일 · 진단 · 숨긴 학생을(를) 셋째 길로 걸음(목록 94번): 화면을 열어 둔 사이 다른 선생님(또는 학생)이 줄을 넣거나 빼거나 같은 줄을 고친 뒤, 이어 치거나 누름.
//   값이 누른 그 줄에 들어가는지 · 다른 분 값을 말없이 덮지 않는지 · 까닭을 알리는지를 화면과 DB 로 본다. '다른 분'은 서버에 바로 보낸 저장이다. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { DEFAULT_SCORING, gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score";
import { makeExtract, rng } from "../server/wadmission/gen";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_third_diag");
const A = "가상생기갑", B = "가상생기을", C = "가상생기병", KIDS = [A, B, C];
const WS = { weiz: { name: "작업공간 A", only: "가상별중학교" }, yonsei: { name: "작업공간 B", only: "가상달중학교" } } as const;
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[], other = (ws: Ws): Ws => (ws === "weiz" ? "yonsei" : "weiz");
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

let tk = "";
test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  await db`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`;
  for (const ws of BOTH) for (const k of ["pdf", "common", "area1", "area2", "area3", "gate", "advice"]) await db`insert into ai.prompts (workspace_id, area, key, version, content) values (${ws}, 'admission', ${k}, 1000, '가상 지시문')`;
  const rq = S.rq = await rqNew.newContext(); tk = await token(rq, OWNER, "원장");
  for (const ws of BOTH) for (const [k, n] of KIDS.entries()) {
    const id = S[`${ws} ${n}`] = (await apiCall(rq, "studentSave", { name: n, school_name: WS[ws].only }, tk, ws)).id;
    await apiCall(rq, "studentTrackSave", { student_id: id, school_year: 2028 }, tk, ws);
    const stage = ws === "yonsei" ? "ALL" : k === 2 ? "B" : "A";
    S[`${ws} ${n} 파일`] = (await db`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by)
      values (${id}, ${stage}, ${`${id}/1_e2e.pdf`}, ${`${n} 생기부.pdf`}, 1000, ${`${n} ${WS[ws].only} 1학년 1학기 2학기 2학년 1학기 읽은 글 `.repeat(20)}, now(), ${OWNER}) returning id::int as id`)[0].id;
  }
  // 갑 · 을의 진단 결과(작업공간 A): 결과표 · 점수 근거 · 진단 숨기기에 씀
  const ex = makeExtract(rng(63), true);
  for (const n of [A, B]) {
    const s: J = { ...scoreByStage(ex, "A", DEFAULT_SCORING), gate: gateByStage(ex, "A") }, adv = { summary: `${n} 가상 요약`, itemAdvice: [], roadmap: [], finalChecks: [] };
    S[`${n} 진단`] = (await db`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, scores_json, advice_json, model, created_by, status)
      values (${S[`weiz ${n}`]}, ${S[`weiz ${n} 파일`]}, 'A', ${s.currentTotal}, 'pass', ${db.json(s as never)}, ${db.json(adv)}, 'test-model', ${OWNER}, 'active') returning id::int as id`)[0].id;
  }
  await db`insert into admission.exemplars (workspace_id, category, kind, content) select 'weiz', 'clubs', 'name', '가상 동아리 ' || g from generate_series(1, 9) g`;
});
test.beforeEach(async () => { await db`update admission.record_files set status = 'active'`; });
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const go = (page: Page, h: string) => page.evaluate((x) => { location.hash = x; }, h);
const rec = (ws: Ws, n: string) => `#/${ws}/record/${S[`${ws} ${n}`]}`;
const files = (page: Page) => page.getByLabel("올린 생기부", { exact: true });
const openKid = async (page: Page, ws: Ws, n: string) => { await go(page, rec(ws, n)); await expect(files(page).getByText(`${n} 생기부.pdf`)).toBeVisible(); };
const toasts = (page: Page) => page.locator("#toasts"), late = (page: Page) => page.waitForTimeout(1200); // 늦은 답이 그려질 틈

for (const ws of BOTH) {
  const W = WS[ws], first = (p: Page) => files(p).locator("tbody tr");

  test(`${W.name} 올린 생기부: 다른 분이 새 파일을 올려 줄이 끼어든 뒤 앞 파일을 숨김(작업공간 A) · 관리 창을 엶: 누른 그 파일`, async ({ page: p }) => {
    await openAs(p, OWNER, `/${rec(ws, A)}`, 60_000); await expect(first(p)).toHaveCount(1); const id = S[`${ws} ${A}`], old = S[`${ws} ${A} 파일`];
    const n = (await db`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by) values (${id}, ${ws === "yonsei" ? "ALL" : "A"}, ${`${id}/2_e2e.pdf`}, '가상끼어든 생기부.pdf', 1000, '가상 글', now(), ${OWNER}) returning id::int as id`)[0].id;
    try {
      await p.getByRole("button", { name: `${A} 생기부.pdf 파일 관리` }).click(); const d = p.getByRole("dialog", { name: "파일 관리" }); await expect(d).toContainText(`${A} 생기부.pdf`); await shot(p, `${ws}_1_끼어든파일`);
      if (ws === "weiz") { await d.getByRole("button", { name: "이 파일 숨기기" }).click(); await p.getByRole("dialog", { name: "이 파일 숨기기" }).getByRole("button", { name: "이 파일 숨기기" }).click(); await expect(toasts(p)).toContainText("숨겼습니다"); expect((await db`select id::int as id from admission.record_files where status <> 'active'`).map((x) => x.id)).toEqual([old]); await expect(first(p).filter({ hasText: "가상끼어든" })).toHaveCount(1); }
    } finally { await db`delete from admission.record_files where id = ${n}`; }
  });

  test(`${W.name} 숨긴 학생: 다른 분이 먼저 다시 보이게 한 학생을 내가 또 누름: 까닭을 알리거나 그대로 되고, 다른 숨긴 학생은 그대로`, async ({ page: p }) => {
    const reg = async (n: string) => ((await apiCall(S.rq, "admStudent", { student_id: S[`${ws} ${n}`] }, tk, ws)).regs as J[])[0], set = async (n: string, hidden: boolean) => { const r = await reg(n); await apiCall(S.rq, "admRecordListHide", { hidden, tracks: [{ track_id: r.id, ver: r.ver ?? 0 }] }, tk, ws); };
    await set(A, true); await set(B, true); const card = p.getByLabel("숨긴 학생", { exact: true });
    try {
      await openAs(p, OWNER, `/#/${ws}/record/settings`, 60_000); await expect(card).toContainText(A); await set(A, false); await card.getByRole("button", { name: `${A} 다시 보이기` }).click(); await late(p); await shot(p, `${ws}_2_먼저보임`);
      await expect(toasts(p), "말이 있음").not.toBeEmpty(); await expect(card, "목록을 새로 받아 그 학생은 빠짐").not.toContainText(A); await expect(card).toContainText(B); const h = await db`select t.student_id::text as s from admission.profiles x join people.student_tracks t on t.id = x.track_id where x.diag_hidden_at is not null`; expect(h.map((x) => x.s)).toEqual([S[`${ws} ${B}`]]);
    } finally { await db`update admission.profiles set diag_hidden_at = null`; }
  });
}

test("작업공간 A 진단 기록: 다른 분이 다시 진단해 새 줄이 끼어든 뒤 앞 진단을 숨김: 누른 그 진단만", async ({ page: p }) => {
  await openAs(p, OWNER, `/${rec("weiz", A)}`, 60_000); const hide = p.getByRole("button", { name: /이 진단 숨기기$/ }); await expect(hide).toHaveCount(1);
  const n = (await db`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, scores_json, advice_json, model, created_by, status) select student_id, record_file_id, stage, total, gate_status, scores_json, advice_json, model, created_by, 'active' from admission.diagnoses where id = ${S[`${A} 진단`]} returning id::int as id`)[0].id;
  try { await hide.click(); await p.getByRole("dialog").getByRole("button", { name: "이 진단 숨기기" }).click(); await expect(toasts(p)).toContainText("숨겼습니다"); await late(p); await shot(p, "weiz_3_끼어든진단"); expect((await db`select id::int as id from admission.diagnoses where status <> 'active'`).map((x) => x.id)).toEqual([S[`${A} 진단`]]); await expect(hide, "새 진단은 남음").toHaveCount(1); }
  finally { await db`delete from admission.diagnoses where id = ${n}`; await db`update admission.diagnoses set status = 'active'`; }
});

test("작업공간 A 진단 기록: 다른 분이 먼저 숨긴 진단을 내가 또 숨김: 오류로 막히지 않고 화면도 맞춰짐", async ({ page: p }) => {
  await openAs(p, OWNER, `/${rec("weiz", A)}`, 60_000); const hide = p.getByRole("button", { name: /이 진단 숨기기$/ }); await expect(hide).toHaveCount(1); await apiCall(S.rq, "admDiagHide", { diagnosis_id: S[`${A} 진단`], hidden: true }, tk, "weiz");
  try { await hide.click(); await p.getByRole("dialog").getByRole("button", { name: "이 진단 숨기기" }).click(); await late(p); await shot(p, "weiz_4_먼저숨김"); await expect(hide).toHaveCount(0); expect((await db`select id::int as id from admission.diagnoses where status <> 'active'`).map((x) => x.id)).toEqual([S[`${A} 진단`]]); } finally { await db`update admission.diagnoses set status = 'active'`; }
});

test("작업공간 A 일괄 진단: 다른 분이 먼저 진단한 학생을 모르고 골라 진단함: 같은 파일을 묻지 않고 또 진단하지 않음", async ({ page: p }) => {
  const sent: J[] = []; await openAs(p, OWNER, "/#/weiz/record/bulk", 60_000); const r = p.locator("tr").filter({ hasText: C }).first(); await expect(r).toBeVisible();
  const n = (await db`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, scores_json, advice_json, model, created_by, status) select ${S[`weiz ${C}`]}, ${S[`weiz ${C} 파일`]}, 'B', total, gate_status, scores_json, advice_json, model, created_by, 'active' from admission.diagnoses where id = ${S[`${A} 진단`]} returning id::int as id`)[0].id;
  // AI 는 부르지 않게 서버의 답까지만 본다(이미 진단한 파일이면 서버가 막음). 막지 않으면 작업이 생긴다
  await p.route(API, async (x) => { const b = x.request().postDataJSON() as J | null; if (b?.action === "admDiagStart") { await db`delete from core.settings where key = 'gemini_key'`; sent.push(b); } return x.fallback(); });
  try { await r.getByRole("checkbox").check(); const go1 = p.getByRole("button", { name: "고른 1명 진단", exact: true }); await expect(go1).toBeEnabled(); await go1.click(); await p.getByRole("dialog", { name: "일괄 진단" }).getByRole("button", { name: "확인", exact: true }).click(); await expect.poll(() => sent.length).toBeGreaterThan(0); await late(p); await shot(p, "weiz_5_일괄_먼저진단"); expect(sent.every((b) => b.redo !== true), "다시 진단으로 보내지 않음").toBe(true); expect((await db`select count(*)::int as n from core.jobs where area = 'admission' and kind like '%diag%'`)[0].n).toBe(0); await expect(r).toContainText("이미 진단됨"); }
  finally { await db`delete from admission.diagnoses where id = ${n}`; await db`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb) on conflict (key) do update set value = excluded.value`; }
});

test("작업공간 A 148 창을 연 사이 다른 분이 먼저 [합격한 학생 목록에 넣기]를 함 → 나도 [등록]: 같은 학생이 두 번 들어가지 않고, 들어간 수를 바르게 알림", async ({ page: p }) => {
  await db`delete from admission.exemplar_files where source = 'auto'`; for (const n of [A, B]) { const t = (await db`select id::int as id from people.student_tracks where student_id = ${S[`weiz ${n}`]}`)[0].id; await db`insert into admission.profiles (track_id, result_1st, result_2nd, result_final) values (${t}, '합', '합', '합') on conflict (track_id) do update set result_final = '합'`; }
  try {
    await openAs(p, OWNER, "/#/weiz/record/cases", 60_000); await p.getByRole("button", { name: "합격한 학생 목록에 넣기" }).click(); const d = p.getByRole("dialog", { name: "합격한 학생 목록에 넣기" }); await expect(d).toContainText("2명"); const o = await apiCall(S.rq, "admExAutoFill", {}, tk, "weiz"); expect(o.added).toBe(2);
    await d.getByRole("button", { name: "등록", exact: true }).click(); await expect(toasts(p)).not.toBeEmpty(); await late(p); await shot(p, "weiz_6_먼저넣음"); expect((await db`select count(*)::int as n from admission.exemplar_files where source = 'auto'`)[0].n).toBe(2); await expect(toasts(p), "내가 넣은 것처럼 말하지 않음").toContainText("새로 등록한 학생이 없습니다. 그사이 다른 분이 먼저 등록했습니다."); await expect(toasts(p)).not.toContainText(/\d+명을/); const t = p.getByRole("table", { name: "합격한 학생 목록" }); await expect(t).toContainText(A); await expect(t).toContainText(B);
  } finally { await db`delete from admission.exemplar_files where source = 'auto'`; }
});

// ── AI 로 만드는 일(138 · 143 · 149): 다른 분이 먼저 시작했거나 이미 만들었으면 말없이 두 번 만들지 않음. AI 는 부르지 않는다 — 화면을 연 뒤 키를 지워, 새 작업을 시작하려 하면 'AI 키' 알림이 뜬다 ──
const jobs = async (kind: string) => (await db`select count(*)::int as n from core.jobs where kind = ${kind}`)[0].n as number;
const job = async (ws: Ws, kind: string, status: string, target: J, error = "") => { await db`insert into core.jobs (workspace_id, area, kind, target, status, steps, message, error, result, created_by, started_at, heartbeat_at, finished_at) values (${ws}, 'admission', ${kind}, ${db.json(target as never)}, ${status}, 1, '가상 작업', ${error || null}, '{}'::jsonb, ${OWNER}, now(), now(), ${status === "running" ? null : new Date()})`; };
async function noKey(run: () => Promise<void>): Promise<void> {
  await db`delete from core.settings where key = 'gemini_key'`;
  try { await run(); } finally { await db`delete from core.jobs`; await db`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb) on conflict (key) do update set value = excluded.value`; }
}
const report = `#/weiz/record/`, repOf = (n: string) => `${report}${S[`weiz ${n}`]}/report/${S[`${n} 진단`]}/teacher`;

for (const ws of BOTH) for (const first of ["읽는 중", "다 읽음"] as const) test(`${WS[ws].name} 138 파일 관리 창을 연 사이 다른 분이 먼저 PDF 를 ${first} → 나도 [PDF 다시 읽기]: 두 번 읽지 않고 까닭을 알림`, async ({ page: p }) => {
  const id = S[`${ws} ${A}`], f = S[`${ws} ${A} 파일`]; const [was] = await db`select parsed_text as t from admission.record_files where id = ${f}`; await db`update admission.record_files set parsed_text = null, parsed_at = null where id = ${f}`;
  const again = async () => { await p.getByRole("button", { name: `${A} 생기부.pdf 파일 관리` }).click(); return p.getByRole("dialog", { name: "파일 관리" }); };
  try {
    await openAs(p, OWNER, `/${rec(ws, A)}`, 60_000); const d = await again(); await expect(d.getByRole("button", { name: "PDF 다시 읽기" })).toBeEnabled();
    await noKey(async () => {
      if (first === "읽는 중") await job(ws, "record_parse", "running", { student_id: id, record_file_id: f, stage: "A", diagnose: false }); else await db`update admission.record_files set parsed_text = ${was.t}, parsed_at = now() where id = ${f}`;
      const n = await jobs("record_parse"); await d.getByRole("button", { name: "PDF 다시 읽기" }).click(); await expect(toasts(p)).toContainText(first === "읽는 중" ? "이미 진행 중인 작업" : "이미 읽어 두었습니다"); await late(p); await shot(p, `${ws}_138_${first}`);
      expect(await jobs("record_parse"), "작업이 늘지 않음").toBe(n); if (first === "다 읽음") await expect((await again()).getByRole("button", { name: "PDF 다시 읽기" }), "화면도 새로 받음").toBeDisabled();
    });
  } finally { await db`update admission.record_files set parsed_text = ${was.t}, parsed_at = now() where id = ${f}`; }
});

test("작업공간 A 143 결과표를 연 사이 다른 분이 먼저 조언을 만드는 중 → 나도 [조언 다시 만들기]: 두 번 만들지 않고 까닭을 알림", async ({ page: p }) => {
  await openAs(p, OWNER, `/${repOf(A)}`, 60_000); const b = p.getByRole("button", { name: "조언 다시 만들기" });
  await noKey(async () => {
    await job("weiz", "record_advice", "running", { student_id: S[`weiz ${A}`], record_file_id: S[`weiz ${A} 파일`], stage: "A", diagnose: true, diagnosis_id: S[`${A} 진단`] });
    await b.click(); await p.getByRole("dialog").getByRole("button", { name: "다시 만들기" }).click(); await expect(toasts(p)).toContainText("이미 진행 중인 작업"); await late(p); await shot(p, "weiz_143_만드는중"); expect(await jobs("record_advice")).toBe(1); await expect(b, "다시 누를 수 있음").toBeEnabled();
  });
});
test("작업공간 A 143 결과표를 연 사이 다른 분이 조언을 새로 만들어 둠 → 나도 [조언 다시 만들기]: 못 본 새 조언을 말없이 바꾸지 않음", async ({ page: p }) => {
  const [was] = await db`select advice_json as j from admission.diagnoses where id = ${S[`${A} 진단`]}`; await openAs(p, OWNER, `/${repOf(A)}`, 60_000); const b = p.getByRole("button", { name: "조언 다시 만들기" }); await expect(b).toBeEnabled();
  try {
    await noKey(async () => {
      await db`update admission.diagnoses set advice_json = ${db.json({ ...(was.j as J), summary: "다른 분이 방금 만든 가상 총평" } as never)} where id = ${S[`${A} 진단`]}`; await job("weiz", "record_advice", "done", { student_id: S[`weiz ${A}`], stage: "A", diagnosis_id: S[`${A} 진단`] });
      await b.click(); await p.getByRole("dialog").getByRole("button", { name: "다시 만들기" }).click(); await late(p); await late(p); await shot(p, "weiz_143_먼저만듦"); await expect(toasts(p), "새 작업을 바로 시작하려 하지 않음").not.toContainText("AI 키"); await expect(toasts(p), "다른 분이 먼저 만들었다고 알림").toContainText("다시 만들지 않고 새 조언을 불러왔습니다"); await expect(p.getByText("그사이 다른 분이 이 조언을 새로 만들"), "같은 까닭은 한 번만").toHaveCount(1); await expect(p.locator(".content"), "새 조언을 보여 줌").toContainText("다른 분이 방금 만든 가상 총평");
      await b.click(); await p.getByRole("dialog").getByRole("button", { name: "다시 만들기" }).click(); await expect(toasts(p), "읽고 다시 누르면 전처럼 시작하려 함").toContainText("AI 키");
    });
  } finally { await db`update admission.diagnoses set advice_json = ${db.json(was.j as never)} where id = ${S[`${A} 진단`]}`; }
});

/** 합격한 학생 파일 하나(200자 넘는 읽은 글)를 넣고 그 줄의 번호를 줌 */
const caseFile = async () => (await db`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_path, file_size, parse_status, parsed_text, created_by) values ('weiz', 'sci_final', '가상문장모음', '가상처음중', ${`ex/${crypto.randomUUID()}.pdf`}, 1000, 'done', ${"가상으로 지어낸 읽은 글. ".repeat(40)}, ${OWNER}) returning id::int as id`)[0].id as number;
for (const first of ["모으는 중", "다 모음", "실패로 보이던 것을 다시 해 다 모음"] as const) test(`작업공간 A 149 목록을 연 사이 다른 분이 먼저 문장을 ${first} → 나도 시작: 두 번 모으지 않고 까닭을 알림`, async ({ page: p }) => {
  const f = await caseFile(), t = { exemplar_file_id: f }, bad = first.startsWith("실패");
  try {
    if (bad) await job("weiz", "ex_extract", "failed", t, "가상 까닭");
    await openAs(p, OWNER, "/#/weiz/record/cases", 60_000); const chip = (k: string) => p.locator(`.qchips [data-chip="${k}"]`).first(); if (!bad) await chip("ex").click(); const row = p.locator("tr").filter({ hasText: "가상문장모음" }), go1 = row.getByRole("button", { name: bad ? /다시 하기$/ : "문장 모으기 시작" }); await expect(go1).toBeEnabled();
    await noKey(async () => {
      await job("weiz", "ex_extract", first === "모으는 중" ? "running" : "done", t); if (first !== "모으는 중") await db`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content, created_by) values ('weiz', ${f}, 'sci_research', 'text', 'sci_final', '다른 분이 먼저 모은 가상 문장', ${OWNER})`;
      const n = await jobs("ex_extract"); await go1.click(); await p.getByRole("dialog", { name: "문장 모으기 시작" }).getByRole("button", { name: "문장 모으기 시작" }).click(); await expect(toasts(p)).not.toBeEmpty(); await late(p); if (!bad) await chip("all").click(); await expect(row, "그 줄도 새로 받음").toContainText(first === "모으는 중" ? "문장 모으는 중" : "문장 1개"); await shot(p, `weiz_149_${first.replaceAll(" ", "")}`);
      expect(await jobs("ex_extract"), "작업이 늘지 않음").toBe(n); await expect(toasts(p), "새 작업을 바로 시작하려 하지 않음").not.toContainText("AI 키"); await expect(toasts(p), "먼저 한 것을 알림").toContainText(first === "모으는 중" ? /이미|진행 중/ : "이미 문장을 모았습니다"); 
    });
  } finally { await db`delete from admission.exemplars where file_id = ${f}`; await db`delete from admission.exemplar_files where id = ${f}`; }
});
