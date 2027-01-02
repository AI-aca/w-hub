// 표에 붙여넣고 답만 끊긴 뒤(붉은 띠 '저장됐는지 알 수 없습니다') 다시 붙여넣어 저장되면 띠가 걷히는가(할 일 165번, shared/ui/net_lost.ts pasted).
//   전에는 초록 '저장했습니다'와 '저장됨'이 나온 뒤에도 붉은 띠가 그대로 남았다. 모의고사 점수 · 배점 · 커트라인, 내신 점수, 기출 문항, 주간 기록 여섯 표에서 본다.
//   반대쪽: 다시 붙여도 안 들어갔으면(그사이 다른 분이 그 칸을 고침) · 앞에 보낸 칸을 다 다시 보내지 않았으면 띠가 남는다. 셈만 보는 것은 paste_band_rule.spec.ts. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Locator, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { naesinYear as year } from "./naesin_year";
import { SHEET_RULES } from "./sheet_rules";
import { API } from "./urls";

const LOAD = { timeout: 30_000 }, S: J = {}, ME = "pb-me@test.kr", shot = shooter("paste_band"), KIDS = ["가상가", "가상나"];
test.use({ viewport: { width: 1707, height: 897 } });
test.describe.configure({ timeout: 120_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
/** 다른 분(원장)의 저장 */
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const paper = () => ({ school_id: S.school, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" });

test.beforeAll(async ({ request: rq }) => {
  test.setTimeout(180_000);
  resetDb();
  const areas = ["scores_mock", "scores_naesin", "analysis", "class", "scores_weekly"];
  sql(`update core.workspace_areas set ready = true where area in (${areas.map((a) => `'${a}'`).join()})`);
  S.owner = await token(rq, "owner@test.kr", "가상원장"); await token(rq, ME, "가상선생");
  await call(rq, "userSave", { email: ME, name: "가상선생", status: "approved", memberships: areas.map((area) => ({ workspace_id: "weiz", area, role: "admin", center_ids: null })) });
  S.center = ((await call(rq, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!;
  S.st = []; for (const name of KIDS) S.st.push((await call(rq, "studentSave", { name, center_id: S.center.id })).id);
  S.mock = (await call(rq, "mockCreate", { school_year: 2047, round: 1, title: "가상 띠" })).id;
  await call(rq, "mockItemAdd", { id: S.mock, subject: "math", items: [1, 2].map((n) => ({ no: String(n), area: "대수", max: 100 })) });
  await call(rq, "mockTakerAdd", { id: S.mock, student_ids: S.st });
  await call(rq, "naesinSubjectSave", { center_id: S.center.id, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.center.id}, '띠시험중', '중')`);
  S.school = ((await call(rq, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "띠시험중")!.id;
  S.naesin = (await call(rq, "naesinExamEnsure", { center_id: S.center.id, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  for (const name of ["내신가", "내신나"]) {
    const id = (await call(rq, "naesinStudentAdd", { center_id: S.center.id, school_year: year, school_id: S.school, grade_at: "중2", name })).student.id;
    await call(rq, "naesinRowAdd", { id: S.naesin, school_id: S.school, grade_at: "중2", student_id: id });
  }
  await call(rq, "anaSave", { ...paper(), base: 0, comment: "", questions: [1, 2].map((n) => ({ no: String(n), form: "객관식", content: `처음 ${n}` })) });
  await call(rq, "classSetup", { kind: "course", name: "가상 띠 과정" }); S.course = (await call(rq, "classMeta")).courses[0].id;
  await call(rq, "rulesSave", { course_id: S.course, ...SHEET_RULES });
  for (const x of [{ kind: "term", name: "가상 학기" }, { kind: "subject", name: "대수", category: "수학" }, { kind: "class", name: "가상반" }]) await call(rq, "classSetup", { course_id: S.course, ...x });
  const m = await call(rq, "classMeta"); S.term = m.terms[0].id; S.cls = m.classes[0].id;
  await call(rq, "sessionSave", { term_id: S.term, on_date: "2026-11-07", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: S.cls, subject_id: m.subjects[0].id }] });
  await call(rq, "weekSave", { term_id: S.term, category: "수학", label: "1주차" }); S.ses = (await call(rq, "classTerm", { term_id: S.term })).sessions[0].id;
  for (const id of S.st as string[]) {
    await call(rq, "rosterAdd", { course_id: S.course, student_ids: [id] });
    const r = ((await call(rq, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === id)!;
    await call(rq, "rosterSave", { course_id: S.course, student_id: id, ver: r.ver, class_id: S.cls });
  }
});

/** 서버까지 가서 저장된 뒤 답만 끊기게 한다. stop() 뒤로는 그대로 */
async function lose(p: Page, action: string): Promise<{ n: () => number; stop: () => void }> {
  let n = 0, on = true;
  await p.route(API, async (r) => { if (!on || (r.request().postDataJSON() as J | null)?.action !== action) return r.fallback(); await r.fetch(); n++; await r.abort("internetdisconnected"); });
  return { n: () => n, stop: () => { on = false; } };
}
/** 값이 든 칸을 바꾸면 묻는 창(표마다 다름)이 뜨면 큰 단추를 누름 */
const over = async (p: Page) => { const d = p.getByRole("dialog", { name: /이미 값이 있는 칸을 바꿉니다|붙여넣기로 계산 값 바꾸기/ }); if (await d.waitFor({ state: "visible", timeout: 1200 }).then(() => true, () => false)) await d.locator(".btn.pri").click(); };
/** 띠는 단추를 누른 지 1초 안에 나간 저장에만 뜬다(net.ts start — 묻는 창의 [계속] · [넣기] · 그 밖의 단추). 묻지 않는 표도 같은 길을 보게 붙여넣기 바로 앞에 단추를 누른 것으로 한다 */
const pressed = (p: Page) => p.evaluate(() => { document.querySelector("header button")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); });
const band = (p: Page) => p.locator("#net .net-band");
/** 그 칸부터 세로로 붙여넣기 */
const down = (at: (p: Page) => Locator) => async (p: Page, v: string[]) => {
  const el = at(p); await el.focus();
  await el.evaluate((x, t) => { const d = new DataTransfer(); d.setData("text/plain", t); x.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }, v.join("\n"));
  await over(p);
};
const math = async (rq: APIRequestContext) => await call(rq, "mockGet", { id: S.mock }), cuts = async (rq: APIRequestContext) => ((await math(rq)).cutoffs as J[]).slice(0, 2);
const nae = async (rq: APIRequestContext) => ((await call(rq, "naesinExamGet", { id: S.naesin })).rows as J[]).sort((a, b) => a.name < b.name ? -1 : 1);
const recs = async (rq: APIRequestContext) => { const m = new Map(((await call(rq, "weeklySheet", { session_id: S.ses, class_id: S.cls })).records as J[]).map((r) => [r.student_id, r])); return (S.st as string[]).map((id) => m.get(id)); };
interface Table {
  name: string; action: string; open: (p: Page) => Promise<void>; paste: (p: Page, v: string[]) => Promise<void>;
  /** 답을 잃은 값 · 고친 값 · 또 잃은 값 · 또 고친 값(세로 두 칸) */
  v: [string[], string[], string[], string[]];
  now: (rq: APIRequestContext) => Promise<unknown[]>;
  /** 다른 분이 둘째 칸을 to 로 바꿈 */
  other: (rq: APIRequestContext, to: string) => Promise<unknown>; to: string;
}
const nums: Table["v"] = [["31", "32"], ["31", "35"], ["41", "42"], ["41", "45"]];
const TABLES: Table[] = [
  { name: "모의고사 점수", action: "mockPaste", v: nums, to: "50", open: (p) => p.goto(`/#/weiz/mock/${S.mock}/input`).then(() => {}), paste: down((p) => p.getByLabel(/^가상가.*수학 1번$/)),
    now: async (rq) => ((await math(rq)).takers as J[]).sort((a, b) => a.name < b.name ? -1 : 1).map((t) => t.m[0]),
    other: async (rq, to) => { const g = await math(rq), t = (g.takers as J[]).find((x) => x.name === KIDS[1])!; return call(rq, "mockCell", { id: S.mock, attempt_id: t.id, item_id: g.items.math[0].id, value: to, from: t.m[0] }); } },
  { name: "문항 배점", action: "mockSetupPaste", v: [["81", "82"], ["81", "85"], ["91", "92"], ["91", "95"]], to: "99", open: (p) => p.goto(`/#/weiz/mock/${S.mock}/settings`).then(() => {}), paste: down((p) => p.getByLabel("수학 1번 배점", { exact: true })),
    now: async (rq) => ((await math(rq)).items.math as J[]).map((x) => x.max),
    other: async (rq, to) => { const x = (await math(rq)).items.math[1]; return call(rq, "mockItemCell", { id: S.mock, item_id: x.id, field: "max", value: to, from: x.max }); } },
  { name: "커트라인", action: "mockSetupPaste", v: nums, to: "50", open: (p) => p.goto(`/#/weiz/mock/${S.mock}/settings`).then(() => {}), paste: down((p) => p.getByLabel("커트라인 1 수학", { exact: true })),
    now: async (rq) => (await cuts(rq)).map((x) => x.math),
    other: async (rq, to) => { const x = (await cuts(rq))[1]; return call(rq, "mockCutoffCell", { id: S.mock, cutoff_id: x.id, field: "math", value: to, from: x.math }); } },
  { name: "내신 점수", action: "naesinPaste", v: nums, to: "50", open: (p) => p.goto(`/#/weiz/naesin?c=${S.center.id}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`).then(() => {}), paste: down((p) => p.getByLabel("띠시험중 중2 내신가 점수")),
    now: async (rq) => (await nae(rq)).map((r) => r.score),
    other: async (rq, to) => { const x = (await nae(rq))[1]; return call(rq, "naesinCell", { id: S.naesin, attempt_id: x.id, field: "score", value: to, from: x.score }); } },
  { name: "기출 문항", action: "anaCells", v: [["첫 하나", "첫 둘"], ["첫 하나", "고친 둘"], ["셋째 하나", "셋째 둘"], ["셋째 하나", "넷째 둘"]], to: "다른 분 글", paste: down((p) => p.locator(".main").getByLabel("1번째 줄 세부 내용")),
    open: async (p) => {
      await p.goto(`/#/weiz/analysis/input?c=${S.center.id}&y=${year}`); const sc = p.getByLabel("학교", { exact: true });
      await sc.selectOption((await sc.locator("option", { hasText: "띠시험중" }).getAttribute("value"))!); await p.getByLabel("학년", { exact: true }).selectOption({ label: "2학년" });
      await p.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
    },
    now: async (rq) => ((await call(rq, "anaSheet", paper())).questions as J[]).map((q) => q.content),
    other: async (rq, to) => { const s = await call(rq, "anaSheet", paper()), q = s.questions[1]; return call(rq, "anaCell", { id: s.paper.id, q_id: q.id, field: "content", value: to, from: q.content }); } },
  { name: "주간 기록", action: "recordsPaste", v: [["A", "B"], ["A", "C"], ["B", "A"], ["B", "D"]], to: "B", open: (p) => p.goto(`/#/weiz/class/${S.term}/input/${S.ses}/${S.cls}`).then(() => {}),
    paste: async (p, v) => {
      const d = p.getByRole("dialog", { name: "엑셀에서 붙여넣기" }); if (!await d.count()) await p.getByRole("button", { name: "엑셀에서 붙여넣기" }).click(LOAD);
      await d.getByLabel("붙여넣을 내용").fill(v.map((x, i) => `${KIDS[i]} ${x}`).join("\n")); await d.getByRole("button", { name: "넣기", exact: true }).click(); await over(p);
    },
    now: async (rq) => (await recs(rq)).map((r) => r?.hw ?? null),
    other: async (rq, to) => { const r = (await recs(rq))[1]!; return call(rq, "recordSave", { session_id: S.ses, class_id: S.cls, student_id: S.st[1], field: "hw", value: to, from: r.hw, ver: r.ver }); } },
];
const like = (v: string[]) => v.map((x) => Number.isNaN(Number(x)) ? x : Number(x));

for (const t of TABLES) test(`${t.name}: 답만 끊긴 뒤 다시 붙여 저장되면 붉은 띠가 걷힘(고친 표 · 똑같은 표). 그사이 다른 분이 고쳐 안 들어갔으면 남음`, async ({ page: p, request: rq }) => {
  const [lost, fixed, lost2, fixed2] = t.v, unsure = () => expect(band(p)).toContainText("저장됐는지 알 수 없습니다", LOAD);
  const cut = async (v: string[]) => { const s = await lose(p, t.action); await pressed(p); await t.paste(p, v); await expect.poll(s.n, LOAD).toBe(1); s.stop(); await unsure(); expect(await t.now(rq), "답만 끊김 — 서버에는 들어감").toEqual(like(v)); };
  const gone = async (why: string) => { await expect(band(p), why).toHaveCount(0, LOAD); await p.waitForTimeout(700); await expect(band(p), why).toHaveCount(0); };
  await openAs(p, ME, "/#/weiz/mock", 45_000); await t.open(p);
  await cut(lost); await shot(p, `${t.name}_1_끊김`);
  await t.paste(p, fixed); await expect.poll(() => t.now(rq), LOAD).toEqual(like(fixed)); await gone("고친 표가 들어감"); await shot(p, `${t.name}_2_고친표`);
  await cut(lost2); await t.paste(p, lost2); await gone("똑같은 표가 들어감"); expect(await t.now(rq)).toEqual(like(lost2));
  await cut(fixed); await t.other(rq, t.to); const theirs = [like(fixed)[0], like([t.to])[0]];
  await t.paste(p, fixed2); await expect(p.getByText(/다른 분이 (바꾼 칸|고쳐)/).first(), "안 들어갔다고 알림").toBeVisible(LOAD); await p.waitForTimeout(700); await unsure(); await shot(p, `${t.name}_3_안들어감`);
  expect((await t.now(rq))[1], "다른 분 값 그대로").toEqual(theirs[1]);
});

test("앞에 보낸 두 학생 가운데 한 학생 줄만 다시 붙이면 띠가 남고, 둘을 다 다시 붙이면 걷힘", async ({ page: p, request: rq }) => {
  const t = TABLES[0]; await openAs(p, ME, "/#/weiz/mock", 45_000); await t.open(p);
  const s = await lose(p, t.action); await pressed(p); await t.paste(p, ["61", "62"]); await expect.poll(s.n, LOAD).toBe(1); s.stop(); await expect(band(p)).toHaveCount(1, LOAD);
  await t.paste(p, ["63\t70"]); await expect.poll(() => t.now(rq), LOAD).toEqual([63, 62]); await p.waitForTimeout(1000); await expect(band(p), "둘째 학생 칸은 아직 모름").toContainText("저장됐는지 알 수 없습니다");
  await t.paste(p, ["63", "64"]); await expect.poll(() => t.now(rq), LOAD).toEqual([63, 64]); await expect(band(p)).toHaveCount(0, LOAD);
});
