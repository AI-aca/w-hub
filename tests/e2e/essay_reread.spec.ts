// 자소서를 다시 열면 늘 지금 것(12-27): 자소서를 본 뒤 지원·합격에서 지원학교를 바꾸고 다시 열면 옛 학교 문항이 나오고, 거기 쓴 글은 저장이 409 로 거절된 뒤 새로 고치면 사라졌다.
//   ① 편집 · 보기 · 목록 위 큰 창 · 인쇄가 열 때마다 새로 읽음 ② 거절돼도 쓰던 글이 화면에 남고 복사됨(선생님 · 학생 링크) ③ 생기부 탭 · 점수 근거도 다시 열면 새로 받음 ④ 원래 되던 길.
// 자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다.
import { expect as base, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 30_000 }), db = testDb(), shot = shooter("essay_reread"), OW = "owner@test.kr";
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 30_000 });
const S: J = {}, A = "가상옛과학고", B = "가상새과학고", QA = "가상 옛 문항", QB = "가상 새 문항", NAME = "가상다시갑";
const idle = (p: Page) => expect(p.locator(".loading, main.main[aria-busy=true]")).toHaveCount(0);
const box = (p: Page) => p.getByLabel("저장하지 못한 글"), ta = (p: Page) => p.getByLabel("자소서 글", { exact: true });
const saveBtn = (p: Page) => p.locator(".head").getByRole("button", { name: "저장", exact: true });
const go = async (p: Page, h: string) => { await p.evaluate((x) => { location.hash = x; }, h); await idle(p); };
const ed = () => `#/weiz/essay/${S.sid}/${S.tid}`;
const rows = async () => (await db`select school_name as s, question_label as q, content as c from admission.essays where track_id = ${S.tid} order by id`).map((r) => [r.s, r.q, r.c]);
let call: (a: string, b?: J) => Promise<J>;
/** 다른 분이 지원학교를 바꿈(API) */
async function target(school: string): Promise<void> {
  const r = ((await call("admList")).rows as J[]).find((x) => x.student_id === S.sid)!;
  await call("admProfileSave", { track_id: S.tid, ver: r.ver, target_school: school });
}
/** 화면에서 지원·합격 › 입시 정보 창으로 바꿈 */
async function targetByHand(p: Page, school: string): Promise<void> {
  await p.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "지원·합격", exact: true }).click();
  await p.getByRole("button", { name: `${NAME} 지원학교 · 담당 고치기` }).click();
  const d = p.getByRole("dialog", { name: "지원학교 · 담당" });
  await d.getByLabel("과학고 지원학교").fill(school);
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await p.getByRole("dialog", { name: "지원학교 바꾸기" }).getByRole("button", { name: "바꾸기", exact: true }).click();
  await expect(d).toHaveCount(0);
}
async function save(p: Page): Promise<void> {
  await saveBtn(p).click();
  await p.getByRole("dialog", { name: "자소서 저장" }).getByRole("button", { name: "저장" }).click();
}
const clip = (p: Page) => p.addInitScript(() => {
  const w = window as unknown as { __c: string[] }; w.__c = [];
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__c.push(t); return Promise.resolve(); } } });
});
const copied = (p: Page) => p.evaluate(() => (window as unknown as { __c: string[] }).__c.at(-1));

test.beforeAll(async () => { resetDb(); await db`update core.workspace_areas set ready = true where area = 'admission'`; });
test.afterAll(() => db.end());
test.beforeEach(async ({ request }) => {
  const tk = await token(request, OW, "원장");
  call = (a, b = {}) => apiCall(request, a, b, tk, "weiz");
});

test("준비: 가상 학생 하나 · 학교 둘(문항이 다름) · 지원학교 = 옛 학교", async () => {
  const cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  S.sid = (await call("studentSave", { name: NAME, center_id: cid, school_name: "가상중학교" })).id;
  await call("studentTrackSave", { student_id: S.sid, school_year: 2028 });
  for (const [s, q] of [[A, QA], [B, QB]]) await call("admEssaySchoolSave", { school_name: s, school_year: null, include_spaces: true, questions: [{ label: q, content: `${s} 문항 내용입니다.`, limit_chars: 800, details: [] }] });
  S.tid = ((await call("admList")).rows as J[]).find((r) => r.student_id === S.sid)!.track_id;
  await call("admProfileSave", { track_id: S.tid, ver: 0, target_school: A });
});

