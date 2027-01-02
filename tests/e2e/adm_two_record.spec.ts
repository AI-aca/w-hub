// 입시 › 생기부를 두 길로 걸음(검수 표 128 ~ 153줄): ① 거른 채로 함 — 학기로 거른 채 [모두 고르기] · 진단은 보이는 학생만 ② 답이 오기 전에 다음 일을 함 —
//   늦은 답을 붙잡아 둔 채 다른 학생 · 다른 항목 · 다른 작업공간으로 옮겨도, 늦은 답이 지금 보는 것(창 · 목록 · 결과표)을 바꾸지 않는다.
//   진짜 시험 서버에 저장하고 DB 로 확인한다. AI 작업 · 파일 주소만 가짜 응답. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { DEFAULT_SCORING, gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score";
import { makeExtract, rng } from "../server/wadmission/gen";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_two_record");
const A = "가상생기갑", B = "가상생기을", C = "가상생기병", KIDS = [A, B, C];
const WS = { weiz: { name: "작업공간 A", only: "가상별중학교" }, yonsei: { name: "작업공간 B", only: "가상달중학교" } } as const;
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[], other = (ws: Ws): Ws => (ws === "weiz" ? "yonsei" : "weiz");
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

let tk = "";
/** 갑 · 을의 진단 결과(작업공간 A)를 새로 넣음: 결과표 · 점수 근거 · 진단 숨기기에 씀. 뒤의 일괄 진단 시험들이 지우므로(noDiag) 그 뒤에서 결과표를 여는 시험은 다시 부른다 */
async function putDiag(): Promise<void> {
  await db`delete from admission.diagnoses`;
  const ex = makeExtract(rng(63), true);
  for (const n of [A, B]) {
    const s: J = { ...scoreByStage(ex, "A", DEFAULT_SCORING), gate: gateByStage(ex, "A") }, adv = { summary: `${n} 가상 요약`, itemAdvice: [], roadmap: [], finalChecks: [] };
    S[`${n} 진단`] = (await db`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, scores_json, advice_json, model, created_by, status)
      values (${S[`weiz ${n}`]}, ${S[`weiz ${n} 파일`]}, 'A', ${s.currentTotal}, 'pass', ${db.json(s as never)}, ${db.json(adv)}, 'test-model', ${OWNER}, 'active') returning id::int as id`)[0].id;
  }
}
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
  await putDiag();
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
/** action 의 답을 붙잡음(pred 에 맞는 첫 것 하나만). free() 로 놓음 · fake = 서버 대신 줄 답 */
async function hold(page: Page, action: string, pred: (b: J) => boolean = () => true, fake?: (b: J) => J) {
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; }), got: J[] = [];
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action !== action) return r.fallback();
    got.push(b);
    if (n || !pred(b)) return fake ? r.fulfill({ json: fake(b) }) : r.fallback();
    n++;
    if (fake) { await gate; return r.fulfill({ json: fake(b) }); }
    const res = await r.fetch(); await gate; return r.fulfill({ response: res });
  });
  return { free: () => free(), sent: () => n, got };
}
/** 목록 화면의 학생 학교: 이 작업공간 것만 보이는지 */
async function rightList(page: Page, ws: Ws, where: ReturnType<Page["locator"]>) {
  await expect(where).toContainText(WS[ws].only.slice(0, 3)); await late(page);
  const t = await where.innerText(); expect(t, "이 작업공간의 학생").toContain(WS[ws].only.slice(0, 3)); expect(t, "옮겼던 작업공간의 학생은 안 보임").not.toContain(WS[other(ws)].only.slice(0, 3));
}

