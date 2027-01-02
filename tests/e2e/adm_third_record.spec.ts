// 입시 › 생기부 · 합격 사례을(를) 셋째 길로 걸음(목록 94번): 화면을 열어 둔 사이 다른 선생님(또는 학생)이 줄을 넣거나 빼거나 같은 줄을 고친 뒤, 이어 치거나 누름.
//   값이 누른 그 줄에 들어가는지 · 다른 분 값을 말없이 덮지 않는지 · 까닭을 알리는지를 화면과 DB 로 본다. '다른 분'은 서버에 바로 보낸 저장이다. 자료는 모두 가상.

import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_third_record"), KIDS = ["가상셋생갑", "가상셋생을"] as const;
const WS = { weiz: "작업공간 A", yonsei: "작업공간 B" } as const, ONE = "가상 첫 문장으로 물의 순환을 관찰함", TWO = "가상 둘째 문장으로 별자리를 관찰함";
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[];
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

let tk = "";
const call = (ws: Ws, a: string, b: J = {}) => apiCall(S.rq, a, b, tk, ws);
test.beforeAll(async () => {
  test.setTimeout(180_000); resetDb(); await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  const rq = S.rq = await rqNew.newContext(); tk = await token(rq, OWNER, "원장");
  for (const ws of BOTH) for (const n of KIDS) {
    const id = S[`${ws} ${n}`] = (await call(ws, "studentSave", { name: n, school_name: "가상중학교" })).id; await call(ws, "studentTrackSave", { student_id: id, school_year: 2028 });
    await db`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by) values (${id}, ${ws === "yonsei" ? "ALL" : "A"}, ${`${id}/1_e2e.pdf`}, ${`${n} 생기부.pdf`}, 1000, ${`${n} 가상중학교 1학년 읽은 글 `.repeat(20)}, now(), ${OWNER})`;
  }
});
test.beforeEach(async () => {
  await db`delete from admission.exemplars`; await db`delete from admission.exemplar_files`; await db`update admission.profiles set diag_hidden_at = null`;
  for (const t of [ONE, TWO]) await db`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content, created_by) values ('weiz', null, 'sci_research', 'text', '', ${t}, ${OWNER})`;
  S.f = (await db`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_path, file_size, parse_status, parsed_text, created_by) values ('weiz', 'sci_final', '가상합격처음', '가상처음중', ${`ex/${crypto.randomUUID()}.pdf`}, 1000, 'done', '가상 글', ${OWNER}) returning id::int as id`)[0].id;
});
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });
const toasts = (p: Page) => p.locator("#toasts"), late = (p: Page) => p.waitForTimeout(1200), texts = async () => (await db`select content from admission.exemplars where workspace_id = 'weiz' order by id`).map((r) => r.content as string);

for (const ws of BOTH) test(`${WS[ws]} 다른 분이 생기부 목록에서 먼저 숨긴 학생을 내가 또 숨김: 오류로 막히지 않거나 까닭을 알리고, 다른 학생은 그대로`, async ({ page: p }) => {
  await openAs(p, OWNER, `/#/${ws}/record/${S[`${ws} ${KIDS[0]}`]}`, 60_000); const b = p.getByRole("button", { name: "생기부 목록에서 숨기기", exact: true }); await expect(b).toBeVisible(); const r = ((await call(ws, "admList")).rows as J[]).find((x) => x.student_id === S[`${ws} ${KIDS[0]}`])!; await call(ws, "admRecordListHide", { hidden: true, tracks: [{ track_id: r.track_id, ver: r.ver }] });
  await b.click(); await p.getByRole("dialog").getByRole("button", { name: "숨기기", exact: true }).click(); await expect(toasts(p)).not.toBeEmpty(); await late(p); await shot(p, `${ws}_1_둘이숨김`); console.log(`[${ws}] 알림: ${await toasts(p).innerText()}`);
  const h = await db`select t.student_id::text as s from admission.profiles x join people.student_tracks t on t.id = x.track_id where x.diag_hidden_at is not null`; expect(h.map((x) => x.s)).toEqual([S[`${ws} ${KIDS[0]}`]]);
});

