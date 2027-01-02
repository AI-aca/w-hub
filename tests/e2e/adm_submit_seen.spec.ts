// 학생 링크 › 자소서 최종 제출(틀353): 화면을 연 뒤 선생님이 고쳐 저장한 글을 못 본 채 최종본으로 잠기지 않는지. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, shooter, token } from "./daily_kit";
import { prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_submit_seen");
const A = "가상자소갑", B = "가상자소을", Q = "가상 문항", T = "가상 표시할 문장입니다.";
const WS = { weiz: { name: "작업공간 A", s: "가상자소과학고" }, yonsei: { name: "작업공간 B", s: "가상자소외고" } } as const;
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[];
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

let tk = "";
const call = (ws: Ws, a: string, b: J = {}) => apiCall(S.rq, a, b, tk, ws), tid = (ws: Ws, n: string) => S[`${ws} ${n}`] as number;
const qs = [{ label: Q, content: "가상 내용", limit_chars: 20, details: [] }];
test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  const rq = S.rq = await rqNew.newContext(); tk = await token(rq, OWNER, "원장");
  for (const ws of BOTH) {
    await call(ws, "admEssaySchoolSave", { school_name: WS[ws].s, school_year: null, include_spaces: true, questions: qs });
    for (const n of [A, B]) {
      const id = (await call(ws, "studentSave", { name: n, school_name: "가상중학교" })).id;
      await call(ws, "studentTrackSave", { student_id: id, school_year: 2028 });
      const r = ((await call(ws, "admList")).rows as J[]).find((x) => x.student_id === id)!; S[`${ws} ${n}`] = r.track_id;
      await call(ws, "admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: WS[ws].s });
    }
  }
});
test.beforeEach(async () => {
  await db`delete from admission.essays`;
  await db`update admission.profiles set essay_teacher_lock = false, essay_status = '작성중'`;
  for (const ws of BOTH) for (const n of [A, B]) {
    for (const k of [1, 2]) await db`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_at) values (${tid(ws, n)}, ${WS[ws].s}, ${Q}, ${`${n} ${k}째 글. ${T}`}, '학생', now() - ${`${10 - k} minutes`}::interval)`;
  }
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const toasts = (p: Page) => p.locator("#toasts"), late = (p: Page) => p.waitForTimeout(1200), body = (p: Page) => p.getByRole("textbox", { name: "자소서 글" });
const last = (n: string) => `${n} 2째 글. ${T}`;

const text = async (ws: Ws, n: string) => (await db`select content from admission.essays where track_id = ${tid(ws, n)} order by id desc limit 1`)[0].content as string;

for (const ws of BOTH) {
  const W = WS[ws], stu = async (p: Page) => { const link = (await call(ws, "admLink", { track_id: tid(ws, A) })).token; await prepare(p); await p.goto(`/?student=${link}`); await p.getByRole("button", { name: "본인 자소서 쓰기" }).click(); await expect(body(p)).toHaveValue(last(A)); };

  test(`${W.name} 학생이 화면을 연 사이 선생님이 글을 고쳐 저장함 → 학생이 고치지 않고 최종 제출: 제출하지 않고 고친 글을 보여 줌 · 읽고 다시 누르면 제출`, async ({ page: p }) => {
    await stu(p); await call(ws, "admEssaySave", { track_id: tid(ws, A), base: (await db`select max(id)::int as m from admission.essays where track_id = ${tid(ws, A)}`)[0].m, items: [{ school: W.s, label: Q, content: "선생님이 그사이 고친 가상 글" }] });
    const put = async () => { await p.getByRole("button", { name: "모든 문항을 최종본으로 제출하기" }).click(); await p.getByRole("dialog", { name: "최종 제출 — 1차 경고" }).getByRole("button", { name: "진행", exact: true }).click(); await p.getByRole("dialog", { name: "최종 제출 — 최종 경고" }).getByRole("button", { name: "최종 제출", exact: true }).click(); };
    const st = async () => (await db`select essay_status as s from admission.profiles where track_id = ${tid(ws, A)}`)[0].s as string;
    await put(); await late(p); await shot(p, `${ws}_9_못본글제출`); expect(await st(), "못 본 글이 최종본이 되지 않음").not.toBe("최종제출"); await expect(toasts(p)).toContainText("제출하지 않았습니다. 이 화면을 연 뒤에 선생님이"); await expect(body(p), "고친 글을 보여 줌").toHaveValue("선생님이 그사이 고친 가상 글");
    await put(); await expect.poll(st).toBe("최종제출"); await late(p); expect(await text(ws, A)).toBe("선생님이 그사이 고친 가상 글"); await expect(toasts(p), "앞의 붉은 알림은 걷힘").not.toContainText("제출하지 않았습니다"); await shot(p, `${ws}_9_다시제출`);
  });
}