for (const ws of BOTH) {
  const W = WS[ws];

  test(`${W.name} 138 [읽은 글 보기] 답이 오기 전에 다른 학생을 엶: 그 학생 화면에 앞 학생의 글이 뜨지 않음`, async ({ page }) => {
    await openAs(page, OWNER, `/${rec(ws, A)}`, 60_000);
    const h = await hold(page, "admRecordText");
    await files(page).getByRole("button", { name: `${A} 생기부.pdf 읽은 글 보기` }).click(); await expect.poll(h.sent).toBe(1);
    await openKid(page, ws, B);
    h.free(); await late(page);
    await shot(page, `${ws}_138_읽은글_다른학생`);
    await expect(page.getByRole("dialog"), "을의 화면에 갑의 읽은 글 창이 뜨지 않음").toHaveCount(0, { timeout: 1500 });
  });

  test(`${W.name} 131 [원본] 답이 늦은 사이 다른 학생의 원본을 엶: 새 창마다 누른 파일이 열림`, async ({ page, context }) => {
    await openAs(page, OWNER, `/${rec(ws, A)}`, 60_000);
    const url = (b: J) => ({ ok: true, url: `${new URL(page.url()).origin}/?fake=${b.record_file_id}` });
    const h = await hold(page, "admRecordUrl", () => true, url);
    const [w1] = await Promise.all([context.waitForEvent("page"), files(page).getByRole("button", { name: `${A} 생기부.pdf 원본 보기` }).click()]); await expect.poll(h.sent).toBe(1);
    await openKid(page, ws, B);
    const [w2] = await Promise.all([context.waitForEvent("page"), files(page).getByRole("button", { name: `${B} 생기부.pdf 원본 보기` }).click()]);
    h.free();
    await expect.poll(() => w2.url()).toContain(`fake=${S[`${ws} ${B} 파일`]}`); await expect.poll(() => w1.url()).toContain(`fake=${S[`${ws} ${A} 파일`]}`);
  });

  test(`${W.name} 134 [정보 고치기] 답이 오기 전에 다른 학생을 엶: 앞 학생의 고치기 창이 뜨지 않고, 그 학생 것은 그 학생`, async ({ page }) => {
    await openAs(page, OWNER, `/${rec(ws, A)}`, 60_000);
    const b = page.getByRole("button", { name: "정보 고치기", exact: true }); test.skip(!await b.count(), "이 화면에는 [정보 고치기] 단추가 없음(학생 화면 틀이 고침)");
    const h = await hold(page, "studentGet"); await b.click(); await expect.poll(h.sent).toBe(1);
    await openKid(page, ws, B); h.free(); await late(page);
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 1500 });
    await b.click(); await expect(page.getByRole("dialog").getByLabel("이름", { exact: true })).toHaveValue(B);
  });

  test(`${W.name} 132 [생기부 목록에서 숨기기] 답이 오기 전에 다른 학생을 엶: 누른 학생만 숨고, 보는 학생의 단추는 그대로`, async ({ page }) => {
    await openAs(page, OWNER, `/${rec(ws, A)}`, 60_000);
    const h = await hold(page, "admRecordListHide"), b = page.getByRole("button", { name: "생기부 목록에서 숨기기", exact: true });
    await b.click(); await page.getByRole("dialog").getByRole("button", { name: "숨기기", exact: true }).click(); await expect.poll(h.sent).toBe(1);
    await openKid(page, ws, B); h.free();
    await expect(toasts(page)).toContainText(`${A} 학생을 생기부 목록에서 숨겼습니다`);
    await expect(b, "을은 그대로 [숨기기]").toBeEnabled(); await shot(page, `${ws}_132_숨긴뒤_다른학생`);
    const hid = await db`select s.name from admission.profiles p join people.student_tracks t on t.id = p.track_id join people.students s on s.id = t.student_id where p.diag_hidden_at is not null`;
    expect(hid.map((x) => x.name)).toEqual([A]);
    await openKid(page, ws, A); await page.getByRole("button", { name: "생기부 목록에 다시 보이기", exact: true }).click(); await expect(b).toBeVisible();
  });

  test(`${W.name} 153 숨긴 학생 [다시 보이기] 답이 오기 전에 다른 작업공간으로 옮김: 돌아오면 이 작업공간의 숨긴 학생`, async ({ page }) => {
    for (const w of BOTH) for (const n of [A, B]) { const r = ((await apiCall(S.rq, "admStudent", { student_id: S[`${w} ${n}`] }, tk, w)).regs as J[])[0]; await apiCall(S.rq, "admRecordListHide", { hidden: true, tracks: [{ track_id: r.id, ver: r.ver ?? 0 }] }, tk, w); }
    const card = page.getByLabel("숨긴 학생", { exact: true });
    try {
      await openAs(page, OWNER, `/#/${ws}/record/settings`, 60_000); await expect(card).toContainText(A);
      const h = await hold(page, "admRecordListHide"); await card.getByRole("button", { name: `${A} 다시 보이기` }).click(); await expect.poll(h.sent).toBe(1);
      await go(page, `#/${other(ws)}/home`); await late(page); h.free(); await late(page);
      await go(page, `#/${ws}/record/settings`); await expect(card).toContainText(B); await shot(page, `${ws}_153_돌아온뒤`);
      await rightList(page, ws, card); expect(await card.innerText(), "다시 보인 학생은 표에서 빠짐").not.toContain(A);
    } finally { await db`update admission.profiles set diag_hidden_at = null`; }
  });

  test(`${W.name} 128 끝낸 학생도 보기를 잇달아 켜고 끔(앞 답이 늦음): 마지막에 고른 대로 보임`, async ({ page }) => {
    const t = (await db`select id::int as id from people.student_tracks where student_id = ${S[`${ws} ${C}`]}`)[0].id; await db`update people.student_tracks set status = 'done' where id = ${t}`;
    try {
      await openAs(page, OWNER, `/#/${ws}/record`, 60_000); const tb = page.locator(".adm-list tbody"); await expect(tb).toContainText(A); await expect(tb).not.toContainText(C);
      const h = await hold(page, "admList", (b) => b.include_done === true), box = page.getByLabel("끝낸 학생도 보기").first(); await box.check(); await expect.poll(h.sent).toBe(1);
      await box.uncheck(); await late(page); h.free(); await late(page);
      await expect(tb).toContainText(A); await expect(tb, "끝낸 학생은 안 보임").not.toContainText(C);
    } finally { await db`update people.student_tracks set status = 'active' where id = ${t}`; }
  });

  test(`${W.name} 129 올리는 사이 다른 학생 화면으로 나가려 함: 묻고, 남으면 누른 학생에게 올라감`, async ({ page }) => {
    await openAs(page, OWNER, `/${rec(ws, A)}`, 60_000);
    await page.route("**/__fake_store/**", (r) => r.fulfill({ status: 200, body: "{}" }));
    const h = await hold(page, "admUploadUrl", () => true, () => ({ ok: true, path: "x/1.pdf", url: `${new URL(page.url()).origin}/__fake_store/1` })), add = await hold(page, "admRecordAdd", () => false, () => ({ ok: true, record_file_id: 1, job_id: null }));
    await page.getByRole("button", { name: /생기부 (다시 )?올리기/ }).first().click(); const d = ws === "weiz" ? page.getByRole("dialog") : page.locator("main, body").first(); // 작업공간 B 는 화면 안에서 올림
    if (ws === "weiz") await d.getByLabel("반영 학기").selectOption("A");
    await d.locator("input[type=file]").setInputFiles({ name: "가상 새 생기부.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상") });
    await d.getByRole("button", { name: "올리기", exact: true }).click(); await expect.poll(h.sent).toBe(1);
    await go(page, rec(ws, B)); await late(page); await shot(page, `${ws}_129_올리는중_옮김`);
    h.free(); await expect.poll(() => add.got.length).toBe(1);
    expect([add.got[0].student_id, add.got[0].ws], "누른 학생 · 누른 작업공간").toEqual([S[`${ws} ${A}`], ws]);
  });
}