const cases = async (p: Page) => { await openAs(p, OWNER, "/#/weiz/record/exemplars", 60_000); const c = p.getByLabel("저장된 문장"); const got = p.waitForResponse((r) => { const b = r.request().postDataJSON() as J | null; return b?.action === "admExList" && b.category === ""; }); await c.getByLabel("분류", { exact: true }).selectOption(""); await got; await p.waitForTimeout(300); /* 둘째 목록까지 그려진 뒤 — 그 답이 누르는 순간에 오면 줄이 밀린다 */ await expect(c.locator("tbody tr")).toHaveCount(2); return { row: (t: string) => c.locator("tbody tr").filter({ hasText: t }) }; };
const ed = (p: Page) => p.getByRole("dialog", { name: "문장 고치기" });
test("작업공간 A 합격 사례: 다른 분이 먼저 고친 문장을 내가 고쳐 저장함: 덮지 않고 알림", async ({ page: p }) => {
  const c = await cases(p); await c.row(ONE).getByRole("button", { name: "고치기" }).click(); await db`update admission.exemplars set content = '가상으로 먼저 고친 글', ver = ver + 1 where content = ${ONE}`;
  await ed(p).getByLabel("고칠 내용").fill("내가 고친 가상 글"); await ed(p).getByRole("button", { name: "저장", exact: true }).click(); await late(p); await shot(p, "weiz_2_문장_같은줄"); expect(await texts()).toEqual(["가상으로 먼저 고친 글", TWO]); await expect(p.locator("body")).toContainText("다른 분이 이 문장을 먼저 고쳤습니다");
});
test("작업공간 A 합격 사례: 다른 분이 고친 문장을 모르고 삭제함: 그대로 지우지 않고 알림", async ({ page: p }) => {
  const c = await cases(p); await db`update admission.exemplars set content = '가상으로 다시 잘 고쳐 둔 글', ver = ver + 1 where content = ${ONE}`;
  await c.row(ONE).getByRole("button", { name: "삭제" }).click(); await p.getByRole("dialog", { name: "문장 삭제" }).getByRole("button", { name: "삭제", exact: true }).click(); await late(p); await shot(p, "weiz_3_문장_삭제"); expect(await texts()).toEqual(["가상으로 다시 잘 고쳐 둔 글", TWO]);
});
test("작업공간 A 합격 사례: 문장이 끼어든 뒤 둘째 문장을 고치고 첫 문장을 지움: 누른 그 문장만", async ({ page: p }) => {
  const c = await cases(p); await db`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content, created_by) values ('weiz', null, 'sci_research', 'text', '', '끼어든 가상 문장', ${OWNER})`;
  await c.row(TWO).getByRole("button", { name: "고치기" }).click(); await ed(p).getByLabel("고칠 내용").fill("내가 고친 둘째 가상 글"); await ed(p).getByRole("button", { name: "저장", exact: true }).click(); await expect(c.row("끼어든")).toHaveCount(1);
  await c.row(ONE).getByRole("button", { name: "삭제" }).click(); await p.getByRole("dialog", { name: "문장 삭제" }).getByRole("button", { name: "삭제", exact: true }).click(); await expect(c.row(ONE)).toHaveCount(0); await shot(p, "weiz_4_문장_끼어듦"); expect(await texts()).toEqual(["내가 고친 둘째 가상 글", "끼어든 가상 문장"]);
});
test("작업공간 A 합격 사례 파일: 창을 연 사이 다른 분이 이름을 고침 → 나는 학교만 고쳐 저장: 다른 분이 고친 이름이 되돌아가지 않음", async ({ page: p }) => {
  await openAs(p, OWNER, "/#/weiz/record/exemplars", 60_000); await p.getByRole("button", { name: /이름·학교 고치기$/ }).first().click(); const d = p.getByRole("dialog", { name: "이름·학교 고치기" }); await expect(d.getByLabel("합격자 이름")).toHaveValue("가상합격처음");
  await call("weiz", "admExFileSave", { file_id: S.f, person: "가상다른분이고침", school: "가상처음중", outcome: "sci_final" }); await d.getByLabel("학교", { exact: true }).fill("가상내가고친중"); await d.getByRole("button", { name: "저장", exact: true }).click(); await late(p); await shot(p, "weiz_5_파일_이름덮음");
  expect((await db`select display_name as n from admission.exemplar_files where id = ${S.f}`)[0].n, "다른 분이 고친 이름").toBe("가상다른분이고침");
});
test("작업공간 A 합격 사례 파일: 창을 연 사이 다른 분이 합격 구분을 바꿈 → 나는 이름만 고쳐 저장: 구분이 파일 · 문장 모두 되돌아가지 않음", async ({ page: p }) => {
  const was = (await db`select display_name as n, school_name as s, outcome as o from admission.exemplar_files where id = ${S.f}`)[0], to = was.o === "gifted_doc" ? "sci_doc" : "gifted_doc", ex = async () => (await db`select distinct outcome as o from admission.exemplars where file_id = ${S.f}`).map((r) => r.o);
  await openAs(p, OWNER, "/#/weiz/record/exemplars", 60_000); await p.getByRole("button", { name: /이름·학교 고치기$/ }).first().click(); const d = p.getByRole("dialog", { name: "이름·학교 고치기" }); await expect(d.getByLabel("합격자 이름")).toHaveValue(was.n);
  await call("weiz", "admExFileSave", { file_id: S.f, person: was.n, school: was.s, outcome: to }); const kinds = await ex();
  await d.getByLabel("합격자 이름").fill("가상내가고친이름"); await d.getByRole("button", { name: "저장", exact: true }).click(); await late(p); await shot(p, "weiz_6_파일_구분되돌림");
  expect([(await db`select outcome as o from admission.exemplar_files where id = ${S.f}`)[0].o, await ex()], "다른 분이 바꾼 구분").toEqual([to, kinds]); await expect(d.getByRole("alert")).toContainText("다른 분"); await expect(d.getByLabel("합격 구분 고치기")).toHaveValue(to);
  await d.getByRole("button", { name: "저장", exact: true }).click(); await expect(d).toHaveCount(0); expect({ ...(await db`select display_name as n, outcome as o from admission.exemplar_files where id = ${S.f}`)[0] }).toEqual({ n: "가상내가고친이름", o: to });
});

