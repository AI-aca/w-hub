// 자소서를 저장한 직후에 이어 써도 글이 빠지지 않음(12-31): 저장이 끝난 뒤 새 글을 받아 오는 동안 칸이 저장 앞 글로 돌아가, 그때 한 칸을 고치면 옆 칸 글이 빠진 채 다시 저장됐다.
//   선생님 화면과 학생 링크에서, 받아 오는 답을 붙잡아 둔 채(느린 인터넷 흉내) 이어 쓰고 다시 저장해 DB 의 글까지 본다.
// 자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다.
import { expect as base, test, type Page, type Route } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 30_000 }), db = testDb(), OW = "owner@test.kr";
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 30_000 });
const S: J = {}, SCH = "가상이어과학고", Q = "가상 나눈 문항", Q2 = "가상 한 칸 문항", CUT = "[상세분할]";
let call: (a: string, b?: J) => Promise<J>;
const part = (p: Page, n: 1 | 2) => p.getByRole("textbox", { name: `가상 작은 문항 ${n}`, exact: true });
const last = async () => (await db`select content from admission.essays where track_id = ${S.tid} order by id desc limit 1`)[0]?.content;
/** 이 이름의 읽기 답을 풀어 줄 때까지 붙잡는다. held = 붙잡은 수 */
async function hold(p: Page, action: string): Promise<{ held: () => number; free: () => void }> {
  let n = 0, free = () => {};
  const open = new Promise<void>((ok) => { free = ok; });
  await p.route(API, async (r) => {
    let a = ""; try { a = r.request().postDataJSON()?.action ?? ""; } catch { /* 글이 아닌 요청 */ }
    if (a === action) { n++; await open; }
    await r.fallback();
  });
  return { held: () => n, free };
}
async function save(p: Page): Promise<void> {
  await p.locator(".head, .ps-top").getByRole("button", { name: "저장", exact: true }).click();
  await p.getByRole("dialog", { name: "자소서 저장" }).getByRole("button", { name: "저장" }).click();
}
/** 두 칸을 저장 → 새 글을 기다리는 동안 둘째 칸을 이어 씀 → 다시 저장 */
async function walk(p: Page, action: string, a: string, b: string): Promise<void> {
  await part(p, 1).fill(a); await part(p, 2).fill(b);
  const h = await hold(p, action);
  await save(p);
  await expect.poll(last).toBe(`${a}${CUT}${b}`);
  await expect.poll(h.held, "새 글을 받아 오는 중").toBeGreaterThan(0);
  await p.getByRole("tab", { name: "빠진 것 점검" }).click(); // 화면이 다시 그려져도 방금 저장한 글이 그대로(전에는 여기서 저장 앞 글로 돌아감)
  await part(p, 2).press("End"); await part(p, 2).pressSequentially(" 더 씀");
  await expect(part(p, 1), "기다리는 동안 첫 칸").toHaveValue(a);
  await expect(part(p, 2), "기다리는 동안 이어 쓴 칸").toHaveValue(`${b} 더 씀`);
  h.free();
  await expect(p.locator(".head, .ps-top").getByRole("button", { name: "저장", exact: true })).toBeEnabled();
  await save(p);
  await expect.poll(last, "다시 저장한 글").toBe(`${a}${CUT}${b} 더 씀`);
}

test.beforeAll(async () => { resetDb(); await db`update core.workspace_areas set ready = true where area = 'admission'`; });
test.afterAll(() => db.end());
test.beforeEach(async ({ request }) => {
  const tk = await token(request, OW, "원장");
  call = (a, b = {}) => apiCall(request, a, b, tk, "weiz");
});

