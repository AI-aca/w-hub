// 모의고사: 옛 사이트가 하던 대로 되살린 것(원장님 12-28 "옛 사이트보다 줄어든 것은 되살린다").
//   ① 붙여넣기 — 틀린 칸만 빼고 넣고 어느 학생 · 어느 문항인지 알림(옛 onGridPaste) ② 5,000칸이 넘으면 나눠 차례로 보내 한 번에 끝남 · 도중에 멈추면 어디까지 들어갔는지 알림
//   ③ 엑셀 가져오기 — 칸 수와 관계없이 한 번에 · 만점을 넘는 점수는 만점으로 맞추고 몇 개인지 알림(옛 runImport). 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { toolSheets } from "../../web/src/areas/scores/tool";
import { xlsxBytes } from "../../web/src/shared/core/xlsx";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { API } from "./urls";

const LOAD = { timeout: 60_000 }, S: J = {}, ME = "ow-me@test.kr", PR = 1046, KIDS = 90, NOS = 120; // 90명 × 120문항 = 10,800칸(41명 · 41명 · 8명으로 나뉨)
test.use({ viewport: { width: 1707, height: 897 } });
test.describe.configure({ timeout: 240_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const kid = (i: number) => `가상${String(i).padStart(3, "0")}`;
const scores = async (rq: APIRequestContext, id: number) => new Map(((await call(rq, "mockGet", { id })).takers as J[]).map((t) => [t.name as string, t.m as (number | null)[]]));
const filled = async (rq: APIRequestContext) => [...(await scores(rq, S.big)).values()].filter((m) => m.some((v) => v != null)).length;
// 입력 칸이 만 개가 넘는 표라 칸 · 창을 이름(역할)으로 찾으면 한 번에 몇 초씩 걸린다 → 글자 그대로 CSS 로 찾는다
const cell = (p: Page, n: string, no: number) => p.locator(`input[aria-label="${n} 수학 ${no}번"]`);
const win = (p: Page, title: string) => p.locator("dialog", { has: p.locator("h2", { hasText: title }) });
const press = (p: Page, title: string, name: string) => win(p, title).locator("button", { hasText: name }).last().click(LOAD);
async function pasteAt(p: Page, n: string, text: string): Promise<void> {
  await cell(p, n, 1).focus();
  await p.evaluate((t) => { const d = new DataTransfer(); d.setData("text/plain", t); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }, text);
}
/** 모든 칸이 v 인 큰 표(줄바꿈 · 탭). edit 로 몇 칸만 바꾼다 */
const grid = (v: number, edit: Record<string, string> = {}) => Array.from({ length: KIDS }, (_, r) => Array.from({ length: NOS }, (_, c) => edit[`${r + 1}-${c + 1}`] ?? String(v)).join("\t")).join("\n");
/** 보낸 붙여넣기마다 칸 수를 적고, n 번째 앞에서 before 를 한다 */
async function watchPaste(p: Page, before: (n: number) => Promise<"cut" | "lost" | void> = async () => {}): Promise<number[]> {
  const sent: number[] = [];
  await p.route((u) => u.href === API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action !== "mockPaste") return r.fallback();
    sent.push(b.cells.length);
    const how = await before(sent.length);
    if (how === "lost") await r.fetch({ timeout: 60_000 });
    return how ? r.abort("internetdisconnected") : r.fallback();
  });
  return sent;
}

