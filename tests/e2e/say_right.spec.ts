// 알림 · 목록이 실제로 된 일을 그대로 말하는가(할 일 166번 — 저장되는 값은 전에도 맞았고 말만 틀렸다).
//   ① 고치던 문장을 그사이 다른 분이 삭제함 → [저장]: 까닭을 알리고, 삭제된 줄이 목록에 남지 않음. 고치던 글은 칸에 남음(창을 닫기 전에 옮겨 적을 수 있게)
//   ② 다른 분이 먼저 모아 이번에는 하지 않은 파일: 끝 창이 '완료'로 세지 않고 '이미 모은 파일이라 다시 하지 않음'으로 따로 말함. 그 문장이 ② 저장된 문장에도 보임
//   ③ 모의고사 학생을 넣는 사이 다른 시험으로 옮김: '1명을 넣었습니다' 앞에 어느 시험인지. 옮기지 않았으면 전과 같음
//   자료는 모두 가상. AI 는 부르지 않는다(가짜 키 — 걸음마다 서버가 시작하기 전에 막는다).
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 30_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("say_right", false);
const ONE = "가상 첫 문장으로 물의 순환을 관찰함", DOC = "가상 학교생활기록부 학교명 가상별중학교 " + "가상 탐구 문장 ".repeat(40);
test.describe.configure({ timeout: 120_000 }); test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
let tk = "";
const call = (a: string, b: J = {}) => apiCall(S.rq, a, b, tk, "weiz"), toasts = (p: Page) => p.locator("#toasts");
const text = (content: string, file: number | null = null) => db`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content, created_by) values ('weiz', ${file}, 'sci_research', 'text', '', ${content}, ${OWNER})`;

test.beforeAll(async () => {
  test.setTimeout(180_000); resetDb();
  await db`update core.workspace_areas set ready = true where area in ('admission', 'scores_mock')`;
  S.rq = await rqNew.newContext(); tk = await token(S.rq, OWNER, "원장");
  await db`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do nothing`;
  for (const k of ["common", "area1", "area2", "area3"]) await db`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', ${k}, 9999, '가상 지시')`;
  S.files = [];
  for (const n of ["가상합격처음", "가상합격둘째"]) S.files.push((await db`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_path, file_size, parse_status, parsed_text, created_by)
    values ('weiz', 'sci_final', ${n}, '가상처음중', ${`ex/${n}.pdf`}, 1000, 'done', ${DOC}, ${OWNER}) returning id::int as id`)[0].id);
  const center = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id, kid = async (name: string) => (await call("studentSave", { name, center_id: center })).id as string;
  for (const n of [1, 2]) {
    const id = S[`e${n}`] = (await call("mockCreate", { school_year: 2046, round: n, title: `가상 ${n}차 시험` })).id;
    await call("mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 10 }] }); await call("mockTakerAdd", { id, student_ids: [await kid(`가상먼저${n}`)] });
  }
  await kid("가상나중"); await kid("가상그대로");
});
test.beforeEach(async () => { await db`delete from core.jobs where kind = 'ex_extract'`; await db`delete from admission.exemplars`; });
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });
const cases = (p: Page) => openAs(p, OWNER, "/#/weiz/record/exemplars", 60_000);

test("① 고치던 문장을 그사이 다른 분이 삭제함: 까닭을 알리고, 삭제된 줄은 목록에서 사라짐. 쓰던 글은 남음", async ({ page: p }) => {
  await text(ONE); await text("가상 둘째 문장으로 별자리를 관찰함"); await cases(p);
  const c = p.getByLabel("저장된 문장"); await c.getByLabel("분류", { exact: true }).selectOption("");
  const rows = c.locator("tbody tr"), mine = rows.filter({ hasText: ONE }), d = p.getByRole("dialog", { name: "문장 고치기" }); await expect(rows).toHaveCount(2);
  await mine.getByRole("button", { name: "고치기" }).click(); await call("admExDelete", { id: (await db`select id::int as id from admission.exemplars where content = ${ONE}`)[0].id });
  await d.getByLabel("고칠 내용").fill("가상으로 내가 고친 글"); await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toContainText("없는 문장입니다"); await expect(mine, "삭제된 줄").toHaveCount(0); await expect(rows, "남은 줄은 그대로").toHaveCount(1);
  await expect(d.getByLabel("고칠 내용"), "쓰던 글은 남음").toHaveValue("가상으로 내가 고친 글"); await shot(p, "1_저장누름");
  await d.getByRole("button", { name: "취소" }).click(); await p.getByRole("button", { name: "버리고 닫기" }).click(); await expect(d).toHaveCount(0); await expect(mine).toHaveCount(0); await shot(p, "1_닫은뒤");
  expect((await db`select content from admission.exemplars`).map((x) => x.content), "다시 살아나지 않음").toEqual(["가상 둘째 문장으로 별자리를 관찰함"]);
});