test("자소서를 본 뒤 지원·합격에서 지원학교를 바꾸고 다시 열면 새 학교 문항 — 편집 · 보기 · 큰 창 · 인쇄", async ({ page: p }) => {
  await openAs(p, OW, `/${ed()}`, 60_000);
  await expect(p.locator(".ps-main")).toContainText(`${A} 문항 내용입니다.`);
  await targetByHand(p, B);
  await go(p, ed());
  await expect(p.locator(".ps-main"), "편집").toContainText(`${B} 문항 내용입니다.`);
  await expect(p.getByLabel("문항", { exact: true })).not.toContainText(A);
  await expect(p.getByLabel("문항", { exact: true }), "고르기 칸에 새 문항 이름").toHaveValue(`${B}|${QB}`);
  await expect(p.getByRole("tab", { name: /지원·합격/ }), "탭 줄도 새 학교").toContainText(B);
  await shot(p, "1_새학교_문항");
  await target(A);
  await p.getByRole("link", { name: "보기", exact: true }).click();
  await expect(p.locator(".ev-page"), "편집에서 보기로 곧장").toContainText(`${A} 문항 내용입니다.`);
  // 인쇄: 화면을 열어 둔 채 바뀌어도 지금 것으로
  await target(B);
  await p.evaluate(() => { const w = window as unknown as { __pt: string[] }; w.__pt = []; window.print = () => { w.__pt.push(document.title); }; });
  await p.getByRole("button", { name: "인쇄", exact: true }).click();
  await expect(p.locator("#paper-print .paper")).toContainText(`${B} 문항 내용입니다.`);
  await expect.poll(() => p.evaluate(() => (window as unknown as { __pt: string[] }).__pt), "파일 이름도 지금 학교(종이를 그린 조금 뒤에 인쇄를 부른다)").toEqual([expect.stringContaining(B)]);
  await p.evaluate(() => dispatchEvent(new Event("afterprint")));
  // 목록 위 큰 창
  const big = p.getByRole("dialog", { name: "자소서 보기" });
  for (const [s, i] of [[B, 0], [A, 1]] as const) {
    if (i) await target(s);
    await go(p, `#/weiz/essay?v=e.${S.sid}.${S.tid}`);
    await expect(big, `큰 창 ${i + 1}번째`).toContainText(`${s} 문항 내용입니다.`);
    if (!i) {
      expect((await big.locator(".bv-h button").allInnerTexts()).filter((x) => /인쇄|PDF/.test(x)), "차례는 어디서나 [인쇄] [PDF로 저장]").toEqual(["인쇄", "PDF로 저장"]);
      await expect(big.locator(".bv-h .btn.pri"), "주 단추는 [인쇄] 하나").toHaveText(["인쇄"]);
      await prPhoto(p, 0, "essay-big"); await prPhoto(p, 0, "essay-big-1280", 1280);
    }
    await go(p, "#/weiz/essay");
    await expect(big).toHaveCount(0);
  }
});

