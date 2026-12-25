// 한 센터만 맡은 선생님이 센터 밖 학생의 자료(이름 · 성적 · 입시 글)를 볼 수 있는 때가 있는가 — 주소를 직접 쳤을 때 · 화면을 켜 둔 채 권한이 좁아졌을 때 · 같은 탭에서 사람이 바뀌었을 때.
//   서버 응답(본문에 표지 글이 실렸는지)과 화면(잠깐이라도 그려졌는지 — MutationObserver 로 처음부터 끝까지)을 따로 본다. 서버만 보는 훑기는 tests/server/scope_ids_test.ts.
//   자료는 모두 가상. 센터 밖 학생의 이름 · 학교 · 메모 · 자소서에 표지 글을 넣는다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const Y = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const WS = "weiz", MARK = "밖표지", MARK2 = "영역표지", I: J = {}; // MARK = 센터 밖 학생의 자료 · MARK2 = 영역 권한을 빼면 볼 수 없는 자료(모의고사 · 지원학교)
const SPLIT = ["students", "scores_naesin", "admission", "analysis"]; // 센터로 나뉘는 영역(모의고사 · 실전특강 등은 센터로 나뉘지 않아 그 권한이 있으면 모든 센터 학생이 보인다)

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: I.owner, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const grant = (rq: APIRequestContext, email: string, center_ids: number[] | null, ws = WS) =>
  call(rq, "userSave", { email, status: "approved", memberships: SPLIT.map((area) => ({ workspace_id: ws, area, role: "editor", center_ids })) });

/** 화면에 표지 글이 그려진 순간과, 서버 응답 가운데 표지 글이 실린 동작을 모은다 */
interface Watch { bodies: string[]; asked: string[]; seen: () => Promise<string[]>; clear: () => Promise<void> }
async function watch(page: Page, mark = MARK): Promise<Watch> {
  const bodies: string[] = [], asked: string[] = [], seen: string[] = [];
  await page.exposeFunction("__seen", (s: string) => { seen.push(s); });
  await page.addInitScript((mark) => {
    const real = Date.now.bind(Date); // 창 돌아오기 확인은 15초에 한 번(permwatch.ts FOCUS_GAP) — 기다리지 않고 시계만 앞으로
    Date.now = () => real() + ((window as unknown as { __skip?: number }).__skip ?? 0);
    const look = () => { if ((document.documentElement?.textContent ?? "").includes(mark) || [...document.querySelectorAll("input, textarea")].some((e) => (e as HTMLInputElement).value.includes(mark))) (window as unknown as { __seen: (s: string) => void }).__seen(location.hash); };
    new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
  }, mark);
  page.on("response", async (r) => {
    if (r.url() !== API || r.request().method() !== "POST") return;
    const a = String((r.request().postDataJSON() as J | null)?.action ?? "");
    asked.push(`${a} ${r.status()}`);
    if ((await r.text().catch(() => "")).includes(mark)) bodies.push(a);
  });
  return { bodies, asked, seen: () => Promise.resolve([...new Set(seen)]), clear: () => { bodies.length = asked.length = seen.length = 0; return Promise.resolve(); } };
}
/** 센터 밖 학생을 여는 주소 모두 */
const urls = (): string[] => [
  ...["", "/mock", "/naesin", "/class", "/scores", "/admission", "/history"].map((t) => `students/${I.X}${t}`),
  ...["record", "essay", "interview", "apply", "naesin", "mock", "class"].map((m) => `${m}/${I.X}`),
  `record/${I.X}/basis`, `essay/${I.X}/${I.tX}`, `interview/${I.X}/${I.tX}`, `apply/${I.X}/${I.tX}`, `admission/${I.X}/essay/${I.tX}`,
];
const settle = async (page: Page) => { await expect(page.locator("main.main .loading")).toHaveCount(0, { timeout: 45_000 }); await page.waitForTimeout(300); };