test("작업공간 A 137 생기부 원본 숨기기 답이 오기 전에 다른 학생 · 다른 작업공간으로: 돌아오면 이 작업공간의 목록", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/record", 60_000); await expect(page.locator(".adm-list tbody")).toContainText(A);
  await openKid(page, "weiz", A);
  const h = await hold(page, "admRecordHide"); await files(page).getByRole("button", { name: `${A} 생기부.pdf 파일 관리` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "이 파일 숨기기" }).click(); await page.getByRole("dialog", { name: "이 파일 숨기기" }).getByRole("button", { name: "이 파일 숨기기" }).click(); await expect.poll(h.sent).toBe(1);
  await go(page, "#/yonsei/home"); await late(page); h.free(); await late(page);
  await go(page, "#/weiz/record"); await expect(page.locator(".adm-list tbody tr").first()).toBeVisible(); await shot(page, "weiz_137_돌아온뒤");
  const seen = await page.locator(".adm-list tbody").innerText(); // 이름은 두 작업공간이 같아 학교로 가림
  await rightList(page, "weiz", page.locator(".adm-list tbody")); expect(seen).not.toContain("가상달");
  await openKid(page, "weiz", A).catch(() => {}); await page.getByRole("button", { name: /숨긴 것 보기/ }).click(); await page.getByRole("button", { name: `${A} 생기부.pdf 다시 보이기` }).click(); await expect(files(page)).toContainText(`${A} 생기부.pdf`);
});