// 목록 121번: 저장한 바로 뒤(목록이 새로 오기 전) 같은 파일을 다시 엶
test("작업공간 A 합격 사례 파일의 이름을 고쳐 저장한 바로 뒤 다시 고치기: 방금 저장한 이름으로 열리고 이어 저장됨", async ({ page: p }) => {
  await openAs(p, OWNER, "/#/weiz/record/exemplars", 60_000); const fix = p.getByRole("button", { name: /이름·학교 고치기$/ }).first(), d = p.getByRole("dialog", { name: "이름·학교 고치기" }), put = () => d.getByRole("button", { name: "저장", exact: true }).click();
  await fix.click(); await d.getByLabel("합격자 이름").fill("가상방금고친이름"); const h = await holdNext(p, "admExFiles"); await put(); await expect(d).toHaveCount(0); await expect.poll(h.held).toBe(true);
  await fix.click(); await shot(p, "weiz_121_파일_다시_열기"); await expect.soft(d.getByLabel("합격자 이름")).toHaveValue("가상방금고친이름"); await d.getByLabel("학교", { exact: true }).fill("가상이어고친중"); await put(); await expect(d, "내 앞 저장을 다른 분 것으로 막지 않음").toHaveCount(0); h.free();
  const r = (await db`select display_name as n, school_name as s from admission.exemplar_files where id = ${S.f}`)[0]; expect([r.n, r.s]).toEqual(["가상방금고친이름", "가상이어고친중"]);
});
