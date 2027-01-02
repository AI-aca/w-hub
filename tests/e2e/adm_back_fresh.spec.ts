// 입시 화면을 열어 두고 다른 메뉴에 다녀옴(할 일 목록 116 · 118번과 같은 꼴): 그사이 다른 분이 바꾼 값이 새로 고치지 않아도 보이는지.
//   새로 받는 동안 보이던 것은 그대로이고, 그사이 치기 시작한 글은 덮지 않는다. '다른 분'은 서버에 바로 보낸 저장(또는 DB)이다. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Locator, type Page } from "@playwright/test";
import { DEFAULT_SCORING, gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score";
import { makeExtract, rng } from "../server/wadmission/gen";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_back_fresh"), A = "가상다녀갑", B = "가상다녀을";
const WS = { weiz: { name: "작업공간 A", s1: "가상다녀과학고" }, yonsei: { name: "작업공간 B", s1: "가상다녀외고" } } as const;
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[], Y = 2028;
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

let tk = "";
const call = (ws: Ws, a: string, b: J = {}) => apiCall(S.rq, a, b, tk, ws), kind = (ws: Ws): J => (ws === "weiz" ? { kind: "sci" } : {});
const school = (ws: Ws, n: string) => call(ws, "admEssaySchoolSave", { school_name: n, school_year: null, include_spaces: true, questions: [{ label: "가상 문항", content: "가상 내용", limit_chars: 800, details: [] }] });
const mat = (ws: Ws, f: string) => db`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_path, file_size, created_by) values (${ws}, 'guide', ${WS[ws].s1}, ${f}, ${`guide/${crypto.randomUUID()}.pdf`}, 1000, ${OWNER})`;
const prompt = (ws: Ws, k: string, v: number) => db`insert into ai.prompts (workspace_id, area, key, version, content) values (${ws}, 'admission', ${k}, ${v}, ${`가상 지시문 ${v}`})`;
const asgSave = async (t: string) => { const g = ((await call("yonsei", "admAsgSettings")).sets as J[]).find((x) => x.school_year === Y); await call("yonsei", "admAsgSave", { school_year: Y, sig: g?.sig ?? "", items: [{ label: "공통과제 1", content: t }] }); };
const ciqSave = async (t: string) => { const g = ((await call("yonsei", "admCiqGet", { school_year: Y })).groups as J[]).find((x) => x.school_name === "전체"); await call("yonsei", "admCiqSave", { school_year: Y, school_name: "전체", questions: [t], exclude_common: false, sig: g?.sig ?? "|0" }); };
const smsSave = async (ws: Ws, notice: string) => call(ws, "admSmsNoticeSave", { notice, base_at: (await call(ws, "admSciSettings")).updated_at ?? "" });
const goalSave = async (target: number) => { const d = await call("weiz", "admSettings"); await call("weiz", "admScoringSave", { target, cutoffs: d.scoring.cutoffs, base_at: d.scoring_at ?? "" }); };
test.beforeAll(async () => {
  test.setTimeout(180_000); resetDb(); await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  const rq = S.rq = await rqNew.newContext(); tk = await token(rq, OWNER, "원장");
  for (const ws of BOTH) {
    await school(ws, WS[ws].s1); await mat(ws, "2027 가상처음 요강.pdf"); await smsSave(ws, "가상 처음 문자 글"); for (const k of ["common", "essay_help", "iq_ps"]) await prompt(ws, k, 1000);
    for (const n of [A, B]) {
      const id = S[`${ws} ${n}`] = (await call(ws, "studentSave", { name: n, school_name: "가상중학교" })).id; await call(ws, "studentTrackSave", { student_id: id, school_year: Y });
      const r = ((await call(ws, "admList")).rows as J[]).find((x) => x.student_id === id)!; S[`${ws} ${n} 등록`] = r.track_id; await call(ws, "admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: WS[ws].s1 });
    }
    await call(ws, "admMockDaySave", { school_year: Y, ...kind(ws), day_date: "2027-07-20", category: "", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["가상면접관"] });
  }
  await db`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content, created_by) values ('weiz', null, 'sci_research', 'text', '', '가상 처음 문장으로 물을 관찰함', ${OWNER})`;
  await asgSave("가상 처음 과제"); await ciqSave("가상 처음 질문");
  const file = async (n: string, status: string) => (await db`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by, status)
    values (${S[`weiz ${A}`]}, 'A', ${`${S[`weiz ${A}`]}/${crypto.randomUUID()}.pdf`}, ${n}, 1000, ${"가상 읽은 글 ".repeat(40)}, now(), ${OWNER}, ${status}) returning id::int as id`)[0].id as number;
  const f = await file("가상 지금 생기부.pdf", "active"); await file("가상 숨긴 처음.pdf", "archived"); S.hide = () => file("가상 숨긴 나중.pdf", "archived");
  const ex = makeExtract(rng(63), true), s: J = { ...scoreByStage(ex, "A", DEFAULT_SCORING), gate: gateByStage(ex, "A") };
  S.diag = (await db`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, scores_json, model, created_by, status) values (${S[`weiz ${A}`]}, ${f}, 'A', ${s.currentTotal}, 'pass', ${db.json(s as never)}, 'test-model', ${OWNER}, 'active') returning id::int as id`)[0].id;
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h), main = (p: Page) => p.locator("main.main");
/** 다른 메뉴(학생)에 다녀오는 길: 가서 그 메뉴가 열린 것을 봄 */
const away = async (p: Page, ws: Ws) => { await go(p, `#/${ws}/students`); await expect(p.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "학생", exact: true })).toHaveAttribute("aria-current", "page"); await expect(main(p)).toContainText(A); };

interface Case { name: string; at: string; wss: readonly Ws[]; read: string; seen: (p: Page) => Locator; was: string | RegExp; now: string | RegExp; change: (ws: Ws) => Promise<unknown>; value?: boolean; open?: (p: Page) => Promise<void> }
const one = (L: Ws[]) => L, A_ONLY = one(["weiz"]), B_ONLY = one(["yonsei"]);
const promptRow = (name: RegExp) => (p: Page) => p.getByRole("table", { name: "AI 지시문 목록" }).getByRole("row", { name });
const CASES: Case[] = [
  { name: "입학요강", at: "apply/materials", wss: BOTH, read: "admMatList", seen: main, was: "가상처음 요강", now: "가상나중 요강", change: (ws) => mat(ws, "2027 가상나중 요강.pdf") },
  { name: "모의면접 일정", at: `interview/mock?y=${Y}&kind=sci`, wss: BOTH, read: "admMockGet", seen: (p) => p.getByLabel(/ 09:00 가상면접관 학생$/), was: "", now: /.+/, value: true,
    change: async (ws) => call(ws, "admMockSlotSave", { day_id: (await db`select id::int as id from admission.mock_interview_days where workspace_id = ${ws}`)[0].id, slot_time: "09:00", interviewer: "가상면접관", slot_id: "", ver: 0, student_id: S[`${ws} ${B}`] }) },
  { name: "합격생 생기부 문장", at: "record/exemplars", wss: A_ONLY, read: "admExList", seen: (p) => p.getByLabel("저장된 문장"), was: "가상 처음 문장", now: "가상 나중 문장",
    change: () => db`update admission.exemplars set content = '가상 나중 문장으로 별을 관찰함', ver = ver + 1 where content like '가상 처음%'` },
  { name: "생기부 설정의 목표 점수", at: "record/settings", wss: A_ONLY, read: "admSettings", seen: (p) => p.getByLabel("목표 점수", { exact: true }), was: /^(?!333$).+/, now: "333", value: true, change: () => goalSave(333) },
  { name: "생기부 설정의 AI 지시문", at: "record/settings", wss: BOTH, read: "admSettings", seen: (p) => p.getByRole("table", { name: "AI 지시문 목록" }), was: "1000번째 글", now: "1001번째 글", change: (ws) => prompt(ws, "common", 1001) },
  { name: "생기부 설정의 숨긴 학생", at: "record/settings", wss: BOTH, read: "admRecordListHidden", seen: (p) => p.getByLabel("숨긴 학생", { exact: true }), was: "숨긴 학생이 없습니다", now: B,
    change: async (ws) => { const r = ((await call(ws, "admList")).rows as J[]).find((x) => x.student_id === S[`${ws} ${B}`])!; await call(ws, "admRecordListHide", { hidden: true, tracks: [{ track_id: r.track_id, ver: r.ver }] }); } },
  { name: "자소서 설정의 학교별 문항", at: "essay/settings", wss: BOTH, read: "admSciSettings", seen: main, was: /가상다녀(과학고|외고)/, now: "가상나중고", change: (ws) => school(ws, "가상나중고") },
  { name: "면접 설정의 예상질문 지시문", at: "interview/settings", wss: A_ONLY, read: "admSettings", seen: (p) => p.getByRole("table", { name: "AI 지시문 목록" }), was: "1000번째 글", now: "1001번째 글", change: (ws) => prompt(ws, "iq_ps", 1001) },
  { name: "면접 설정의 공통면접질문", at: "interview/settings", wss: B_ONLY, read: "admCiqGet", seen: (p) => p.getByLabel("1번째 질문", { exact: true }), was: "가상 처음 질문", now: "가상 나중 질문", value: true, change: () => ciqSave("가상 나중 질문") },
  { name: "공통과제", at: `interview/assign?y=${Y}`, wss: B_ONLY, read: "admAsgSettings", seen: (p) => p.getByLabel("1번째 과제 내용"), was: "가상 처음 과제", now: "가상 나중 과제", value: true, change: () => asgSave("가상 나중 과제") },
  { name: "지원·합격 설정의 문자 글", at: "apply/settings", wss: BOTH, read: "admSciSettings", seen: (p) => p.getByLabel("학생에게 보낼 문자 글", { exact: true }).locator("visible=true").and(p.locator("textarea")), was: "가상 처음 문자 글", now: "가상 나중 문자 글", value: true, change: (ws) => smsSave(ws, "가상 나중 문자 글") },
  { name: "학생 화면의 숨긴 생기부·진단", at: "record/<갑>", wss: A_ONLY, read: "admHiddenList", seen: (p) => p.getByLabel("숨긴 생기부·진단", { exact: true }), was: "가상 숨긴 처음", now: "가상 숨긴 나중", change: () => S.hide(), open: (p) => p.getByRole("button", { name: /^숨긴 것 보기/ }).click() },
  { name: "학생 화면의 결과 요약", at: "record/<갑>", wss: A_ONLY, read: "admDiagGet", seen: (p) => p.getByLabel("결과 요약", { exact: true }), was: "조언이 아직 없습니다", now: "가상 나중 총평", change: () => db`update admission.diagnoses set advice_json = ${db.json({ summary: "가상 나중 총평", itemAdvice: [], roadmap: [], finalChecks: [] })} where id = ${S.diag}` },
];
for (const c of CASES) for (const ws of c.wss) test(`${WS[ws].name} ${c.name}: 다른 메뉴에 다녀오는 사이 다른 분이 바꾼 것이 보이고, 받는 동안 보이던 것이 비지 않음`, async ({ page: p }) => {
  const at = `${ws}/${c.at.replace("<갑>", S[`${ws} ${A}`])}`, has = (v: string | RegExp) => (c.value ? expect(c.seen(p)).toHaveValue(v) : expect(c.seen(p)).toContainText(v));
  await openAs(p, OWNER, `/#/${at}`, 60_000); await c.open?.(p); await has(c.was);
  await away(p, ws); await c.change(ws); const h = await holdNext(p, c.read);
  await go(p, `#/${at}`); await has(c.was); await expect(main(p).locator(".loading")).toHaveCount(0); await shot(p, `${ws}_${c.name}_1받는중`); h.free();
  await has(c.now); await shot(p, `${ws}_${c.name}_2받은뒤`); expect(h.held(), "돌아와서 새로 받음").toBe(true);
});

// 돌아와서 새 값이 오기 전에 글을 치기 시작함: 친 글이 남고, 저장하면 다른 분 것을 덮지 않고 알림
const TYPED: { name: string; at: string; ws: Ws; read: string; box: (p: Page) => Locator; text: string; change: () => Promise<unknown>; save: (p: Page) => Locator; kept: () => Promise<string>; other: string; number?: boolean }[] = [
  { name: "문자 글", at: "apply/settings", ws: "weiz", read: "admSciSettings", box: (p) => p.locator("textarea[aria-label='학생에게 보낼 문자 글']"), text: "내가 치던 가상 글", change: () => smsSave("weiz", "다른 분 가상 글"), other: "다른 분 가상 글",
    save: (p) => p.getByRole("button", { name: "저장", exact: true }), kept: async () => (await call("weiz", "admSciSettings")).sms_notice },
  { name: "목표 점수", at: "record/settings", ws: "weiz", read: "admSettings", box: (p) => p.getByLabel("목표 점수", { exact: true }), text: "222", change: () => goalSave(344), other: "344", save: (p) => p.getByLabel(/^목표 점수 · /).getByRole("button", { name: "저장", exact: true }), kept: async () => String((await call("weiz", "admSettings")).scoring.target) },
  { name: "공통과제", at: `interview/assign?y=${Y}`, ws: "yonsei", read: "admAsgSettings", box: (p) => p.getByLabel("1번째 과제 내용"), text: "내가 치던 가상 과제", change: () => asgSave("다른 분 가상 과제"), other: "다른 분 가상 과제", save: (p) => p.getByRole("button", { name: "저장", exact: true }),
    kept: async () => ((await call("yonsei", "admAsgSettings")).sets as J[]).find((x) => x.school_year === Y)!.items[0].content },
  { name: "공통면접질문", at: "interview/settings", ws: "yonsei", read: "admCiqGet", box: (p) => p.getByLabel("1번째 질문", { exact: true }), text: "내가 치던 가상 질문", change: () => ciqSave("다른 분 가상 질문"), other: "다른 분 가상 질문", save: (p) => p.getByRole("button", { name: "저장", exact: true }),
    kept: async () => ((await call("yonsei", "admCiqGet", { school_year: Y })).groups as J[]).find((x) => x.school_name === "전체")!.questions[0] },
];
for (const c of TYPED) test(`${WS[c.ws].name} ${c.name}: 돌아와 새 값이 오기 전에 친 글이 남고, 저장하면 다른 분 것을 덮지 않고 알림`, async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${c.ws}/${c.at}`, 60_000); await expect(c.box(p)).toBeVisible(); await away(p, c.ws); await c.change(); const h = await holdNext(p, c.read);
  await go(p, `#/${c.ws}/${c.at}`); await expect.poll(h.held).toBe(true); await c.box(p).fill(c.text); h.free(); await p.waitForTimeout(1200); await expect(c.box(p), "친 글이 남음").toHaveValue(c.text);
  await c.save(p).click(); const d = p.getByRole("dialog"); if (await d.getByRole("button", { name: "저장", exact: true }).isVisible().catch(() => false)) await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(main(p)).toContainText("덮어쓰지 않"); await shot(p, `${c.ws}_친글_${c.name}`); expect(await c.kept(), "다른 분이 바꾼 것이 그대로").toBe(c.other);
});

