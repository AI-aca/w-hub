// 자소서 피드백이 겹쳤을 때(고칠 것 30번, 12-27): 두 선생님이 같은 문항 피드백을 쓰면 나중 분의 [그래도 저장]이 먼저 쓴 피드백을 이전 버전도 없이 지웠다.
//   ① 혼자 저장하는 원래 길 그대로 ② 겹치면 먼저 저장된 글을 보이고 합쳐 저장하거나 그만둠(덮어쓰기만 하는 단추 없음) ③ 묻는 사이 · 저장하는 사이에 또 저장돼도 다시 물음
// 자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다.
import { expect as base, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { secondWindow } from "./save_walk_kit";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 30_000 }), db = testDb(), shot = shooter("essay_fb_clash");
const ONE = "owner@test.kr", TWO = "fb-two@test.kr", SCH = "가상겹침과고", Q1 = "가상 동기", Q2 = "가상 계획", S: J = {};
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 30_000 });
test.beforeAll(async () => { resetDb(); await db`update core.workspace_areas set ready = true where area = 'admission'`; });
test.afterAll(() => db.end());

const url = () => `/#/weiz/essay/${S.sid}/${S.tid}`;
const fb = (p: Page) => p.getByRole("textbox", { name: "문항별 선생님 의견" }), ta = (p: Page) => p.getByRole("textbox", { name: "자소서 글" });
const clash = (p: Page) => p.getByRole("dialog", { name: "다른 분이 먼저 저장했습니다" });
const stored = async (q = Q1) => (await db`select feedback from admission.essay_feedback where track_id = ${S.tid} and question_label = ${q}`)[0]?.feedback;
const essay = async () => (await db`select content from admission.essays where track_id = ${S.tid} order by id desc limit 1`)[0]?.content;
async function save(p: Page): Promise<void> {
  await p.locator(".head").getByRole("button", { name: "저장", exact: true }).click();
  await p.getByRole("dialog", { name: "자소서 저장" }).getByRole("button", { name: "저장" }).click();
}
const saved = async (p: Page) => { await expect(p.locator(".head .savest")).toHaveText("저장됨"); await expect(clash(p)).toHaveCount(0); };
/** 다른 선생님이 지금 판을 보고 저장(API) */
async function other(rq: Parameters<typeof apiCall>[0], text: string, q = Q1): Promise<void> {
  const g = await apiCall(rq, "admEssayGet", { track_id: S.tid }, S.two, "weiz");
  const ver = (g.feedback as J[]).find((f) => f.question_label === q)?.ver ?? 0;
  const r = await apiCall(rq, "admEssaySave", { track_id: S.tid, base: g.base, items: [], feedback: [{ school: SCH, label: q, feedback: text, ver }] }, S.two, "weiz");
  expect(r.ok).toBe(true);
}