test("준비: 영역 켜기 · 센터 1 학생과 센터 2 학생(표지 글: 이름 · 학교 · 메모 · 내신 · 자소서)", async ({ request }) => {
  I.owner = await token(request, "owner@test.kr", "원장");
  sql("update core.workspace_areas set ready = true");
  const cs = (await call(request, "me")).centers.filter((c: J) => c.workspace_id === WS);
  [I.c1, I.c2] = [cs[0].id, cs[1].id];
  I.Y = (await call(request, "studentSave", { name: "가상안", center_id: I.c1, school_name: "가상중" })).id;
  I.X = (await call(request, "studentSave", { name: `가상${MARK}`, center_id: I.c2, school_name: `${MARK}중`, memo: `${MARK} 메모` })).id;
  for (const id of [I.Y, I.X]) await call(request, "studentTrackSave", { student_id: id, school_year: Y + 2 });
  I.tX = (await call(request, "admList")).rows.find((r: J) => r.student_id === I.X).track_id;
  sql(`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_at) values (${I.tX}, '가상과학고', '1번', '${MARK} 자소서 글', '학생', now())`);
  // 영역 권한으로만 가리는 자료: 모의고사(응시 하나) · 지원학교 · 실전특강 과정
  await call(request, "admProfileSave", { track_id: I.tX, ver: 0, target_school: `${MARK2}과학고` });
  const mock = (await call(request, "mockCreate", { school_year: Y + 2, round: 1, title: `${MARK2} 모의` })).id;
  let g = await call(request, "mockGet", { id: mock });
  await call(request, "mockConfigSave", { id: mock, ver: g.exam.ver, revs: g.exam.revs, school_year: Y + 2, round: 1, title: g.exam.title, date: g.exam.date ?? null, conv: g.exam.conv, memo: "", areas: g.exam.areas, in_mock_total: true, class_session_id: null,
    items: { math: [{ id: null, no: "1", area: "대수", max: 10 }], sci: [{ id: null, no: "1", area: "물리", max: 10 }] }, cutoffs: [] });
  g = await call(request, "mockTakerAdd", { id: mock, student_ids: [I.X] });
  await call(request, "mockPaste", { id: mock, cells: ["math", "sci"].map((k) => ({ attempt_id: g.takers[0].id, item_id: g.items[k][0].id, value: 7, from: null })) });
  await call(request, "classSetup", { kind: "course", name: "가상 과정" });
  await call(request, "rosterAdd", { course_id: (await call(request, "classMeta")).courses[0].id, student_ids: [I.X] });
  // 작업공간 B: 센터를 하나 더 만들고 그 센터 학생
  await call(request, "centerSave", { ws: "yonsei", name: "가상둘째센터", active: true });
  [I.b1, I.b2] = (await call(request, "me")).centers.filter((c: J) => c.workspace_id === "yonsei").map((c: J) => c.id);
  I.XB = (await call(request, "studentSave", { ws: "yonsei", name: `가상${MARK}비`, center_id: I.b2, school_name: `${MARK}중` })).id;
  await call(request, "studentTrackSave", { ws: "yonsei", student_id: I.XB, school_year: Y + 1 });
  I.tXB = (await call(request, "admList", { ws: "yonsei" })).rows.find((r: J) => r.student_id === I.XB).track_id;
  await call(request, "admProfileSave", { ws: "yonsei", track_id: I.tXB, ver: 0, target_school: `${MARK2}외고` });
  // 내신 점수: 두 작업공간의 센터 밖 학생
  for (const [ws, c, x] of [[WS, I.c2, I.X], ["yonsei", I.b2, I.XB]]) {
    await call(request, "naesinSubjectSave", { ws, center_id: c, name: "수학", layout: "basic" });
    sql(`insert into org.schools (workspace_id, center_id, name, level, sort) values ('${ws}', ${c}, '${MARK}중', '중', 1) on conflict do nothing`);
    const ex = (await call(request, "naesinExamEnsure", { ws, center_id: c, school_year: Y, semester: 1, period: "중간", subject: "수학" })).id;
    sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status) select ${ex}, '${x}', ${c}, (select id from org.schools where workspace_id = '${ws}' and name = '${MARK}중' limit 1), '중2', 77, '정상'`);
  }
  for (const e of ["oc-one@test.kr", "oc-cut@test.kr"]) await token(request, e, "가상선생");
  await grant(request, "oc-one@test.kr", [I.c1]);
});

test("센터 1 만 맡은 선생님: 센터 밖 학생의 주소를 직접 쳐도 자료가 응답에도 화면에도 없음(새로 고침 · 이어서 옮김)", async ({ page }) => {
  test.setTimeout(150_000);
  const w = await watch(page);
  await prepare(page); await page.goto("/"); await loginAs(page, "oc-one@test.kr", "가상선생");
  for (const u of urls()) { await page.goto(`/#/${WS}/${u}`); await settle(page); }
  for (const u of [`students/${I.X}`, `record/${I.X}`, `essay/${I.X}/${I.tX}`, `naesin/${I.X}`]) { await page.goto(`/#/${WS}/${u}`); await page.reload(); await settle(page); }
  for (const m of ["students", "record", "essay", "interview", "apply", "naesin", "home"]) { await page.goto(`/#/${WS}/${m}`); await settle(page); }
  expect(w.asked, "서버가 막음").toContain("studentGet 403");
  expect(w.bodies, "표지 글이 실린 응답").toEqual([]);
  expect(await w.seen(), "표지 글이 그려진 화면").toEqual([]);
  // 대조: 제 센터 학생은 열림(지켜보기가 헛돌지 않게 — 화면은 정상)
  await page.goto(`/#/${WS}/students/${I.Y}`);
  await expect(page.getByRole("heading", { name: "가상안" })).toBeVisible();
});