test.beforeEach(async ({ request: rq }) => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'scores_mock';
    insert into people.students (workspace_id, name, center_id) select 'weiz', '가상' || lpad(g::text, 3, '0'), (select id from org.centers where workspace_id = 'weiz' order by sort limit 1) from generate_series(1, ${KIDS}) g;`);
  S.owner = await token(rq, "owner@test.kr", "가상원장");
  await token(rq, ME, "가상선생");
  await call(rq, "userSave", { email: ME, name: "가상선생", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: "admin", center_ids: null }] });
  const ids = ((await call(rq, "studentList", { limit: 500 })).rows as J[]).filter((s) => /^가상\d/.test(s.name)).sort((a, b) => a.name.localeCompare(b.name)).map((s) => s.id);
  const make = async (round: number, n: number, kids: string[]) => {
    const id = (await call(rq, "mockCreate", { school_year: 2046, round, title: `가상 옛 방식 ${round}차` })).id;
    await call(rq, "mockItemAdd", { id, subject: "math", items: Array.from({ length: n }, (_, i) => ({ no: String(i + 1), area: "대수", max: 10 })) });
    await call(rq, "mockTakerAdd", { id, student_ids: kids });
    return id;
  };
  S.small = await make(1, 3, ids.slice(0, 3)); S.big = await make(2, NOS, ids);
});

test("붙여넣기: 틀린 칸만 빼고 넣고 어느 학생 · 문항인지 알림 — 있던 점수는 그대로, 뺀 칸은 빨간 칸으로 남아 고치면 저장", async ({ page: p, request: rq }) => {
  const g = await call(rq, "mockGet", { id: S.small });
  await call(rq, "mockCell", { id: S.small, attempt_id: (g.takers as J[]).find((t) => t.name === kid(2))!.id, item_id: g.items.math[1].id, value: "4", from: null }); // 이미 있던 점수
  await openAs(p, ME, `/#/weiz/mock/${S.small}/input`, 60_000);
  await expect(cell(p, kid(1), 1)).toBeVisible(LOAD);
  await pasteAt(p, kid(1), "9\t11\t8\n7\t여덟\t-1\n6\t5\t10");
  const d = win(p, "넣지 않은 칸이 있습니다");
  await expect(d).toContainText("6칸을 넣고, 틀린 3칸은 뺐습니다.", LOAD);
  await expect(d.getByTestId("paste-skipped").locator("div")).toHaveText([/가상001.* · 수학 2번: 11 \(만점\(10\) 초과\)/, /가상002.* · 수학 2번: 여덟 \(숫자가 아닙니다\)/, /가상002.* · 수학 3번: -1 \(음수입니다\)/]);
  await expect(p.locator("#toasts")).toContainText("6칸을 붙여넣어 저장했습니다(바뀐 칸 6 · 뺀 칸 3).");
  await prPhoto(p, PR, "paste-skipped"); await prPhoto(p, PR, "paste-skipped-1280", 1280);
  await press(p, "넣지 않은 칸이 있습니다", "확인"); await expect(d).toHaveCount(0);
  expect([...(await scores(rq, S.small)).entries()].sort()).toEqual([[kid(1), [9, null, 8]], [kid(2), [7, 4, null]], [kid(3), [6, 5, 10]]]);
  await expect(p.locator("td.over")).toHaveCount(3); await expect(cell(p, kid(1), 2)).toHaveValue("11"); await expect(cell(p, kid(2), 2)).toHaveValue("여덟");
  await prPhoto(p, PR, "paste-red"); await prPhoto(p, PR, "paste-red-1280", 1280);
  for (const [n, no, v] of [[kid(1), 2, "10"], [kid(2), 2, "8"], [kid(2), 3, "1"]] as const) { await cell(p, n, no).fill(v); await cell(p, n, no).press("Tab"); }
  await expect(p.locator("td.over")).toHaveCount(0, LOAD); await expect(p.locator("dialog[open]"), "혼자인데 다른 분이 바꿨다고 묻지 않음").toHaveCount(0);
  await expect.poll(async () => [...(await scores(rq, S.small)).entries()].sort(), LOAD).toEqual([[kid(1), [9, 10, 8]], [kid(2), [7, 8, 1]], [kid(3), [6, 5, 10]]]);
});