test("작업공간 A 135 · 136 진단 숨기기 · 다시 보이기 답이 오기 전에 다른 학생을 엶: 그 학생의 진단은 그대로", async ({ page }) => {
  await openAs(page, OWNER, `/${rec("weiz", A)}`, 60_000);
  let h = await hold(page, "admDiagHide"); await page.getByRole("button", { name: /이 진단 숨기기$/ }).click(); await page.getByRole("dialog").getByRole("button", { name: "이 진단 숨기기" }).click(); await expect.poll(h.sent).toBe(1);
  await openKid(page, "weiz", B); h.free(); await expect(toasts(page)).toContainText("숨겼습니다"); await late(page);
  await expect(page.getByRole("button", { name: /이 진단 숨기기$/ }), "을의 진단은 그대로").toHaveCount(1); await expect(page.getByLabel("숨긴 생기부·진단"), "을에는 숨긴 것이 없음").toHaveCount(0); await shot(page, "weiz_135_다른학생");
  const st = async () => (await db`select student_id::text as s from admission.diagnoses where status <> 'active'`).map((x) => x.s);
  expect(await st()).toEqual([S[`weiz ${A}`]]);
  await page.unrouteAll({ behavior: "wait" }); await openKid(page, "weiz", A);
  h = await hold(page, "admDiagHide"); await page.getByRole("button", { name: /숨긴 것 보기/ }).click(); await page.getByRole("button", { name: /진단 다시 보이기$/ }).click(); await expect.poll(h.sent).toBe(1);
  await openKid(page, "weiz", B); h.free(); await expect(toasts(page)).toContainText("다시 보이게"); await late(page);
  await expect(page.getByRole("button", { name: /이 진단 숨기기$/ })).toHaveCount(1); await expect(page.getByLabel("숨긴 생기부·진단")).toHaveCount(0); expect(await st()).toEqual([]);
});