test("준비: 선생님 두 분 · 가상 학생 · 문항 둘", async ({ request }) => {
  S.one = await token(request, ONE, "원장");
  const call = (a: string, b: J = {}) => apiCall(request, a, b, S.one, "weiz");
  await token(request, TWO, "가상둘째");
  await call("userSave", { email: TWO, status: "approved", memberships: ["admission", "students"].map((area) => ({ workspace_id: "weiz", area, role: area === "students" ? "viewer" : "editor", center_ids: null })) });
  S.two = await token(request, TWO, "가상둘째");
  const cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  S.sid = (await call("studentSave", { name: "가상겹침갑", center_id: cid, school_name: "가상중학교" })).id;
  await call("studentTrackSave", { student_id: S.sid, school_year: 2028 });
  await call("admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [Q1, Q2].map((label) => ({ label, content: "가상 문항 내용입니다.", limit_chars: 500, details: [] })) });
  S.tid = ((await call("admList")).rows as J[]).find((r) => r.student_id === S.sid)!.track_id;
  await call("admProfileSave", { track_id: S.tid, ver: 0, target_school: SCH });
});

test("원래 되던 길(혼자 저장): 새로 쓰기 · 고치기 · 비우기 · 글과 함께 · 문항 둘 함께 · 새로 고침 뒤 · 묻는 창 없음", async ({ page: p }) => {
  await openAs(p, ONE, url(), 60_000);
  for (const t of ["가상 피드백 하나", "가상 피드백 하나를 고침", ""]) {
    await fb(p).fill(t); await save(p); await saved(p);
    await expect.poll(() => stored()).toBe(t);
  }
  await ta(p).fill("가상 글 하나"); await fb(p).fill("가상 첫 피드백");
  await p.getByRole("combobox", { name: "문항" }).selectOption(`${SCH}|${Q2}`);
  await fb(p).fill("가상 둘째 문항 피드백");
  await save(p); await saved(p);
  await expect.poll(async () => [await essay(), await stored(), await stored(Q2)]).toEqual(["가상 글 하나", "가상 첫 피드백", "가상 둘째 문항 피드백"]);
  await p.reload();
  await expect(ta(p)).toHaveValue("가상 글 하나"); await expect(fb(p)).toHaveValue("가상 첫 피드백");
  await expect(p.locator(".ps-side")).toContainText("마지막 저장");
});

test("두 창이 겹침: 먼저 저장된 글을 보임 · [그래도 저장] 없음 · 취소하면 아무것도 안 바뀜 · 합쳐서 저장하면 두 글이 다 남음 · 먼저 쓴 분 화면에도", async ({ page: a, browser }) => {
  await openAs(a, ONE, url(), 60_000);
  const b = await secondWindow(browser, TWO, url());
  await expect(fb(b)).toHaveValue("가상 첫 피드백");
  await fb(a).fill("먼저 분이 쓴 가상 피드백"); await save(a); await saved(a);
  await fb(b).fill("나중 분이 쓴 가상 피드백"); await save(b);
  const w = clash(b);
  await expect(w).toContainText("이전 버전에도 남지 않습니다");
  await expect(w.getByLabel("먼저 저장된 글")).toHaveText("먼저 분이 쓴 가상 피드백");
  await expect(w.getByLabel("내가 쓴 글")).toHaveText("나중 분이 쓴 가상 피드백");
  await expect(w.getByLabel("합친 글")).toHaveValue("먼저 분이 쓴 가상 피드백\n\n나중 분이 쓴 가상 피드백");
  await expect(w.getByRole("button", { name: "그래도 저장" })).toHaveCount(0);
  await shot(b, "1_겹침_합치기");
  await w.getByRole("button", { name: "취소" }).click();
  await expect(w).toHaveCount(0);
  expect(await stored()).toBe("먼저 분이 쓴 가상 피드백");
  await expect(fb(b), "쓰던 글은 칸에 그대로").toHaveValue("나중 분이 쓴 가상 피드백");
  await save(b);
  await w.getByLabel("합친 글").fill("먼저 분이 쓴 가상 피드백 · 나중 분이 쓴 가상 피드백");
  await w.getByRole("button", { name: "합쳐서 저장" }).click();
  await saved(b);
  expect(await stored()).toBe("먼저 분이 쓴 가상 피드백 · 나중 분이 쓴 가상 피드백");
  await expect(fb(b)).toHaveValue("먼저 분이 쓴 가상 피드백 · 나중 분이 쓴 가상 피드백");
  await b.context().close();
  await a.reload();
  await expect(fb(a)).toHaveValue("먼저 분이 쓴 가상 피드백 · 나중 분이 쓴 가상 피드백");
});

test("묻는 사이 또 저장되면 다시 물음 · 글과 피드백이 함께 겹쳐도 피드백은 말없이 덮이지 않음", async ({ page: p, request }) => {
  await openAs(p, ONE, url(), 60_000);
  await expect(fb(p)).not.toHaveValue("");
  await fb(p).fill("내 피드백"); await other(request, "남의 피드백 1");
  await save(p);
  await expect(clash(p).getByLabel("먼저 저장된 글")).toHaveText("남의 피드백 1");
  await other(request, "남의 피드백 2");
  await clash(p).getByRole("button", { name: "합쳐서 저장" }).click();
  await expect(clash(p).getByLabel("먼저 저장된 글"), "묻는 사이 바뀐 글로 다시").toHaveText("남의 피드백 2");
  expect(await stored()).toBe("남의 피드백 2");
  await clash(p).getByLabel("합친 글").fill("합친 피드백");
  await clash(p).getByRole("button", { name: "합쳐서 저장" }).click();
  await saved(p);
  expect(await stored()).toBe("합친 피드백");
  // 글이 겹쳐 [그래도 저장]을 묻는 사이 피드백도 저장됨
  await ta(p).fill("내 가상 글"); await fb(p).fill("내 피드백 다시");
  await db`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${S.tid}, ${SCH}, ${Q1}, '학생이 그사이 쓴 가상 글', '학생')`;
  await save(p);
  await expect(clash(p)).toContainText("자소서를 먼저 저장했습니다");
  await other(request, "남의 피드백 3");
  await clash(p).getByRole("button", { name: "그래도 저장" }).click();
  await expect(clash(p).getByLabel("먼저 저장된 글")).toHaveText("남의 피드백 3");
  await clash(p).getByRole("button", { name: "합쳐서 저장" }).click();
  await saved(p);
  expect([await essay(), await stored()]).toEqual(["내 가상 글", "남의 피드백 3\n\n내 피드백 다시"]);
  await expect(p.getByLabel("이전 버전").locator("option", { hasText: "학생 저장" }), "먼저 저장된 자소서 글은 이전 버전에").toHaveCount(1);
});

test("저장하는 동안 더 쓴 피드백: 그사이 다른 분이 또 저장했으면 다음 저장 때 물음 · 아니면 묻지 않음", async ({ page: p, request }) => {
  await openAs(p, ONE, url(), 60_000);
  await expect(fb(p)).not.toHaveValue("");
  // 둘째 바퀴의 "내 가상 글 1"은 화면이 마지막으로 받은 글과 같다 — 저장하는 동안 그 글로 되돌려 써도 버려지지 않아야 한다
  for (const both of [false, true]) {
    await fb(p).fill("내 가상 글 1");
    let once = true; // { times: 1 } 은 화면이 스스로 보내는 다른 요청(me 등)에도 한 번을 써 버린다 — 저장 요청만 센다
    await p.route(API, async (r) => {
      if (!once || !(r.request().postData() ?? "").includes('"admEssaySave"')) return r.fallback();
      once = false;
      const x = await r.fetch();
      await fb(p).fill("내 가상 글 1 이어 씀");
      if (both) await other(request, "남이 그사이 쓴 가상 글");
      await r.fulfill({ response: x });
    });
    const back = p.waitForResponse((r) => (r.request().postData() ?? "").includes('"admEssayGet"'));
    await save(p); await back;
    await expect(p.locator(".head").getByRole("button", { name: "저장", exact: true })).toBeEnabled();
    await expect(fb(p)).toHaveValue("내 가상 글 1 이어 씀");
    await save(p);
    if (both) {
      await expect(clash(p).getByLabel("먼저 저장된 글")).toHaveText("남이 그사이 쓴 가상 글");
      await clash(p).getByRole("button", { name: "합쳐서 저장" }).click();
    }
    await expect.poll(() => stored()).toBe(both ? "남이 그사이 쓴 가상 글\n\n내 가상 글 1 이어 씀" : "내 가상 글 1 이어 씀");
    await expect(clash(p)).toHaveCount(0);
  }
});