test("쓰는 사이 지원학교가 바뀌어 저장이 거절돼도 쓰던 글이 남음: 상자 · 복사 · 다른 화면에 다녀와도 · 새 문항에 옮겨 저장 · 삭제", async ({ page: p }) => {
  await clip(p);
  await openAs(p, OW, `/${ed()}`, 60_000);
  await expect(p.locator(".ps-main")).toContainText(`${A} 문항 내용입니다.`);
  const T = "가상 선생님이 오래 쓴 글입니다.", FB = "가상 피드백 글입니다.";
  await ta(p).fill(T);
  await p.getByRole("tab", { name: /선생님 의견/ }).click();
  await p.locator(".ps-grid").getByRole("textbox").last().fill(FB);
  await target(B);
  await save(p);
  await expect(p.locator("#toasts")).toContainText("이 학생의 문항이 아닙니다");
  await expect(box(p)).toContainText(T);
  await expect(box(p)).toContainText(FB);
  await expect(p.locator(".ps-main"), "새 학교 문항이 열림").toContainText(`${B} 문항 내용입니다.`);
  await expect(ta(p)).toHaveValue("");
  await expect(saveBtn(p), "저장할 것은 없음").toBeDisabled();
  await expect(p.getByLabel("문항", { exact: true })).toHaveValue(`${B}|${QB}`);
  await expect(p.getByRole("tab", { name: /지원·합격/ })).toContainText(B);
  await shot(p, "2_거절뒤_쓰던글");
  expect(await rows(), "서버에는 아무것도 안 들어감").toEqual([]);
  await go(p, "#/weiz/essay"); await go(p, ed());
  await expect(box(p), "다녀와도 남음").toContainText(T);
  await box(p).getByRole("button", { name: "복사" }).first().click();
  expect(await copied(p)).toBe(T);
  await ta(p).fill(T);
  await save(p);
  await expect(p.locator("#toasts")).toContainText("저장했습니다.");
  await expect.poll(rows).toEqual([[B, QB, T]]);
  for (const n of [1, 0]) {
    await box(p).getByRole("button", { name: "삭제" }).first().click();
    await p.getByRole("dialog", { name: "쓰던 글 삭제" }).getByRole("button", { name: "삭제" }).click();
    if (n) await expect(box(p).getByRole("button", { name: "삭제" })).toHaveCount(n);
  }
  await expect(box(p)).toHaveCount(0);
  await p.reload(); await idle(p);
  await expect(ta(p), "새로 고친 뒤").toHaveValue(T);
});

test("학생 링크: 쓰는 사이 지원학교가 바뀌어 거절돼도 쓰던 글이 남고 새 문항이 열림", async ({ page: p }) => {
  await clip(p);
  const l = await call("admLink", { track_id: S.tid });
  await prepare(p);
  await p.goto(`/?student=${l.token}`);
  await p.getByRole("button", { name: "본인 자소서 쓰기" }).click({ timeout: 60_000 });
  // 아직 아무도 쓰지 않은 학교로 바꿔 두고 연 뒤, 쓰는 사이 되돌린다
  await p.getByRole("button", { name: "← 닫기" }).click();
  await target(A);
  await p.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await expect(p.locator(".ps-main")).toContainText(`${A} 문항 내용입니다.`);
  await ta(p).fill("가상 학생이 오래 쓴 글입니다.");
  await target(B);
  await p.locator(".ps-top").getByRole("button", { name: "저장", exact: true }).click();
  await p.getByRole("dialog", { name: "자소서 저장" }).getByRole("button", { name: "저장" }).click();
  await expect(box(p)).toContainText("가상 학생이 오래 쓴 글입니다.");
  await expect(p.locator(".ps-main")).toContainText(`${B} 문항 내용입니다.`);
  await shot(p, "3_학생_쓰던글");
  await box(p).getByRole("button", { name: "복사" }).click();
  expect(await copied(p)).toBe("가상 학생이 오래 쓴 글입니다.");
});

test("원래 되던 길: 쓰던 글을 두고 다녀와도 이어 씀 · 저장 · 학생이 그사이 쓴 글이 다시 열면 보임 · 먼저 저장한 분이 있으면 묻기 · 이전 버전 · 다른 학생", async ({ page: p }) => {
  await openAs(p, OW, `/${ed()}`, 60_000);
  const T = "가상 선생님이 오래 쓴 글입니다.";
  await expect(ta(p)).toHaveValue(T);
  await ta(p).fill(`${T} 더 씀.`);
  await go(p, "#/weiz/essay"); await go(p, ed());
  await expect(ta(p), "저장하지 않은 글을 두고 다녀와도 그대로").toHaveValue(`${T} 더 씀.`);
  await expect(box(p), "갈 문항이 있으면 상자가 없음").toHaveCount(0);
  await save(p);
  await expect.poll(async () => (await rows()).at(-1)).toEqual([B, QB, `${T} 더 씀.`]);
  await expect(p.locator(".head .savest")).toHaveText("저장됨");
  await expect(saveBtn(p)).toBeDisabled();
  // 학생이 그사이 씀 → 새로 고침 없이 다시 열면 보임
  await db`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${S.tid}, ${B}, ${QB}, '가상 학생이 뒤에 쓴 글.', '학생')`;
  await go(p, "#/weiz/essay"); await go(p, ed());
  await expect(ta(p), "다시 열면 학생 글").toHaveValue("가상 학생이 뒤에 쓴 글.");
  // 쓰는 사이 학생이 또 저장 → 묻고, 그래도 저장
  await ta(p).fill("가상 선생님 마지막 글.");
  await db`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${S.tid}, ${B}, ${QB}, '가상 학생이 또 쓴 글.', '학생')`;
  await go(p, "#/weiz/essay"); await go(p, ed());
  await expect(ta(p)).toHaveValue("가상 선생님 마지막 글.");
  await save(p);
  const c = p.getByRole("dialog", { name: "다른 분이 먼저 저장했습니다" });
  await expect(c, "다시 읽었어도 못 본 글은 묻고 덮음").toBeVisible();
  await c.getByRole("button", { name: "그래도 저장" }).click();
  await expect.poll(async () => (await rows()).at(-1)?.[2]).toBe("가상 선생님 마지막 글.");
  await expect(p.getByLabel("이전 버전").locator("option")).toHaveCount(6);
  await p.reload(); await idle(p);
  await expect(ta(p)).toHaveValue("가상 선생님 마지막 글.");
});