/** 센터로 나뉘는 자료가 나올 수 있는 화면 모두(재 본 표의 화면 + 남지 않던 화면) */
const screens = (ws: string): string[] => {
  const b = ws === "yonsei", x = b ? I.XB : I.X, t = b ? I.tXB : I.tX, q = `?c=${b ? I.b2 : I.c2}&y=${Y}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&g=${encodeURIComponent("중2")}&e=1-${encodeURIComponent("중간")}`;
  return ["home", ...["input", "stats", "school", "student", "honor", "qinput", "qreport", "qstats", "qlist"].map((k) => `naesin/${k}${q}`),
    "students?y=all", "record?y=all", "essay?y=all", "interview?y=all", "interview/ps?y=all", "interview/mock?y=all", "apply?y=all", "apply/materials", "mock", ...(b ? ["daily", "diag"] : ["class"]),
    `students/${x}`, ...["naesin", "mock", "class", "record", "essay", "interview", "apply"].map((m) => `${m}/${x}`), `interview/${x}/1`, `essay/${x}/${t}`, `interview/${x}/${t}`];
};
/** 주소만 바꿔(새로 고치지 않고) 화면을 차례로 열고, 표지 글이 보인 화면을 돌려준다 */
async function visit(page: Page, ws: string, mark: string): Promise<string[]> {
  const out: string[] = [];
  for (const u of screens(ws)) {
    await page.evaluate((h) => { location.hash = h; }, `#/${ws}/${u}`);
    await page.waitForTimeout(150); await settle(page);
    if (await page.evaluate((k) => document.body.innerText.includes(k) || [...document.querySelectorAll("input, textarea")].some((e) => (e as HTMLInputElement).value.includes(k)), mark)) out.push(u.split("?")[0].replace(/[0-9a-f-]{36}/, "<학생>").replace(/\/\d{2,}$/, "/<등록>"));
  }
  return out;
}
// 화면마다가 아니라 공용 자리(shell/main.ts dropStale)에서 받아 둔 자료를 통째로 비우는지: 한 창에서 모든 화면을 열어 자료를 쌓고, 권한을 줄인 뒤, 바뀐 것을 알게 되는 때(창으로 돌아옴 · 메뉴 옮김) 모든 화면을 다시 연다
for (const [ws, name, cut, when, min] of [["weiz", "A", "센터", "창으로 돌아옴", 20], ["yonsei", "B", "센터", "메뉴 옮김", 15], ["weiz", "A", "영역", "메뉴 옮김", 5], ["yonsei", "B", "영역", "창으로 돌아옴", 3]] as const) {
  test(`작업공간 ${name}: 화면을 켜 둔 채 ${cut} 권한이 줄어듦 — ${when}: 받아 둔 자료가 모두 비워지고 어느 화면에도 없음`, async ({ page, request }) => {
    test.setTimeout(300_000);
    const email = `oc-${ws}@test.kr`, mark = cut === "센터" ? MARK : MARK2;
    const all = [...SPLIT, ...(ws === WS ? ["scores_mock", "class", "scores_weekly"] : [])].map((area) => ({ workspace_id: ws, area, role: "editor", center_ids: null }));
    await token(request, email, "가상선생");
    await call(request, "userSave", { email, status: "approved", memberships: all });
    const w = await watch(page, mark);
    await prepare(page); await page.goto("/"); await loginAs(page, email, "가상선생");
    const before = await visit(page, ws, mark);
    await page.evaluate((h) => { location.hash = h; }, `#/${ws}/home`); await settle(page);
    await page.waitForTimeout(3500); // 옮길 때 확인(3초에 한 번)이 줄이기 전에 끝나게
    await page.evaluate(() => { (window as unknown as { __old: boolean }).__old = true; });
    if (cut === "센터") await grant(request, email, [ws === "yonsei" ? I.b1 : I.c1], ws);
    else await call(request, "userSave", { email, status: "approved", memberships: all.filter((m) => m.area === "students") });
    if (when === "창으로 돌아옴") await page.evaluate(() => { (window as unknown as { __skip: number }).__skip = 16_000; window.dispatchEvent(new Event("focus")); });
    else await page.evaluate((h) => { location.hash = h; }, `#/${ws}/students`);
    await page.waitForFunction(() => !(window as unknown as { __old?: boolean }).__old, undefined, { timeout: 15_000 }); // 다시 불러와 앞에 받아 둔 것이 모두 사라짐
    await expect(page.locator("#toasts")).toContainText("권한이 바뀌어", { timeout: 45_000 });
    await settle(page); await w.clear();
    expect(before.length, "줄이기 전에는 보임(지켜보기가 헛돌지 않음)").toBeGreaterThanOrEqual(min);
    expect(await visit(page, ws, mark), "줄인 뒤에도 보이는 화면").toEqual([]);
    expect(w.bodies, "줄인 뒤 표지 글이 실린 응답").toEqual([]);
    expect(await w.seen(), "줄인 뒤 잠깐이라도 그려진 화면").toEqual([]);
  });
}