test("준비: 가상 학생 하나 · 작은 문항이 둘인 문항", async () => {
  const cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  S.sid = (await call("studentSave", { name: "가상이어갑", center_id: cid, school_name: "가상중학교" })).id;
  await call("studentTrackSave", { student_id: S.sid, school_year: 2028 });
  await call("admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true,
    questions: [{ label: Q, content: "가상 문항 내용입니다.", limit_chars: "", details: [{ title: "가상 작은 문항 1", limit_chars: 50 }, { title: "가상 작은 문항 2", limit_chars: 50 }] }, { label: Q2, content: "가상 둘째 문항 내용입니다.", limit_chars: 100, details: [] }] });
  S.tid = ((await call("admList")).rows as J[]).find((r) => r.student_id === S.sid)!.track_id;
  await call("admProfileSave", { track_id: S.tid, ver: 0, target_school: SCH });
});

test("선생님: 저장한 직후 이어 써도 옆 칸 글과 선생님 의견이 남음", async ({ page: p }) => {
  await openAs(p, OW, `/#/weiz/essay/${S.sid}/${S.tid}`, 60_000);
  await p.getByRole("tab", { name: "선생님 의견" }).click();
  const fb = p.getByRole("textbox", { name: "문항별 선생님 의견" });
  await fb.fill("가상 의견");
  await walk(p, "admEssayGet", "가상 첫째 글", "가상 둘째 글");
  await p.getByRole("tab", { name: "선생님 의견" }).click();
  await expect(fb).toHaveValue("가상 의견");
  await prPhoto(p, 934, "teacher-after-save");
});

test("학생 링크: 저장한 직후 이어 써도 옆 칸 글이 남음", async ({ page: p }) => {
  const l = await call("admLink", { track_id: S.tid });
  await prepare(p);
  await p.goto(`/?student=${l.token}`);
  await p.getByRole("button", { name: "본인 자소서 쓰기" }).click({ timeout: 60_000 });
  await walk(p, "stuEssayGet", "가상 학생 첫째", "가상 학생 둘째");
  await prPhoto(p, 934, "student-after-save", 1280);
});

test("학생 링크: 저장 뒤 새 글을 못 받아 온 채 다른 문항을 저장해도 앞 문항이 저장한 글 그대로", async ({ page: p }) => {
  const l = await call("admLink", { track_id: S.tid }), by = async (q: string) => (await db`select content from admission.essays where track_id = ${S.tid} and question_label = ${q} order by id desc limit 1`)[0]?.content;
  await prepare(p);
  await p.goto(`/?student=${l.token}`);
  await p.getByRole("button", { name: "본인 자소서 쓰기" }).click({ timeout: 60_000 });
  const a = "가상 끊긴 첫째", b = "가상 끊긴 둘째", saveBtn = p.locator(".ps-top").getByRole("button", { name: "저장", exact: true }), pick = p.getByRole("combobox", { name: "문항", exact: true });
  await part(p, 1).fill(a); await part(p, 2).fill(b);
  let lost = 0; const cut = (r: Route) => { let x = ""; try { x = r.request().postDataJSON()?.action ?? ""; } catch { /* 글이 아닌 요청 */ } if (x !== "stuEssayGet") return r.fallback(); lost++; return r.abort(); };
  await p.route(API, cut);
  await save(p);
  await expect.poll(() => by(Q)).toBe(`${a}${CUT}${b}`);
  await expect.poll(() => lost, "새 글을 받아 오지 못함").toBeGreaterThan(0);
  await expect(saveBtn).toBeEnabled();
  await p.unroute(API, cut);
  await expect(part(p, 1)).toHaveValue(a);
  await pick.selectOption({ label: Q2 });
  await p.getByRole("textbox", { name: "자소서 글", exact: true }).fill("가상 둘째 문항 글");
  const h = await hold(p, "stuEssayGet");
  await save(p);
  await expect.poll(() => by(Q2)).toBe("가상 둘째 문항 글");
  await expect.poll(h.held, "새 글을 받아 오는 중").toBeGreaterThan(0);
  await pick.selectOption({ label: Q });
  await expect(part(p, 1), "앞 문항 첫 칸").toHaveValue(a);
  await expect(part(p, 2), "앞 문항 둘째 칸").toHaveValue(b);
  await prPhoto(p, 937, "student-other-item", 1280);
  h.free();
  await expect(saveBtn).toBeEnabled();
  await expect(part(p, 1), "받아 온 뒤에도").toHaveValue(a);
});