const rep = (n: string, m = "teacher") => `${rec("weiz", n)}/report/${S[`${n} 진단`]}/${m}`;
test("작업공간 A 140 결과표를 잇달아 엶(앞 답이 늦음): 나중에 연 학생의 결과표", async ({ page }) => {
  await openAs(page, OWNER, `/${rec("weiz", A)}`, 60_000);
  const h = await hold(page, "admReport", (b) => b.diagnosis_id === S[`${A} 진단`]); await go(page, rep(A)); await expect.poll(h.sent).toBe(1);
  await go(page, rep(B)); await expect(page.locator(".dg .dg-page").first()).toContainText(B); h.free(); await late(page);
  await expect(page.locator(".dg .dg-page").first()).toContainText(B); await shot(page, "weiz_140_나중것");
  await go(page, rep(B, "parent")); await go(page, rep(B, "teacher")); await late(page); await expect(page.getByRole("tab", { name: "선생님용" })).toHaveAttribute("aria-selected", "true");
});
for (const how of ["다른 항목", "다른 학생"]) test(`작업공간 A 141 합격자 근거 답이 오기 전에 ${how}을 엶: 앞 항목의 창이 위에 뜨지 않음`, async ({ page }) => {
  await openAs(page, OWNER, `/${rep(A)}`, 60_000); await expect(page.locator(".dg .dg-page").first()).toBeVisible();
  const h = await hold(page, "admExemplars", (b) => b.no === 4); await page.locator('.dg-cell[data-no="4"]').click(); await expect.poll(h.sent).toBe(1);
  if (how === "다른 항목") { await page.locator('.dg-cell[data-no="8"]').click(); await expect(page.getByRole("dialog", { name: /^8\./ })).toBeVisible(); } else { await go(page, rep(B)); await expect(page.locator(".dg .dg-page").first()).toContainText(B); }
  h.free(); await late(page); await shot(page, `weiz_141_${how}`);
  await expect(page.getByRole("dialog", { name: /^4\./ }), "늦게 온 앞 항목의 창은 안 뜸").toHaveCount(0, { timeout: 1500 });
});
test("작업공간 A 143 조언을 다시 만드는 사이 다른 학생의 결과표로: 그 학생은 바쁨 표시 없음 · 결과표 그대로", async ({ page }) => {
  await openAs(page, OWNER, `/${rep(A)}`, 60_000);
  const h = await hold(page, "admAdviceRedo", () => true, () => ({ ok: true, job_id: "00000000-0000-4000-8000-000000000009" })), j = await hold(page, "admJobGet", () => false, (b) => ({ ok: true, job: { id: b.job_id, kind: "record_advice", status: "done", step: 1, steps: 1, message: "가상 조언 끝(갑)", error: null, result: {}, created_at: "", started_at: null, finished_at: null, now: "" } }));
  const b = page.getByRole("button", { name: "조언 다시 만들기" }); await b.click(); await page.getByRole("dialog").getByRole("button", { name: "다시 만들기" }).click(); await expect.poll(h.sent).toBe(1);
  await go(page, rep(B)); await expect(page.locator(".dg .dg-page").first()).toContainText(B); h.free(); await late(page); await page.waitForTimeout(3000);
  await expect(b, "을의 단추는 누를 수 있음").toBeEnabled(); await expect(page.locator(".dg .dg-page").first()).toContainText(B); expect(j.got.length, "을의 화면에서 갑의 진행을 묻지 않음").toBe(0);
});
test("작업공간 A 144 점수 근거를 잇달아 엶(앞 답이 늦음): 나중에 연 학생의 근거", async ({ page }) => {
  await db`update admission.diagnoses set total = 123 where id = ${S[`${B} 진단`]}`;
  await openAs(page, OWNER, `/${rec("weiz", A)}`, 60_000);
  const h = await hold(page, "admSciBasis", (b) => b.student_id === S[`weiz ${A}`]); await go(page, `${rec("weiz", A)}/basis`); await expect.poll(h.sent).toBe(1);
  await go(page, `${rec("weiz", B)}/basis`); await expect(page.locator(".loading")).toHaveCount(0); const main = page.locator("main, .main, .content").first(), was = await main.innerText();
  h.free(); await late(page); expect(await main.innerText(), "늦게 온 갑의 근거로 바뀌지 않음").toBe(was); await shot(page, "weiz_144_나중것");
});