test("옛 학교에 저장한 글이 있어도 다시 열면 새 학교 문항이 먼저 · 옛 글은 문항 고르기에 '(지금 문항에 없음)'으로 남음", async ({ page: p }) => {
  await openAs(p, OW, `/${ed()}`, 60_000);
  await expect(p.locator(".ps-main")).toContainText(`${B} 문항 내용입니다.`);
  await targetByHand(p, A);
  await go(p, ed());
  await expect(p.locator(".ps-main")).toContainText(`${A} 문항 내용입니다.`);
  await p.getByLabel("문항", { exact: true }).selectOption({ label: `(앞 지원학교) [${B}] ${QB}` });
  await expect(ta(p)).toHaveValue("가상 선생님 마지막 글.");
  await go(p, "#/weiz/essay"); await go(p, ed());
  await expect(ta(p), "일부러 고른 옛 문항은 다시 열어도 그대로").toHaveValue("가상 선생님 마지막 글.");
});

test("생기부 탭 · 점수 근거: 다른 화면에 있는 동안 올라온 생기부와 새 진단이 다시 열면 보임", async ({ page: p }) => {
  const put = (n: number, total: number) => db`with f as (insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by)
    values (${S.sid}, 'B', ${`${S.sid}/${n}.pdf`}, ${`가상 생기부 ${n}.pdf`}, 1000, '가상 글자 ' || (select name || ' ' || school_name from people.students where id = ${S.sid}::uuid), now(), 'owner@test.kr') returning id, student_id, stage)
    insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, extracted_json, scores_json, model, created_by, created_by_role)
    select student_id, id, stage, ${total}, 'pass', '{}'::jsonb, '{}'::jsonb, 'test-model', 'owner@test.kr', 'admin' from f`;
  await put(1, 201);
  await openAs(p, OW, `/#/weiz/record/${S.sid}`, 60_000);
  await expect(p.locator("main.main")).toContainText("가상 생기부 1.pdf");
  await go(p, "#/weiz/apply");
  await put(2, 202);
  await go(p, `#/weiz/record/${S.sid}`);
  await expect(p.locator("main.main")).toContainText("가상 생기부 2.pdf");
});