test("② 그사이 다른 분이 다 모은 파일: 끝 창이 완료로 세지 않고 따로 말함. 새로 모은 것과 섞이면 둘 다 말함", async ({ page: p }) => {
  const card = p.getByLabel("문장 모을 파일 고르기"), end = p.getByRole("dialog", { name: "문장 모으기 끝" }), log = p.getByLabel("문장 모으기 기록");
  const run = async (n: number) => { await card.getByRole("button", { name: "전체 고르기" }).click(); await card.getByRole("button", { name: `고른 ${n}명 문장 모으기` }).click(); await p.getByRole("dialog", { name: "문장 모으기", exact: true }).getByRole("button", { name: "확인" }).click(); };
  await cases(p); await expect(card.locator("tbody tr")).toHaveCount(2);
  await expect(p.getByLabel("저장된 문장"), "②도 다 받은 뒤에 넣어야 화면이 모르는 문장이 된다").toContainText("저장된 문장 0개");
  for (const f of S.files as number[]) await text(`가상 다른 분이 모은 문장 ${f}`, f); // 화면은 아직 모르고 있음
  await run(2); await expect(end).toContainText("문장 모으기가 모두 끝났습니다. (0건 완료 · 2건은 이미 문장을 모은 파일이라 다시 하지 않음)"); await expect(log).toContainText("이미 문장을 모은 파일이라 다시 하지 않았습니다"); for (const f of S.files as number[]) await expect(p.getByLabel("저장된 문장"), "끝 창이 가리키는 ②에도 보임").toContainText(`가상 다른 분이 모은 문장 ${f}`);
  await shot(p, "2_모두이미모음");
  await end.getByRole("button", { name: "확인" }).click(); expect((await db`select count(*)::int as n from core.jobs where kind = 'ex_extract'`)[0].n, "시작하지 않음").toBe(0);
  // 하나는 이미 모은 것, 하나는 새로 모음(새로 모으는 쪽은 서버 대신 답을 지어 준다 — AI 를 부르지 않게)
  await db`delete from admission.exemplars`; await p.reload(); await expect(card.locator("tbody tr")).toHaveCount(2); await text("가상 다른 분이 모은 문장", S.files[0]);
  await p.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action === "admExExtractStart" && b.file_id === S.files[1]) return r.fulfill({ json: { ok: true, job_id: "00000000-0000-4000-8000-000000000166" } });
    if (b?.action === "admExJobGet") return r.fulfill({ json: { ok: true, job: { id: b.job_id, kind: "ex_extract", status: "done", step: 2, steps: 2, message: "", error: "", result: { added: 1, skipped: 0 } } } });
    return r.fallback();
  });
  await run(2); await expect(end).toContainText("(1건 완료 · 1건은 이미 문장을 모은 파일이라 다시 하지 않음)"); await shot(p, "2_섞임");
});

test("③ 모의고사 학생을 넣는 사이 다른 시험으로 옮김: 알림 앞에 넣은 시험. 옮기지 않았으면 없음", async ({ page: p }) => {
  const d = p.getByRole("dialog", { name: "학생 넣기" }), cell = (n: string) => p.getByLabel(`${n} 수학 1번`, { exact: true }), ask = p.getByRole("dialog", { name: "화면을 옮길까요?" });
  const pick = async (n: string) => { await p.getByRole("button", { name: "+ 학생 넣기" }).first().click(); await d.getByLabel("이름 검색").fill(n); await p.keyboard.press("Enter"); await d.locator("label.item", { hasText: n }).locator("input").check(); };
  await openAs(p, OWNER, `/#/weiz/mock/${S.e1}/input`, 60_000); await expect(cell("가상먼저1")).toBeVisible();
  await pick("가상그대로"); await d.getByRole("button", { name: "1명 넣기" }).click(); await expect(cell("가상그대로")).toHaveCount(1); await expect(toasts(p)).toContainText("1명을 넣었습니다."); await expect(toasts(p), "옮기지 않음").not.toContainText("[");
  await pick("가상나중"); const h = await holdNext(p, "mockTakerAdd"); await d.getByRole("button", { name: "1명 넣기" }).click(); await expect.poll(h.held).toBe(true);
  await p.evaluate((x) => { location.hash = x; }, `#/weiz/mock/${S.e2}/input`); await ask.getByRole("button", { name: "옮기기", exact: true }).click(); await expect(cell("가상먼저2")).toBeVisible();
  h.free(); await expect(toasts(p)).toContainText("[2046학년도 1차] 1명을 넣었습니다."); await shot(p, "3_옮긴뒤");
  await expect(cell("가상나중"), "옮긴 시험의 표에는 없음").toHaveCount(0); const names = async (id: number) => ((await call("mockGet", { id })).takers as J[]).map((t) => t.name).sort();
  expect([await names(S.e1), await names(S.e2)]).toEqual([["가상그대로", "가상나중", "가상먼저1"], ["가상먼저2"]]);
});