test("붙여넣기 10,800칸: 한 번 누름으로 나눠 차례로 모두 들어감 · 진행이 보임 · 틀린 칸은 묶음과 관계없이 한 번에 알림", async ({ page: p, request: rq }) => {
  await openAs(p, ME, `/#/weiz/mock/${S.big}/input`, 60_000);
  await expect(cell(p, kid(KIDS), NOS)).toBeVisible(LOAD);
  let open = () => {}; const gate = new Promise<void>((ok) => { open = ok; });
  const sent = await watchPaste(p, async (n) => { if (n === 2) await gate; });
  await pasteAt(p, kid(1), grid(7, { "1-2": "99", "90-120": "없음" }));
  await expect(p.getByTestId("paste-parts")).toContainText("붙여넣는 중… 4,920 / 10,800칸", LOAD);
  await prPhoto(p, PR, "paste-parts"); await prPhoto(p, PR, "paste-parts-1280", 1280);
  open();
  const d = win(p, "넣지 않은 칸이 있습니다");
  await expect(d).toContainText("10,798칸을 넣고, 틀린 2칸은 뺐습니다.", LOAD); await expect(p.getByTestId("paste-parts")).toHaveCount(0);
  await expect(d.getByTestId("paste-skipped").locator("div")).toHaveText([/가상001.* · 수학 2번: 99/, /가상090.* · 수학 120번: 없음/]);
  await press(p, "넣지 않은 칸이 있습니다", "확인");
  expect(sent).toEqual([4920, 4920, 960]);
  const all = await scores(rq, S.big), vals = [...all.values()].flat();
  expect([vals.length, vals.filter((v) => v === 7).length, all.get(kid(1))![1], all.get(kid(90))![119]]).toEqual([10_800, 10_798, null, null]);
  await expect(p.locator("td.over")).toHaveCount(2);
});

test("붙여넣기 10,800칸: 도중에 끊기면 어디까지 들어갔는지 알리고, 같은 것을 다시 붙이면 이어서 들어감 · 다른 분이 바꾼 칸이 든 묶음에서 멈춤 · [닫기]로 멈춤", async ({ page: p, request: rq }) => {
  await openAs(p, ME, `/#/weiz/mock/${S.big}/input`, 60_000);
  await expect(cell(p, kid(KIDS), NOS)).toBeVisible(LOAD);
  const toasts = p.locator("#toasts");
  // 둘째 묶음은 서버에 들어갔는데 답만 끊김
  let sent = await watchPaste(p, async (n) => (n === 2 ? "lost" : undefined));
  await pasteAt(p, kid(1), grid(5));
  await expect(toasts).toContainText("10,800칸 가운데 4,920칸까지 넣고 멈췄습니다. 가상042", LOAD); await expect(toasts).toContainText("들어갔는지 알 수 없습니다"); await expect(toasts).toContainText("같은 것을 다시 붙여넣으면 이어서 들어갑니다"); await expect(p.locator(".savest").first()).toHaveText("저장 안 됨");
  await prPhoto(p, PR, "paste-stopped"); await prPhoto(p, PR, "paste-stopped-1280", 1280);
  expect([sent.length, await filled(rq)]).toEqual([2, 82]); await expect(cell(p, kid(41), 1)).toHaveValue("5");
  await p.unrouteAll({ behavior: "wait" }); sent = await watchPaste(p);
  await pasteAt(p, kid(1), grid(5));
  await expect.poll(() => filled(rq), LOAD).toBe(KIDS); await expect(toasts).toContainText("10,800칸을 붙여넣어 저장했습니다", LOAD); await expect(toasts, "혼자인데 다른 분이라 하지 않음").not.toContainText("다른 분"); await expect(p.locator(".savest").first()).toHaveText("저장됨");
  // 둘째 묶음에 다른 분이 바꾼 칸: 첫 묶음은 들어가고 그 묶음부터 넣지 않음
  await p.unrouteAll({ behavior: "wait" });
  const g = await call(rq, "mockGet", { id: S.big }), other = (g.takers as J[]).find((t) => t.name === kid(50))!;
  sent = await watchPaste(p, async (n) => { if (n === 2) await call(rq, "mockCell", { id: S.big, attempt_id: other.id, item_id: g.items.math[0].id, value: "1", from: 5 }); });
  await pasteAt(p, kid(1), grid(6));
  await press(p, "이미 값이 있는 칸을 바꿉니다", "계속");
  await expect(toasts).toContainText("가상042 학생 줄부터는 넣지 않았습니다", LOAD); await expect(toasts).toContainText("다른 분이 바꾼 칸이 1개 있어 그 묶음은 넣지 않았습니다: 가상050");
  let all = await scores(rq, S.big);
  expect([sent.length, all.get(kid(41))![0], all.get(kid(42))![0], all.get(kid(50))![0]]).toEqual([2, 6, 5, 1]); await expect(cell(p, kid(50), 1), "그분이 넣은 값이 보임").toHaveValue("1", LOAD);
  // 보내는 동안 [닫기] → 멈출지 묻고, 멈추면 보내던 묶음까지만
  await p.unrouteAll({ behavior: "wait" });
  let open = () => {}; const gate = new Promise<void>((ok) => { open = ok; });
  sent = await watchPaste(p, async (n) => { if (n === 2) await gate; });
  await pasteAt(p, kid(1), grid(8));
  await press(p, "이미 값이 있는 칸을 바꿉니다", "계속");
  const run = win(p, "붙여넣는 중"); await expect(run).toContainText("4,920 / 10,800칸", LOAD);
  await run.locator(".dh button").click(); await p.locator("dialog button", { hasText: "멈추고 닫기" }).click();
  open();
  await expect(toasts).toContainText("10,800칸 가운데 9,840칸까지 넣고 멈췄습니다. 가상083", LOAD); await expect(toasts).toContainText("멈추기를 눌렀습니다");
  all = await scores(rq, S.big); expect([sent.length, all.get(kid(82))![0], all.get(kid(83))![0]]).toEqual([2, 8, 5]);
});