// ── 여러 명 한 번에 ──
const jobOf = (b: J) => ({ ok: true, job: { id: b.job_id, kind: "record_diag", status: "done", step: 2, steps: 2, message: "가상 끝", error: null, result: { plan: ["extract", "advice"], diagnosis_id: 4321, total: 200, advice: "done" }, created_at: "", started_at: null, finished_at: null, now: "" } });
const noDiag = () => db`delete from admission.diagnoses`; // 지면 일꾼이 다시 떠서 자료를 새로 넣으므로 시험마다
const jid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
test("작업공간 A 146 학기로 거른 채 [모두 고르기] · 진단: 보이는 학생만 고르고 진단함", async ({ page }) => {
  await noDiag();
  await openAs(page, OWNER, "/#/weiz/record/bulk", 60_000); const card = page.getByLabel("올린 생기부 진단"); await expect(card.locator("tbody tr")).toHaveCount(3);
  const st = await hold(page, "admDiagStart", () => false, (b) => ({ ok: true, job_id: jid(b.record_file_id) })); await hold(page, "admJobGet", () => false, jobOf);
  await card.getByLabel("학기 고르기").selectOption("B"); await expect(card.locator("tbody tr")).toHaveCount(1);
  await card.getByLabel("모두 고르기").check(); await expect(card.getByRole("button", { name: "고른 1명 진단" })).toBeEnabled();
  await card.getByRole("button", { name: "고른 1명 진단" }).click(); await page.getByRole("dialog", { name: "일괄 진단" }).getByRole("button", { name: "확인" }).click();
  await expect(page.getByRole("dialog", { name: "진단 끝" })).toContainText("끝남 1명", { timeout: 25_000 }); expect(st.got.map((b) => b.record_file_id)).toEqual([S[`weiz ${C} 파일`]]);
});
test("작업공간 A 146 모두 고른 뒤 학기로 거름: 단추의 수와 진단하는 학생이 보이는 줄과 같음", async ({ page }) => {
  await noDiag();
  await openAs(page, OWNER, "/#/weiz/record/bulk", 60_000); const card = page.getByLabel("올린 생기부 진단"); await expect(card.locator("tbody tr")).toHaveCount(3);
  await card.getByLabel("모두 고르기").check(); await expect(card.getByRole("button", { name: "고른 3명 진단" })).toBeEnabled();
  await card.getByLabel("학기 고르기").selectOption("B"); await expect(card.getByRole("button", { name: "고른 1명 진단" })).toBeEnabled(); await shot(page, "weiz_146_고른뒤_거름");
});
test("작업공간 A 146 진단이 도는 사이 학기 고르기를 바꿈: 끝 알림의 수는 진단한 수", async ({ page }) => {
  await noDiag();
  await openAs(page, OWNER, "/#/weiz/record/bulk", 60_000); const card = page.getByLabel("올린 생기부 진단"); await expect(card.locator("tbody tr")).toHaveCount(3);
  const h = await hold(page, "admDiagStart", (b) => b.record_file_id === S[`weiz ${A} 파일`], (b) => ({ ok: true, job_id: jid(b.record_file_id) })); await hold(page, "admJobGet", () => false, jobOf);
  await card.getByLabel("학기 고르기").selectOption("A"); await card.getByLabel("모두 고르기").check(); await card.getByRole("button", { name: "고른 2명 진단" }).click(); await page.getByRole("dialog", { name: "일괄 진단" }).getByRole("button", { name: "확인" }).click(); await expect.poll(h.sent).toBe(1);
  await card.getByLabel("학기 고르기").selectOption("B"); h.free();
  const end = page.getByRole("dialog", { name: "진단 끝" }); await expect(end).toBeVisible({ timeout: 25_000 }); await shot(page, "weiz_146_도는사이_거름"); await expect(end, "진단한 두 명").toContainText("끝남 2명", { timeout: 1500 });
});
test("작업공간 A 146 실패가 안 보이는 학기에만 있음: [실패·중지된 것 다시 진단]은 눌리지 않고, 그 학기로 돌아오면 그 학생만 다시 진단함", async ({ page }) => {
  await noDiag(); let bad = true;
  await openAs(page, OWNER, "/#/weiz/record/bulk", 60_000); const card = page.getByLabel("올린 생기부 진단"), again = card.getByRole("button", { name: "실패·중지된 것 다시 진단" }), stage = card.getByLabel("학기 고르기"); await expect(card.locator("tbody tr")).toHaveCount(3);
  const h = await hold(page, "admDiagStart", () => false, (b) => (bad && b.record_file_id === S[`weiz ${A} 파일`] ? { ok: false, error: "가상으로 실패" } : { ok: true, job_id: jid(b.record_file_id) })); await hold(page, "admJobGet", () => false, jobOf);
  await stage.selectOption("A"); await card.getByLabel("모두 고르기").check(); await card.getByRole("button", { name: "고른 2명 진단" }).click(); await page.getByRole("dialog", { name: "일괄 진단" }).getByRole("button", { name: "확인" }).click();
  const end = page.getByRole("dialog", { name: "진단 끝" }); await expect(end).toContainText("다시 해야 함 1명", { timeout: 25_000 }); await end.getByRole("button", { name: "확인" }).click(); await expect(again).toBeEnabled();
  await stage.selectOption("B"); await shot(page, "weiz_146_다른학기_실패"); await expect(again, "보이는 줄에 실패한 학생이 없음").toBeDisabled();
  await stage.selectOption("A"); bad = false; const n = h.got.length; await again.click(); await expect(end).toBeVisible({ timeout: 25_000 }); expect(h.got.slice(n).map((b) => b.record_file_id)).toEqual([S[`weiz ${A} 파일`]]);
});
test("작업공간 A 146 진단이 도는 사이 다른 작업공간으로 옮김: 남은 학생도 누른 작업공간으로 감", async ({ page }) => {
  await noDiag();
  await openAs(page, OWNER, "/#/weiz/record/bulk", 60_000); const card = page.getByLabel("올린 생기부 진단"); await expect(card.locator("tbody tr")).toHaveCount(3);
  const h = await hold(page, "admDiagStart", () => true, (b) => ({ ok: true, job_id: jid(b.record_file_id) })); await hold(page, "admJobGet", () => false, jobOf);
  await card.getByLabel("모두 고르기").check(); await card.getByRole("button", { name: "고른 3명 진단" }).click(); await page.getByRole("dialog", { name: "일괄 진단" }).getByRole("button", { name: "확인" }).click(); await expect.poll(h.sent).toBe(1);
  await go(page, "#/yonsei/record"); await late(page); h.free(); await expect.poll(() => h.got.length, { timeout: 25_000 }).toBe(3); expect(h.got.map((b) => b.ws)).toEqual(["weiz", "weiz", "weiz"]);
});