test("작업공간 A 자소서 설정: 다른 분이 문자 글을 고친 뒤 학교를 저장함: 쓰지도 않은 문자 글을 두고 '저장하지 않은 글이 있다'고 묻지 않음", async ({ page: p }) => {
  await openAs(p, OWNER, "/#/weiz/essay/settings", 60_000); await expect(main(p)).toContainText(WS.weiz.s1); await smsSave("weiz", "다른 분이 고친 가상 문자 글");
  await p.getByRole("button", { name: new RegExp(`^${WS.weiz.s1} .*고치기$`) }).first().click(); const d = p.getByRole("dialog"); await expect(d).toBeVisible();
  const h = p.waitForResponse((r) => (r.request().postDataJSON() as J | null)?.action === "admSciSettings"); await d.getByRole("button", { name: "자소서 문항 저장", exact: true }).click(); await h; await expect(d).toHaveCount(0);
  await go(p, "#/weiz/apply/settings"); await p.waitForTimeout(1000); await shot(p, "weiz_문자글_물음"); await expect(d).toHaveCount(0); await expect(p.locator("textarea[aria-label='학생에게 보낼 문자 글']")).toHaveValue("다른 분이 고친 가상 문자 글");
});

// ── 할 일 목록 143번: 보던 것이 새로 받은 자료에 없으면 다른 것으로 넘어가지 않고 그 자리에 머물며 알린다 ──
test("작업공간 A 학생 화면: 보던 진단을 그사이 다른 분이 숨김: 다른 진단의 요약으로 넘어가지 않고 알림. 다시 고르면 보임", async ({ page: p }) => {
  const id = (await db`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, scores_json, model, created_by, status) select student_id, record_file_id, stage, 11, gate_status, scores_json, model, created_by, 'active' from admission.diagnoses where id = ${S.diag} returning id::int as id`)[0].id;
  const at = `#/weiz/record/${S[`weiz ${A}`]}`, rows = p.getByLabel("진단 기록", { exact: true }).locator("tbody tr"), told = p.getByTestId("diag-gone"), sum = p.getByLabel("결과 요약", { exact: true });
  await openAs(p, OWNER, `/${at}`, 60_000); await expect(rows).toHaveCount(2); await expect(sum).toBeVisible(); await expect(rows.first()).toHaveClass(/on/); await away(p, "weiz"); await call("weiz", "admDiagHide", { diagnosis_id: id, hidden: true });
  await go(p, at); await expect(told).toContainText("삭제되었거나 숨겨졌습니다. 위 진단 기록에서 다시 골라 주세요."); await expect(rows).toHaveCount(1); await expect(sum).toHaveCount(0); await shot(p, "weiz_진단_숨겨짐");
  await away(p, "weiz"); await go(p, at); await expect(told, "또 다녀와도 그대로").toBeVisible(); await rows.first().locator("[data-act=diag-summary]").click(); await expect(sum).toBeVisible(); await expect(told).toHaveCount(0);
});