test("엑셀 가져오기: 10,800칸 한 파일을 한 번에 · 만점을 넘는 점수는 만점으로 맞추고 미리 보기 · 확인 창에서 알림", async ({ page: p, request: rq }) => {
  const center = ((await call(rq, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!;
  await openAs(p, ME, `/#/weiz/mock/${S.small}/manage`, 60_000);
  const row = (i: number) => Array.from({ length: NOS }, (_, c) => (i === 0 && c === 0 ? 12 : i === 1 && c === 4 ? 10.5 : 7));
  const file = xlsxBytes(toolSheets({ year: 2047, round: 1, title: "가상 큰 시험", items: { math: Array.from({ length: NOS }, (_, i) => ({ no: String(i + 1), area: "대수", max: 10 })), sci: [] }, cutoffs: [],
    rows: Array.from({ length: KIDS }, (_, i) => ({ name: kid(i + 1), center: center.name, m: row(i), s: [] })), avg: { m: row(5), s: [] } }));
  await p.locator("input[type=file]").setInputFiles({ name: "가상 큰 시험.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(file) });
  const box = p.locator(".mk-imp");
  await expect(box).toContainText("넣을 점수 10,800개", LOAD); await expect(box).toContainText("문항 만점을 넘는 점수 2개는 문항 만점으로 맞춰 가져옵니다."); await expect(box).not.toContainText("5,000");
  await box.getByTestId("mock-capped").locator("summary").click();
  await expect(box.getByTestId("mock-capped").locator("div")).toHaveText([/^가상001\(.+\) 수학 1번 12 → 10$/, /^가상002\(.+\) 수학 5번 10\.5 → 10$/]);
  await box.getByTestId("mock-capped").scrollIntoViewIfNeeded(); await prPhoto(p, PR, "import-capped"); await prPhoto(p, PR, "import-capped-1280", 1280);
  await p.getByRole("button", { name: "가져오기 실행" }).click();
  const d = p.getByRole("dialog", { name: "가져오기 실행" });
  await expect(d).toContainText("문항 만점을 넘는 점수 2개는 문항 만점으로 맞춰서 가져옵니다");
  await prPhoto(p, PR, "import-ask"); await prPhoto(p, PR, "import-ask-1280", 1280);
  await d.getByRole("button", { name: "가져오기", exact: true }).click();
  await expect(box).toContainText("넣음: 바뀐 칸 10800개", LOAD);
  const id = ((await call(rq, "mockList")).rows as J[]).find((x) => x.school_year === 2047)!.id, all = await scores(rq, id);
  expect([all.size, all.get(kid(1))!.slice(0, 2), all.get(kid(2))![4], [...all.values()].flat().filter((v) => v === 7).length]).toEqual([KIDS, [10, 7], 10, 10_798]);
});