// ── 합격한 학생 목록 · 지난 작업 보기 ──
test("작업공간 A 148 찾기로 거른 채 [합격한 학생 목록에 넣기]: 안 보이는 학생까지 넣으면 몇 명인지 먼저 물음 · 답이 늦은 사이 옮겨도 돌아오면 그대로", async ({ page }) => {
  for (const n of [A, B]) { const t = (await db`select id::int as id from people.student_tracks where student_id = ${S[`weiz ${n}`]}`)[0].id; await db`insert into admission.profiles (track_id, result_1st, result_2nd, result_final) values (${t}, '합', '합', '합') on conflict (track_id) do update set result_final = '합'`; }
  await openAs(page, OWNER, "/#/weiz/record/cases", 60_000); const list = page.getByRole("table", { name: "합격한 학생 목록" }); await expect(list).toContainText(B);
  await page.getByRole("searchbox").first().fill(A); await expect(list).not.toContainText(B);
  const h = await hold(page, "admExAutoFill", (b) => !b.dry); await page.getByRole("button", { name: "합격한 학생 목록에 넣기" }).click();
  const d = page.getByRole("dialog", { name: "합격한 학생 목록에 넣기" }); await shot(page, "weiz_148_거른채_물음"); await expect(d, "안 보이는 학생까지의 수").toContainText("2명"); await d.getByRole("button", { name: "등록", exact: true }).click(); await expect.poll(h.sent).toBe(1);
  await go(page, "#/yonsei/home"); await late(page); h.free(); await late(page); await go(page, "#/weiz/record/cases"); await expect(list).toContainText(A); await expect(page.getByRole("searchbox").first(), "찾던 이름이 그대로").toHaveValue(A); await page.getByRole("searchbox").first().fill(""); await expect(list).toContainText(B); await shot(page, "weiz_148_돌아온뒤");
  expect((await db`select count(*)::int as n from admission.exemplar_files where source = 'auto'`)[0].n).toBe(2);
});
test("작업공간 A 148 넣을 학생을 세는 사이 다른 메뉴로 옮김: 옮긴 화면에 물음이 뜨지 않고, 아무도 넣지 않음 · 돌아와 다시 누를 수 있음", async ({ page }) => {
  await db`delete from admission.exemplar_files where source = 'auto'`; for (const n of [A, B]) { const t = (await db`select id::int as id from people.student_tracks where student_id = ${S[`weiz ${n}`]}`)[0].id; await db`insert into admission.profiles (track_id, result_1st, result_2nd, result_final) values (${t}, '합', '합', '합') on conflict (track_id) do update set result_final = '합'`; }
  await openAs(page, OWNER, "/#/weiz/record/cases", 60_000); const put = page.getByRole("button", { name: "합격한 학생 목록에 넣기" }), h = await hold(page, "admExAutoFill", (b) => b.dry === true);
  await put.click(); await expect.poll(h.sent).toBe(1); await go(page, "#/weiz/students"); await late(page); h.free(); await late(page); await shot(page, "weiz_148_세는사이_옮김"); await expect(page.locator("dialog[open]"), "옮긴 화면에 물음이 없음").toHaveCount(0); expect(h.got).toHaveLength(1);
  await go(page, "#/weiz/record/cases"); await expect(put).toBeEnabled(); await put.click(); await expect(page.getByRole("dialog", { name: "합격한 학생 목록에 넣기" })).toContainText("2명");
});
test("작업공간 A 140 결과표에서 [다음 학생 ▶]을 잇달아 누름(앞 답이 늦음): 주소의 학생과 종이의 학생이 같음", async ({ page }) => {
  await putDiag();
  await openAs(page, OWNER, "/#/weiz/record", 60_000); await late(page); const next = page.getByRole("link", { name: "다음 학생 ▶" }), paper = page.locator("dialog.bv .dg .dg-page").first(); await go(page, `#/weiz/record?v=r.${S[`weiz ${A}`]}.${S[`${A} 진단`]}.teacher`); await expect(paper).toContainText(A); await expect(next).toBeVisible();
  const h = await hold(page, "admReport"); await next.click(); await expect.poll(h.sent).toBe(1); if (await next.count()) await next.click(); else await page.getByRole("link", { name: "◀ 앞 학생" }).click(); await late(page); h.free(); await late(page); await shot(page, "weiz_140_잇달아넘김");
  const id = Number(/v=r\.[^.]+\.(\d+)/.exec(decodeURIComponent(page.url()))?.[1]), n = [A, B, C].find((x) => S[`${x} 진단`] === id)!; expect(n).toBeTruthy(); await expect(paper).toContainText(n);
});
for (const ws of ["weiz"] as const) test(`${WS[ws].name} 151 지난 작업의 기간을 잇달아 바꿈(앞 답이 늦음): 나중에 고른 기간의 목록`, async ({ page }) => {
  await openAs(page, OWNER, `/#/${ws}/record/reclog`, 60_000); const row = (d: number) => ({ ok: true, more: false, rows: [{ at: "2026-12-01T00:00:00Z", what: "upload", label: `가상 ${d}일 것`, status: "done", error: "", student_id: null, name: null, name_no: null, file_name: "", center_id: null, stage: null, by_name: "" }] });
  const h = await hold(page, "admRecLog", (b) => b.days === 7, (b) => row(b.days)); const sel = page.getByLabel("기간", { exact: true }); await sel.selectOption("7"); await expect.poll(h.sent).toBe(1);
  await sel.selectOption("90"); await expect(page.locator("tbody")).toContainText("가상 90일 것"); h.free(); await late(page); await expect(page.locator("tbody")).toContainText("가상 90일 것"); await expect(page.locator("tbody")).not.toContainText("가상 7일 것");
});

test("작업공간 A 센터가 없는 학생의 결과표(선생님용 · 학부모용): 이름 옆에 글자 없는 빈 칸이 나오지 않음", async ({ page }) => {
  await putDiag();
  expect((await db`select center_id from people.students where id = ${S[`weiz ${A}`]}`)[0].center_id, "센터 없는 학생").toBeNull();
  await openAs(page, OWNER, `/${rep(A, "teacher")}`, 60_000);
  for (const m of ["teacher", "parent"]) {
    await go(page, rep(A, m)); await expect(page.getByRole("tab", { name: m === "teacher" ? "선생님용" : "학부모용", exact: true })).toHaveAttribute("aria-selected", "true"); const pill = page.locator(".dg .dg-stu .dg-pill"); await expect(pill.first()).toBeVisible(); await shot(page, `weiz_140_센터없음_${m}`);
    const all = await pill.evaluateAll((L) => L.map((x) => x.textContent!.trim())); expect(all.length).toBeGreaterThan(0); expect(all, m).not.toContain("");
  }
});
