// 저장의 답이 오기 전에 버리거나 닫은 값이 되살아나는 곳(틀442 · 틀443, 할 일 목록 155번).
//   ① 고치기 창 넷(학생 정보 · 합격 사례 문장 · 자소서 첨삭 · 예상질문 첨삭): [저장]의 답이 오기 전에 닫고 바로 다시 열어 다른 칸만 고쳐 저장해도, 방금 저장한 값이 옛 값으로 되돌아가지 않는가.
//   ② 작업공간 B 의 점수 넣기: 더 고친 것을 버리고 다른 학생에 갔다가 같은 학생으로 돌아오면, 늦게 온 답 뒤 칸에 저장한 점수가 있는가.
//   반대쪽: 닫거나 버리지 않고 더 고친 글은 남아 이어 저장된다. 진짜 시험 서버에 저장하고 DB 로 확인한다. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_reopen_old");
const KID = "가상다시갑", OTHER = "가상다시을", Q = "가상 문항", Q1 = "📝 Q1. [가상 대분류 - 가상 중분류 1] 가상 소제목 1", OLD = "가상 옛 글", NEW = "가상 새 글";
const WS = { weiz: { name: "작업공간 A", s: "가상다시과학고" }, yonsei: { name: "작업공간 B", s: "가상다시외고" } } as const;
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[];
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
const call = (ws: Ws, a: string, b: J = {}) => apiCall(S.rq, a, b, S.tk, ws), sid = (ws: Ws, n = KID) => S[`${ws} ${n}`] as string, tid = (ws: Ws) => S[`${ws} 등록`] as number;
test.beforeAll(async () => {
  test.setTimeout(180_000); resetDb(); await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  S.rq = await rqNew.newContext(); S.tk = await token(S.rq, OWNER, "원장");
  for (const ws of BOTH) {
    await call(ws, "admEssaySchoolSave", { school_name: WS[ws].s, school_year: null, include_spaces: true, questions: [{ label: Q, content: "가상 내용", limit_chars: 800, details: [] }] });
    for (const n of [KID, OTHER]) { const id = S[`${ws} ${n}`] = (await call(ws, "studentSave", { name: n, school_name: "가상중학교" })).id; await call(ws, "studentTrackSave", { student_id: id, school_year: 2028 }); }
    const r = ((await call(ws, "admList")).rows as J[]).find((x) => x.student_id === sid(ws))!; S[`${ws} 등록`] = r.track_id; await call(ws, "admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: WS[ws].s });
    await db`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${r.track_id}, ${WS[ws].s}, ${Q}, '가상 표시할 문장입니다.', '학생')`;
    await db`insert into admission.interviews (track_id, kind, questions_json, base_version, model, created_by) values (${r.track_id}, 'ps', ${db.json([{ qNum: "1", mainCategory: "가상 대분류", subCategory: "가상 중분류 1", subTitle: "가상 소제목 1", mainQuestion: "가상 질문", intention: "가상 의도", tailQuestions: [] }] as never)}, '자소서 최신버전', 'test-model', ${OWNER})`;
    await db`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${r.track_id}, 'ps', ${Q1}, '가상 표시할 답입니다.')`;
  }
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h), toasts = (p: Page) => p.locator("#toasts");
/** 고치기 창 하나: reset = 옛 값으로 맞춤 · at = 화면 · opener = 여는 단추 · one = 먼저 고치는 칸 · two = 다시 열어 고치는 다른 칸 · stored = 서버의 [먼저 고친 칸, 다른 칸] · locks = 저장하는 동안 칸이 잠김 */
interface Case { ko: string; ws: Ws; act: string; title: string; locks?: boolean; at: string; reset: () => Promise<unknown>; opener: (p: Page) => Promise<Locator>; one: (d: Locator) => Locator; two: (d: Locator) => Promise<unknown>; stored: () => Promise<[string, string]>; was: string; now: string }
const row = async (q: Promise<J[]>): Promise<[string, string]> => { const r = (await q)[0]; return [String(r?.a ?? ""), String(r?.b ?? "")]; };
const CASES: (() => Case)[] = [
  ...BOTH.map((ws) => (): Case => ({ ko: `${WS[ws].name} 학생 정보 고치기`, ws, act: "studentSave", title: "학생 정보 고치기", locks: true, at: `#/${ws}/students/${sid(ws)}`, was: "가상동", now: "가상서",
    reset: () => db`update people.students set school_name = '가상동중', memo = ${OLD}, ver = ver + 1 where id = ${sid(ws)}`, opener: async (p) => p.locator("main .head").getByRole("button", { name: "정보 고치기" }),
    one: (d) => d.getByLabel("학교", { exact: true }), two: (d) => d.getByLabel("메모", { exact: true }).fill(NEW), stored: () => row(db`select replace(school_name, '중', '') as a, memo as b from people.students where id = ${sid(ws)}`) })),
  (): Case => ({ ko: "작업공간 A 합격 사례 문장 고치기", ws: "weiz", act: "admExUpdate", title: "문장 고치기", at: "#/weiz/record/exemplars", was: OLD, now: NEW,
    reset: async () => { await db`delete from admission.exemplars`; await db`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content, created_by) values ('weiz', null, 'sci_research', 'text', '', ${OLD}, ${OWNER})`; },
    opener: async (p) => { const c = p.getByLabel("저장된 문장"); await c.getByLabel("분류", { exact: true }).selectOption(""); return c.locator("tbody tr").getByRole("button", { name: "고치기" }); },
    one: (d) => d.getByLabel("고칠 내용"), two: (d) => d.getByLabel("고칠 분류").selectOption("math_research"), stored: () => row(db`select content as a, category as b from admission.exemplars`) }),
  ...BOTH.map((ws) => (): Case => ({ ko: `${WS[ws].name} 자소서 첨삭 고치기`, ws, act: "admAnnotSave", title: "첨삭 고치기", at: `#/${ws}/essay/${sid(ws)}/${tid(ws)}`, was: OLD, now: NEW,
    reset: async () => { await db`delete from admission.annotations`; await call(ws, "admAnnotSave", { track_id: tid(ws), school: WS[ws].s, label: Q, quote: "가상 표시할", occurrence: 0, color: "red", memo: OLD, req: crypto.randomUUID() }); },
    opener: async (p) => { await p.getByRole("tab", { name: /^문장 표시/ }).click(); return p.locator(".ps-alist").getByRole("button", { name: "고치기", exact: true }); },
    one: (d) => d.locator("textarea"), two: (d) => d.getByRole("radio", { name: /초록/ }).click(), stored: () => row(db`select memo as a, color as b from admission.annotations where track_id = ${tid(ws)}`) })),
  ...BOTH.map((ws) => (): Case => ({ ko: `${WS[ws].name} 예상질문 첨삭 고치기`, ws, act: "admIqAnnotSave", title: "첨삭 고치기", at: `#/${ws}/interview/${sid(ws)}/${tid(ws)}`, was: OLD, now: NEW,
    reset: async () => { await db`delete from admission.interview_annotations`; const b = ((await call(ws, "admIqGet", { track_id: tid(ws) })).sets as J[])[0].basis ?? ""; await call(ws, "admIqAnnotSave", { track_id: tid(ws), kind: "ps", basis: b, question_title: Q1, quote: "표시할", occurrence: 0, color: "red", memo: OLD }); },
    opener: async (p) => p.getByLabel("첨삭 메모", { exact: true }).getByRole("button", { name: "고치기" }),
    one: (d) => d.locator("textarea"), two: (d) => d.getByRole("radio", { name: /초록/ }).click(), stored: () => row(db`select memo as a, color as b from admission.interview_annotations where track_id = ${tid(ws)}`) })),
];
const NAMES = ["작업공간 A 학생 정보 고치기", "작업공간 B 학생 정보 고치기", "작업공간 A 합격 사례 문장 고치기", "작업공간 A 자소서 첨삭 고치기", "작업공간 B 자소서 첨삭 고치기", "작업공간 A 예상질문 첨삭 고치기", "작업공간 B 예상질문 첨삭 고치기"];
const save = (d: Locator) => d.getByRole("button", { name: "저장", exact: true }).click();
async function opened(p: Page, c: Case): Promise<{ d: Locator; fix: Locator }> {
  await c.reset(); await openAs(p, OWNER, `/${c.at}`, 60_000); const d = p.getByRole("dialog", { name: c.title }), fix = await c.opener(p); await fix.click(); await expect(c.one(d)).toHaveValue(new RegExp(c.was)); return { d, fix };
}
for (const [i, name] of NAMES.entries()) {
  test(`${name}: 저장의 답이 오기 전에 닫고 다시 열어 다른 칸만 고쳐 저장해도, 방금 저장한 값이 옛 값으로 되돌아가지 않음`, async ({ page: p }) => {
    const c = CASES[i](); expect(c.ko).toBe(name); const { d, fix } = await opened(p, c), h = await holdNext(p, c.act);
    await c.one(d).fill(c.locks ? `${c.now}중` : c.now); await save(d); await expect.poll(async () => (await c.stored())[0], "서버에는 저장됨").toBe(c.now); await p.keyboard.press("Escape");
    await p.getByRole("dialog", { name: "닫을까요?" }).getByRole("button", { name: "닫기", exact: true }).last().click(); await expect(d).toHaveCount(0);
    await fix.click(); await expect(d).toBeVisible(); h.free(); await expect(toasts(p)).toContainText(/저장|고쳤/); await p.waitForTimeout(600); await c.two(d); await save(d); await p.waitForTimeout(1200); await shot(p, `${name.replaceAll(" ", "_")}_다시`);
    expect((await c.stored())[0], "방금 저장한 값 그대로").toBe(c.now);
  });
  test(`${name}: 닫지 않고 ${i < 2 ? "저장한 뒤 다시 열면 새 값이고, 다른 칸도" : "저장하는 동안 더 쓴 글은 남아"} 이어 저장됨`, async ({ page: p }) => {
    const c = CASES[i](), { d, fix } = await opened(p, c), before = (await c.stored())[1], h = await holdNext(p, c.act);
    await c.one(d).fill(c.locks ? `${c.now}중` : c.now); await save(d); await expect.poll(h.held).toBe(true);
    if (c.locks) { h.free(); await expect(d).toHaveCount(0); await fix.click(); await expect(c.one(d)).toHaveValue(`${c.now}중`); } else { await c.one(d).fill(`${c.now} 더 씀`); h.free(); await expect(d).toContainText("더"); await expect(c.one(d)).toHaveValue(`${c.now} 더 씀`); }
    await c.two(d); await save(d); await expect(d, "내 앞 저장을 다른 분 것으로 막지 않음").toHaveCount(0); const got = await c.stored(); expect(got[0]).toBe(c.locks ? c.now : `${c.now} 더 씀`); expect(got[1], "다른 칸도 저장됨").not.toBe(before);
  });
}

// ── 점수 넣기(작업공간 B) ──
const form = (p: Page) => p.getByLabel("점수 넣기", { exact: true }), rep = (p: Page) => form(p).getByLabel("총평"), absent = (p: Page) => form(p).getByLabel("미인정 결석"), put = (p: Page) => p.locator(".head").getByRole("button", { name: "점수 저장" });
const scores = async () => (await db`select report_md as r, extracted_json #>> '{attendance,unexcusedAbsences}' as n from admission.diagnoses where student_id = ${sid("yonsei")} order by id`).map((x) => [x.r, String(x.n)]);
/** 저장 요청이 서버에 닿기 전에 붙잡음(holdNext 는 서버가 저장한 뒤 답을 붙잡음) */
async function holdAsk(p: Page, action: string): ReturnType<typeof holdNext> {
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action !== action || n) return r.fallback(); n++; await gate; return r.fallback(); });
  return { held: () => n > 0, free: () => free() };
}
/** 옛 점수(결석 1)를 두고 결석 2로 고쳐 저장 → 요청이나 답을 붙잡음 */
async function scoring(p: Page, hold = holdNext): ReturnType<typeof holdNext> {
  await db`delete from admission.diagnoses where student_id = ${sid("yonsei")}`; const G = { "2-1": "A" };
  await call("yonsei", "admForeignSave", { student_id: sid("yonsei"), basis: { englishGrades: G, koreanGrades: G, socialGrades: G, attendance: { unexcusedAbsences: 1, unexcusedLates: 0, unexcusedEarlyLeaves: 0, unexcusedResults: 0 }, schoolViolence: "" }, report: OLD });
  await openAs(p, OWNER, `/#/yonsei/record/${sid("yonsei")}`, 60_000); await expect(rep(p)).toHaveValue(OLD); await rep(p).fill(NEW); await absent(p).fill("2");
  const h = await hold(p, "admForeignSave"); await put(p).click(); await expect.poll(h.held).toBe(true); return h;
}
/** 고친 것을 버리고 다른 학생에 갔다 돌아옴. quick = 그 학생의 점수 칸이 뜨기 전에 바로 돌아옴 */
const away = async (p: Page, quick = false) => { await go(p, `#/yonsei/record/${sid("yonsei", OTHER)}`); const q = p.getByRole("dialog", { name: "화면을 옮길까요?" }); await q.getByRole("button", { name: "버리고 옮기기" }).click(); await expect(p.locator(".head")).toContainText(OTHER); if (!quick) await expect(rep(p)).toHaveValue(""); await go(p, `#/yonsei/record/${sid("yonsei")}`); await expect(p.locator(".head")).toContainText(KID); await expect(rep(p)).toBeVisible(); };
for (const [when, hold, seen] of [["서버가 저장하기 전에", holdAsk, OLD], ["서버가 저장한 뒤 답이 오기 전에", holdNext, NEW]] as const) test(`작업공간 B 점수 넣기: ${when} 더 고친 것을 버리고 다른 학생에 갔다 돌아오면, 칸은 저장한 점수이고 더 고쳤다고 하지 않음`, async ({ page: p }) => {
  const h = await scoring(p, hold); await rep(p).fill("가상 버릴 글"); await away(p); await expect(rep(p)).toHaveValue(seen); h.free(); await expect(toasts(p)).toContainText("저장했습니다"); await p.waitForTimeout(1000); const said = await toasts(p).innerText(); await shot(p, `점수_돌아옴_${hold === holdAsk ? "저장 전" : "답 전"}`);
  expect.soft(said, "버린 글을 더 고쳤다고 하지 않음").not.toContain("더 고친"); await expect.soft(rep(p)).toHaveValue(NEW); await expect.soft(absent(p)).toHaveValue("2");
  await put(p).click(); await p.waitForTimeout(1500); expect((await scores()).at(-1), "다시 [점수 저장]을 눌러도 옛 점수로 돌아가지 않음").toEqual([NEW, "2"]);
});
test("작업공간 B 점수 넣기: 버리고 바로 돌아와도 저장하는 동안 점수 넣기 칸이 사라지지 않고, 답이 오면 저장한 점수가 들어감", async ({ page: p }) => {
  const h = await scoring(p, holdAsk); await rep(p).fill("가상 버릴 글"); await away(p, true); await expect(rep(p)).toHaveValue(OLD); h.free(); await expect(toasts(p)).toContainText("저장했습니다"); await expect(rep(p)).toHaveValue(NEW); await expect(absent(p)).toHaveValue("2");
});
test("작업공간 B 점수 넣기: 돌아와 새로 고친 것은 덮지 않고, 저장할 때 그사이의 점수 기록을 알리고 물음", async ({ page: p }) => {
  const h = await scoring(p, holdAsk); await rep(p).fill("가상 버릴 글"); await away(p); await expect(rep(p)).toHaveValue(OLD); await rep(p).fill("가상 돌아와 쓴 글"); h.free(); await expect(toasts(p)).toContainText("저장했습니다"); await p.waitForTimeout(800); await expect(rep(p)).toHaveValue("가상 돌아와 쓴 글");
  await put(p).click(); await expect(p.getByRole("dialog", { name: "다른 점수 기록이 있습니다" })).toBeVisible(); await shot(p, "점수_돌아와_고침"); expect(await scores()).toEqual([[OLD, "1"], [NEW, "2"]]);
});
test("작업공간 B 점수 넣기: 옮기지 않고 더 고친 것은 남아 이어 저장됨", async ({ page: p }) => {
  const h = await scoring(p); await rep(p).fill("가상 더 쓴 글"); h.free(); await expect(toasts(p)).toContainText("더 고친"); await expect(rep(p)).toHaveValue("가상 더 쓴 글"); await put(p).click(); await expect.poll(scores).toEqual([[OLD, "1"], [NEW, "2"], ["가상 더 쓴 글", "2"]]);
});