const val = (p: Page, n: string) => p.locator(".content, .head").getByLabel(n, { exact: true }).locator("visible=true").first();
for (const ws of BOTH) test(`${WS[ws].name} 거르는 칸: 고른 연도 · 학교 · 학년도가 새 목록에서 빠져도 고른 값이 그대로 보임(다른 것의 줄이 보이지 않음)`, async ({ page: p }) => {
  const rare = ws === "weiz" ? "가상빠질영재학교" : "가상빠질외고", file = "2031 가상빠질 요강.pdf";
  await db`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_path, file_size, created_by) values (${ws}, 'guide', ${rare}, ${file}, ${`guide/${crypto.randomUUID()}.pdf`}, 1000, ${OWNER})`;
  await openAs(p, OWNER, `/#/${ws}/apply/materials`, 60_000); await expect(main(p)).toContainText(file); await val(p, "연도").selectOption("2031"); await val(p, "학교").selectOption(rare); await expect(main(p)).toContainText("파일 1개");
  await away(p, ws); await db`delete from admission.materials where workspace_id = ${ws} and file_name = ${file}`; await go(p, `#/${ws}/apply/materials`); await expect(main(p)).toContainText("파일 0개"); await expect(val(p, "연도")).toHaveValue("2031"); await expect(val(p, "학교")).toHaveValue(rare); await shot(p, `${ws}_자료_고른값`);
  const sc = async () => ((await call(ws, "admSciSettings")).schools as J[]).find((x) => x.school_name === rare); await call(ws, "admEssaySchoolSave", { school_name: rare, school_year: 2031, include_spaces: true, questions: [{ label: "가상 문항", content: "가상 내용", limit_chars: 800, details: [] }] });
  const tab = p.getByRole("tab", { name: "2031학년도", exact: true }); await go(p, `#/${ws}/essay/settings`); await tab.click(); await expect(main(p)).toContainText(rare); await away(p, ws); const s = await sc(); await call(ws, "admEssaySchoolDelete", { id: s!.id, ver: s!.ver });
  await go(p, `#/${ws}/essay/settings`); await expect(main(p)).toContainText("문항을 정한 학교가 없습니다."); await expect(tab).toHaveAttribute("aria-selected", "true"); await shot(p, `${ws}_문항_고른학년도`);
  const aim = async (t: string) => { const r = ((await call(ws, "admList")).rows as J[]).find((x) => x.student_id === S[`${ws} ${A}`])!; await call(ws, "admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: t }); };
  await aim(rare); await go(p, `#/${ws}/essay?y=all`); const pick = p.getByLabel("지원학교", { exact: true }).locator("visible=true").first(); await pick.selectOption(rare); await expect(main(p).locator("tbody tr", { hasText: A })).toHaveCount(1); await away(p, ws); await aim(WS[ws].s1);
  await go(p, `#/${ws}/essay?y=all&sc=${encodeURIComponent(rare)}`); await expect(main(p).locator("tbody tr", { hasText: A })).toHaveCount(0); await expect(pick).toHaveValue(rare); await shot(p, `${ws}_지원학교_고른값`);
});

// 보던 것이 새로 받은 목록에서 빠짐(할 일 목록 143번): '모든 학교 질문'으로 넘어가면 그 학교에 쓰려던 질문이 모든 학교에 들어간다
test("작업공간 B 면접 설정의 공통면접질문: 보던 학교를 다른 분이 삭제하면 '모든 학교 질문'으로 넘어가지 않고 알림", async ({ page: p }) => {
  const gone = "가상사라질외고", sel = p.getByRole("combobox", { name: "공통면접질문 학교", exact: true }), at = "#/yonsei/interview/settings"; await school("yonsei", gone);
  await openAs(p, OWNER, `/${at}`, 60_000); await sel.selectOption(gone); await expect(main(p)).toContainText(`${gone} 질문이 없습니다`);
  await away(p, "yonsei"); const s = ((await call("yonsei", "admSciSettings")).schools as J[]).find((x) => x.school_name === gone)!; await call("yonsei", "admEssaySchoolDelete", { id: s.id, ver: s.ver });
  const h = await holdNext(p, "admCiqGet"); await go(p, at); await expect.poll(h.held).toBe(true); h.free(); await p.waitForTimeout(1200); await shot(p, "yonsei_학교빠짐");
  await expect(sel, "보던 학교 그대로").toHaveValue(gone); await expect(p.getByTestId("ciq-gone")).toHaveText(`보던 학교(${gone})가 삭제되었거나 꺼졌습니다. 다시 골라 주세요.`); await expect(p.getByRole("button", { name: "+ 1문항" }), "쓸 수 없음").toBeDisabled();
  await sel.selectOption("전체"); await expect(p.getByTestId("ciq-gone")).toHaveCount(0); await expect(p.getByRole("button", { name: "+ 1문항" })).toBeEnabled();
});
test("작업공간 A 학생 화면의 결과 요약: 보던 진단을 다른 분이 숨긴 뒤 이 화면에서 다른 것을 저장해도 다른 진단으로 넘어가지 않고 알림", async ({ page: p }) => {
  const id = (await db`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, scores_json, model, created_by, status, created_at) select student_id, record_file_id, stage, total, gate_status, scores_json, model, created_by, 'active', now() - interval '3 days' from admission.diagnoses where id = ${S.diag} returning id::int as id`)[0].id as number;
  const sum = p.getByLabel("결과 요약", { exact: true }), rows = p.getByLabel("진단 기록", { exact: true }).locator("tbody tr"), told = p.getByTestId("diag-gone"), file = "가상 숨긴 처음.pdf";
  try {
    await openAs(p, OWNER, `/#/weiz/record/${S[`weiz ${A}`]}`, 60_000); await expect(rows).toHaveCount(2); await rows.nth(1).locator("[data-act='diag-summary']").click(); await expect(rows.nth(1)).toHaveClass(/on/); await expect(sum).toContainText("현재 점수");
    await call("weiz", "admDiagHide", { diagnosis_id: id, hidden: true }); await p.getByRole("button", { name: /^숨긴 것 보기/ }).click(); await p.getByRole("button", { name: `${file} 다시 보이기`, exact: true }).click(); await expect(rows).toHaveCount(1); await p.waitForTimeout(1200);
    await expect(told).toContainText(/보던 진단\(.+\)이 삭제되었거나 숨겨졌습니다\. 위 진단 기록에서 다시 골라 주세요\./); await told.scrollIntoViewIfNeeded(); await shot(p, "weiz_진단숨김_저장뒤"); await expect(sum, "다른 진단의 점수가 보이지 않음").toHaveCount(0);
    await rows.first().locator("[data-act='diag-summary']").click(); await expect(told).toHaveCount(0); await expect(sum).toContainText("현재 점수");
  } finally { await db`update admission.diagnoses set status = 'archived' where id = ${id}`; await db`update admission.record_files set status = 'archived' where file_name = ${file}`; }
});