test("쓰던 글이 있을 때 센터가 좁아짐: 쓰던 글을 지우지 않고 알리고, 버리면 그때 새로 불러와 센터 밖 학생 자료가 사라짐", async ({ page, request }) => {
  await grant(request, "oc-cut@test.kr", null);
  await watch(page);
  await prepare(page); await page.goto("/"); await loginAs(page, "oc-cut@test.kr", "가상선생");
  await page.goto(`/#/${WS}/students/${I.X}`);
  await page.getByRole("button", { name: "정보 고치기" }).click();
  const dlg = page.getByRole("dialog"), memo = dlg.locator("textarea").first();
  await memo.fill("가상 쓰던 글");
  await grant(request, "oc-cut@test.kr", [I.c1]);
  await page.evaluate(() => { (window as unknown as { __skip: number }).__skip = 16_000; window.dispatchEvent(new Event("focus")); });
  await expect(page.locator("#toasts")).toContainText("쓰던 내용이 있어 화면을 그대로 두었습니다", { timeout: 15_000 });
  await page.waitForTimeout(2500); // 다시 보기(2초)가 한 번 지나도 그대로
  await expect(memo).toHaveValue("가상 쓰던 글");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").last().getByRole("button", { name: /버리/ }).click();
  await expect(page.locator("#toasts")).toContainText("다시 불러왔습니다", { timeout: 45_000 });
  await settle(page);
  expect(await page.evaluate((k) => document.body.innerText.includes(k), MARK)).toBe(false);
});

test("같은 탭에서 사람이 바뀜: 원장이 연 센터 밖 학생이 다음 사람 화면에 남지 않음", async ({ page }) => {
  const w = await watch(page);
  await prepare(page); await page.goto("/"); await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/${WS}/students/${I.X}`);
  await expect(page.getByRole("heading", { name: `가상${MARK}` })).toBeVisible();
  await page.evaluate(() => localStorage.removeItem("whub_token"));
  await page.reload(); await w.clear();
  await loginAs(page, "oc-one@test.kr", "가상선생");
  await page.goto(`/#/${WS}/students/${I.X}`); await settle(page);
  expect(w.bodies).toEqual([]);
  expect(await w.seen()).toEqual([]);
});