// 흔들림의 까닭(12-28): 주소는 곧바로 바뀌고 주소 바뀜 신호(hashchange)는 조금 뒤에 온다. 그 틈에 늦게 온 답이 화면을 먼저 그리면 자소서를 떠난 적이 없는 것으로 세어 새로 읽지 않았다.
for (const [ws, ko] of [["weiz", "A"], ["yonsei", "B"]] as const) {
  test(`작업공간 ${ko}: 지원학교를 바꾼 바로 뒤 — 주소 신호보다 먼저 그려져도 · 저장이 끝나기 전에 열어도 · 다른 탭에서 바꿔도 · 뒤로 가기로 돌아와도 새 학교 문항`, async ({ page: p, request, context }) => {
    const tk = await token(request, OW, "원장"), rq = (a: string, b: J = {}) => apiCall(request, a, b, tk, ws), nm = `가상바로${ko}`;
    const cid = ((await rq("me")).centers as J[]).find((c) => c.workspace_id === ws)!.id;
    const sid = (await rq("studentSave", { name: nm, center_id: cid, school_name: "가상중학교" })).id as string;
    await rq("studentTrackSave", { student_id: sid, school_year: 2028 });
    if (ws !== "weiz") for (const [s, q] of [[A, QA], [B, QB]]) await rq("admEssaySchoolSave", { school_name: s, school_year: null, include_spaces: true, questions: [{ label: q, content: `${s} 문항 내용입니다.`, limit_chars: 800, details: [] }] });
    const row = async () => ((await rq("admList")).rows as J[]).find((r) => r.student_id === sid)!, tid = (await row()).track_id;
    const set = async (s: string) => rq("admProfileSave", { track_id: tid, ver: (await row()).ver ?? 0, target_school: s });
    const essay = `#/${ws}/essay/${sid}/${tid}`, list = `#/${ws}/apply`, main = p.locator(".ps-main");
    /** 화면의 입시 정보 창에서 지원학교를 바꾸고 [저장]까지 */
    const pick = async (x: Page, s: string) => {
      await x.getByRole("button", { name: `${nm} 지원학교 · 담당 고치기` }).click();
      const d = x.getByRole("dialog", { name: "지원학교 · 담당" }), f = d.getByLabel(ws === "weiz" ? "과학고 지원학교" : "지원학교", { exact: true });
      if (ws === "weiz") await f.fill(s); else await f.selectOption(s);
      await d.getByRole("button", { name: "저장", exact: true }).click();
      await x.getByRole("dialog", { name: "지원학교 바꾸기" }).getByRole("button", { name: "바꾸기", exact: true }).click(); // 정해 둔 학교를 바꾸기 전에 한 번 더 묻는다(두 작업공간)
    };
    await set(A);
    await openAs(p, OW, `/${essay}`, 60_000);
    await expect(main).toContainText(`${A} 문항 내용입니다.`);
    // ① 신호보다 먼저 그림: 주소를 바꾼 그 자리에서 앞 화면의 다시 그리기를 부른다(목록 답이 막 온 것과 같은 때)
    await go(p, list);
    await set(B);
    await p.evaluate((h) => { const q = document.querySelector<HTMLInputElement>("main input[type=search], .side input[type=search]")!; location.hash = h; q.dispatchEvent(new Event("input", { bubbles: true })); }, essay);
    await idle(p);
    await expect(main, "신호보다 먼저 그려져도").toContainText(`${B} 문항 내용입니다.`);
    // ② 저장이 끝나기 전에 열기: 저장 답을 붙잡아 둔 채 자소서로 옮긴다(위에서 API 로 바꿨으므로 목록은 새로 열어 지금 판으로)
    await go(p, list);
    await p.reload(); await idle(p);
    let free = () => {};
    const held = new Promise<void>((r) => { free = r; });
    await p.route("**/api", async (r) => { if (r.request().postDataJSON()?.action === "admProfileSave") await held; await r.continue(); });
    await pick(p, A);
    await p.evaluate((h) => { location.hash = h; }, essay);
    await p.getByRole("dialog").last().getByRole("button", { name: /옮기기/ }).click({ timeout: 5_000 });
    await expect(main).toContainText(`${B} 문항 내용입니다.`);
    free();
    await expect(main, "저장이 끝나면 새 학교").toContainText(`${A} 문항 내용입니다.`);
    await p.unroute("**/api");
    // ③ 다른 탭에서 바꾼 뒤 이 탭에서 다시 열기
    const p2 = await context.newPage();
    await prepare(p2);
    await p2.goto(`/${list}`); await idle(p2);
    await go(p, list);
    await pick(p2, B);
    await expect(p2.getByRole("dialog", { name: "지원학교 · 담당" })).toHaveCount(0);
    await p2.close();
    await go(p, essay);
    await expect(main, "다른 탭에서 바꾼 뒤").toContainText(`${B} 문항 내용입니다.`);
    // ④ 뒤로 가기
    await go(p, list);
    await set(A);
    await p.goBack();
    await expect(main, "뒤로 가기").toContainText(`${A} 문항 내용입니다.`);
  });
}
