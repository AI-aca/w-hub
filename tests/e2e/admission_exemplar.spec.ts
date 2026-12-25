// 6-6 화면 시험: 입시 › 생기부 진단 › [합격 사례] 탭(관리만) — ① 올리기(파일명에서 합격자 이름, 두 개씩, 학교를 못 찾으면 ④에서 넣으라는 안내),
// ② 추출(고르기 → 확인 → 바로 저장, 안내 문구는 '저장된 뒤 ③에서 확인'), ③ 저장된 사례(분류·검색·고치기·삭제), ④ 원본(이름·학교 고치기·숨기기·숨긴 파일 보기), 좁은 화면.
// 자료는 모두 지어낸 가상 자료(가상 합격자·가상 문장). 실제 AI·저장소는 부르지 않는다:
//   올리기 주소·저장소 PUT·등록·작업 진행·추출 시작은 page.route 로 가짜 응답(서버 쪽 흐름은 tests/server/admission_exemplar_test.ts).
//   파일 목록(admExFiles)·저장된 사례(admExList)·고치기·삭제·숨기기는 시험 서버가 그대로 답한다(가짜 응답이 만든 줄은 이 시험이 시험 DB 에 직접 넣는다).
// 입시 영역은 운영에서 꺼져 있고(ready=false) 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 admission_exemplar/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { testDb } from "./test_db";
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";
import { addPromptsSql } from "./ai_prompts";
import { closeChecks, type DlgCase, saveChecks } from "./dlg_checks";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_exemplar`;
const shot = async (page: Page, name: string, full = true) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// 값을 돌려받는 물음(sql.mjs 와 같은 접속 값 — test_db.ts, 시험 DB 만)
const db = testDb();
test.afterAll(() => db.end());
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
// 흔들림 기록(항목 169, ③ 이 한 번 실패했는데 까닭을 못 찾음): 시험마다 서버 요청·응답을 시각과 함께 적어 두고,
// 실패하면 그 기록과 그 순간 화면 글자를 시험 결과에 붙이고 출력에도 그대로 낸다(토큰은 적지 않음, 자료는 모두 가상).
const trail: string[] = [];
test.beforeEach(({ page }) => {
  trail.length = 0;
  const t0 = Date.now(), at = () => `${String(Date.now() - t0).padStart(6)}ms`;
  page.on("request", (r) => {
    if (r.url() !== API) return;
    let b: J = {};
    try { b = r.postDataJSON() ?? {}; } catch { /* JSON 아님 */ }
    const { token: _t, credential: _c, ...rest } = b;
    trail.push(`${at()} → ${JSON.stringify(rest).slice(0, 300)}`);
  });
  page.on("response", async (r) => {
    if (r.url() !== API) return;
    let act = "?";
    try { act = r.request().postDataJSON()?.action ?? "?"; } catch { /* JSON 아님 */ }
    const j: J = await r.json().catch(() => ({}));
    const rows = Array.isArray(j.rows) ? ` rows=${j.rows.length}` : "";
    trail.push(`${at()} ← ${act} ${r.status()}${rows}${j.total !== undefined ? ` total=${j.total}` : ""}${j.error ? ` error=${j.error}` : ""}`);
  });
});
test.afterEach(async ({ page }, ti) => {
  if (ti.status === ti.expectedStatus) return;
  const screen = await page.locator("main").innerText({ timeout: 2_000 }).catch((e) => `(화면 글자 못 읽음: ${e})`);
  await ti.attach("서버 요청 기록", { body: trail.join("\n"), contentType: "text/plain" });
  await ti.attach("실패 순간 화면 글자", { body: screen, contentType: "text/plain" });
  console.log(`[흔들림 기록] ${ti.title}\n── 서버 요청 기록 ──\n${trail.join("\n")}\n── 실패 순간 화면 글자 ──\n${screen}`);
});
const LONG ="가상 합격자 생기부 글 ".repeat(30);

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function clean(page: Page, where: string) {
  const f = (await audit(page)).findings;
  expect(f.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 화면 기준 위반`).toEqual([]);
}
async function open(page: Page, email: string, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
// 입시 화면 목록 = 왼쪽(화면 다시 만들기 1): 예전 머리 탭 자리
const tabs = (page: Page) => page.locator("nav[aria-label='입시 화면'] a");
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const job = (id: string, status: string, o: J = {}) => {
  const now = new Date().toISOString(), st = new Date(Date.now() - 65_000).toISOString();
  return { id, kind: o.kind ?? "ex_parse", status, step: o.step ?? 0, steps: o.steps ?? 1, message: o.message ?? "", error: o.error ?? null, result: o.result ?? null,
    created_at: st, started_at: st, finished_at: status === "done" || status === "failed" ? now : null, now };
};
/** 시험 DB 에 합격 사례 파일 한 줄(가짜 등록이 만든 것처럼) → 번호 */
async function addFile(person: string, outcome: string, school: string, path: string): Promise<number> {
  const [r] = await db`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_bucket, storage_path, file_size, parse_status, parsed_text, created_by)
    values ('weiz', ${outcome}, ${person}, ${school}, 'exemplars', ${path}, 523456, 'done', ${LONG}, 'ex-ad@test.kr') returning id::int as id`;
  return r.id;
}

test("준비: 입시 영역 켜기(시험 DB 만)·가짜 AI 설정·계정(입력·관리)·지어낸 지시문·저장된 가상 사례", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`);
  sql(addPromptsSql("weiz", ["pdf", "common", "area1", "area2", "area3"])); // 사례 올리기(pdf)·뽑기(공통·영역) 잠금을 푸는 지어낸 지시문
  S.owner = await token(request, "owner@test.kr", "원장");
  const m = (role: string) => ({ workspace_id: "weiz", area: "admission", role, center_ids: null });
  for (const [e, r, n] of [["ex-ed@test.kr", "editor", "사례입력"], ["ex-ad@test.kr", "admin", "사례관리"]]) {
    await token(request, e, n);
    await call(request, "userSave", { email: e, status: "approved", memberships: [m(r)] });
    await token(request, e, n);
  }
  // 이미 사례를 뽑아 둔 파일 하나(② 기본 목록에는 안 보이고 '이미 사례가 저장된 파일도 보기'에서 보임)
  S.old = await addFile("가상먼저", "sci_final", "가상중", "1700000000000_aaaaaaaaaaaa.pdf");
  sql(`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content, created_by) values
       ('weiz', ${S.old}, 'sci_research', 'text', 'sci_final', '가상 탐구 문장으로 빛의 굴절을 실험함', 'ex-ad@test.kr'),
       ('weiz', ${S.old}, 'clubs', 'name', 'sci_final', '가상 천문 동아리', 'ex-ad@test.kr'),
       ('weiz', null, 'sci_research', 'text', '', '가상 기존 요약 문장으로 자석을 탐구함', 'ex-ad@test.kr')`);
});

test("권한: 입력은 합격 사례 탭이 없고 주소로 와도 막힘", async ({ page }) => {
  await open(page, "ex-ed@test.kr", "/#/weiz/record/exemplars");
  await expect(tabs(page)).toHaveText(["생기부 진단", "생기부 일괄 올리기·진단", "올리기·진단 기록"]);
  await expect(page.getByTestId("denied")).toContainText("‘합격 사례’ 화면은 입시 관리 권한이 있는 분만 볼 수 있습니다."); // 공용 권한 안내(6-C)
});

test("① 업로드(관리): 파일명에서 합격자 이름 → 고치기 → 두 개씩 업로드 → 학교를 못 찾은 파일은 ④에서 넣으라는 안내 (저장소·작업은 가짜 응답)", async ({ page }) => {
  const seen: string[] = [];
  await open(page, "ex-ad@test.kr", "/#/weiz/record/exemplars");
  // 항목 169: 손으로 올리는 화면은 왼쪽 목록에서 뺐다(주소로만 열림 — 초기 사례 고치기가 필요할 때를 위해 남김). 왼쪽 목록은 '합격 사례'(보기 전용)
  await expect(tabs(page)).toHaveText(["생기부 진단", "생기부 일괄 올리기·진단", "합격 사례", "올리기·진단 기록", "생기부 설정"]);
  await page.route(`${WEB}/__fake_store/**`, (r: Route) => { seen.push("PUT"); return r.fulfill({ status: 200, body: "{}" }); });
  let n = 0;
  await page.route(API, async (r: Route) => {
    const b = r.request().postDataJSON() as J;
    if (b.action === "admExUploadUrl") { n++; return r.fulfill({ json: { ok: true, path: `170000000000${n}_bbbbbbbbbbb${n}.pdf`, url: `${WEB}/__fake_store/${n}` } }); }
    if (b.action === "admExAdd") {
      seen.push(`add ${b.person} ${b.outcome}`);
      const school = b.person === "가상갑" ? "가상중" : ""; // 둘째 파일은 학교를 못 찾은 경우
      const id = await addFile(b.person, b.outcome, school, b.path);
      return r.fulfill({ json: { ok: true, file_id: id, job_id: `00000000-0000-4000-8000-${String(id).padStart(12, "0")}` } });
    }
    if (b.action === "admExJobGet") return r.fulfill({ json: { ok: true, job: job(b.job_id, "done", { message: "글자로 바꾸기를 마쳤습니다." }) } });
    return r.continue();
  });
  const card = page.getByLabel("합격자 생기부 올리기");
  await expect(card).toContainText("합격 구분이 같은 파일끼리만 한 번에 올려 주세요.");
  await expect(card).toContainText("저장소에는 번호로만 저장되고, 합격자 이름은 이 화면의 목록에만 보입니다.");
  const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상 " + name) });
  await card.getByLabel("합격자 생기부 PDF 여러 개").setInputFiles([pdf("[생기부] 가상갑 (가상중).pdf"), pdf("가상을_사본.pdf")]);
  await expect(card.getByLabel("1번째 파일의 합격자 이름")).toHaveValue("가상갑");
  await expect(card.getByLabel("2번째 파일의 합격자 이름")).toHaveValue("가상을_사본");
  await card.getByLabel("2번째 파일의 합격자 이름").fill("가상을");
  await card.getByRole("button", { name: "올리기" }).click();
  await expect(card.getByRole("alert")).toHaveText("합격 구분을 먼저 고르세요.");
  await card.getByLabel("합격 구분").selectOption("gifted_doc");
  await clean(page, "업로드 준비");
  await shot(page, "01_업로드_준비");
  await card.getByRole("button", { name: "올리기" }).click();
  await expect(dlg(page, "합격 사례 올리기")).toContainText(`고른 2개 파일을 "영재학교 서류 합격"(으)로 올립니다. 시작할까요?`);
  await dlg(page, "합격 사례 올리기").getByRole("button", { name: "확인" }).click();
  const end = dlg(page, "올리기 끝");
  await expect(end).toContainText("올리기가 모두 끝났습니다. (2건 완료)", { timeout: 15_000 });
  expect(seen.filter((x) => x === "PUT").length).toBe(2);
  expect(seen.filter((x) => x.startsWith("add")).sort()).toEqual(["add 가상갑 gifted_doc", "add 가상을 gifted_doc"]);
  await expect(page.getByLabel("올리기 로그")).toContainText("학교명을 찾지 못했습니다(④에서 넣기)");
  await expect(page.getByLabel("올리기 로그")).toContainText("올리기·글자로 바꾸기 완료: 가상갑 가상중 영재학교 서류 합격");
  await shot(page, "02_업로드_끝");
  await end.getByRole("button", { name: "확인" }).click();
  await expect(card.locator("tbody tr")).toHaveCount(0);
});

test("② 추출(관리): 고르기 → 확인 → 바로 저장 → ③에 신규 표시 · 안내는 '저장된 뒤 ③에서 확인' (작업은 가짜 응답)", async ({ page }) => {
  const started: number[] = [];
  await open(page, "ex-ad@test.kr", "/#/weiz/record/exemplars");
  const card = page.getByLabel("뽑을 파일 고르기");
  await expect(card.getByRole("note")).toContainText("뽑은 문장은 사람이 고르지 않고 바로 저장됩니다.");
  await expect(card.getByRole("note")).toContainText("저장된 뒤 ③에서 꼭 확인");
  await expect(card).not.toContainText("저장 전에");
  await expect(card.locator("tbody tr"), "이미 사례가 있는 파일은 기본 목록에서 뺌").toHaveCount(2);
  await card.getByText("이미 사례가 저장된 파일도 보기(다시 뽑기)").click();
  await expect(card.locator("tbody tr")).toHaveCount(3);
  await expect(card.locator("tbody tr").filter({ hasText: "가상먼저" })).toContainText("사례 2건");
  await card.getByText("이미 사례가 저장된 파일도 보기(다시 뽑기)").click();
  let polls = 0;
  await page.route(API, async (r: Route) => {
    const b = r.request().postDataJSON() as J;
    if (b.action === "admExExtractStart") { started.push(b.file_id); return r.fulfill({ json: { ok: true, job_id: `00000000-0000-4000-8000-${String(b.file_id).padStart(12, "0")}` } }); }
    if (b.action === "admExJobGet") {
      const id = Number(b.job_id.slice(-12));
      if (++polls <= 2) return r.fulfill({ json: { ok: true, job: job(b.job_id, "running", { kind: "ex_extract", steps: 2, message: "① 예시 문장·이름을 뽑는 중" }) } });
      const [{ has }] = await db`select count(*)::int as has from admission.exemplars where file_id = ${id}`;
      if (!has) {
        sql(`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content, created_by) values
          ('weiz', ${id}, 'sci_research', 'text', 'gifted_doc', '가상 탐구 문장 ${id}번 파일에서 용액의 농도를 비교함', 'ex-ad@test.kr')`);
      }
      return r.fulfill({ json: { ok: true, job: job(b.job_id, "done", { kind: "ex_extract", step: 2, steps: 2, message: "사례 뽑기를 마쳤습니다: 1건 저장 · 1건은 이미 있는 사례와 겹쳐 건너뜀", result: { added: 1, skipped: 1 } }) } });
    }
    return r.continue();
  });
  await expect(card.getByRole("button", { name: "고른 0건 뽑기" })).toBeDisabled();
  await card.getByRole("button", { name: "전체 고르기" }).click();
  await clean(page, "추출 준비");
  await shot(page, "03_추출_준비");
  await card.getByRole("button", { name: "고른 2건 뽑기" }).click();
  await expect(dlg(page, "합격 사례 뽑기")).toContainText("고른 2건을 뽑습니다. 시작할까요?");
  await dlg(page, "합격 사례 뽑기").getByRole("button", { name: "확인" }).click();
  await expect(card.locator("tbody tr").nth(0)).toContainText("진행 중");
  const end = dlg(page, "뽑기 끝");
  await expect(end).toContainText("뽑기가 모두 끝났습니다. (2건 완료)", { timeout: 20_000 });
  expect(started.length).toBe(2);
  await expect(page.getByLabel("뽑기 로그")).toContainText("완료: 1건 저장 · 1건은 중복 등으로 건너뜀 (③ 저장된 합격 사례에서 확인)");
  await shot(page, "04_추출_끝");
  await end.getByRole("button", { name: "확인" }).click();
  const saved = page.getByLabel("저장된 합격 사례");
  await expect(saved.locator("tbody tr").filter({ hasText: "신규" })).toHaveCount(2);
  await expect(card.locator("tbody tr"), "다 뽑은 파일은 기본 목록에서 빠짐").toHaveCount(1);
  await expect(card).toContainText("뽑기 대기 중인 파일이 없습니다.");
});

test("저장된 사례 목록: 앞서 보낸 '거르기 풀기' 응답이 뒤에 보낸 검색 응답보다 늦게 와도 검색 결과를 덮지 않음(흔들림 원인, PR #80 고침 확인 검수 5절)", async ({ page }) => {
  await open(page, "ex-ad@test.kr", "/#/weiz/record/exemplars");
  const saved = page.getByLabel("저장된 합격 사례");
  await expect(saved.getByRole("status")).toContainText("조건에 맞는 4건");
  await saved.getByLabel("합격 구분 거르기").selectOption("none");
  await expect(saved.locator("tbody tr")).toHaveCount(1);
  // 거르기를 풀고(검색어 없음) 바로 검색: 앞 요청의 응답만 1.5초 늦춘다
  await page.route((u) => u.href === API, async (route: Route) => {
    const b = route.request().postDataJSON() as Record<string, unknown> | null;
    if (b?.action === "admExList" && !b.q) await new Promise((ok) => setTimeout(ok, 1500));
    await route.fallback();
  });
  await saved.getByLabel("합격 구분 거르기").selectOption("");
  await saved.getByLabel("내용 검색").fill("빛의 굴절");
  await saved.getByLabel("내용 검색").press("Enter");
  await expect(saved.locator("tbody tr")).toHaveCount(1);
  await expect(saved.locator("tbody tr")).toContainText("빛의 굴절");
  await page.waitForTimeout(2000); // 늦은 응답이 도착한 뒤에도
  await expect(saved.locator("tbody tr")).toHaveCount(1);
  await expect(saved.locator("tbody tr")).toContainText("빛의 굴절");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("③ 저장된 사례(관리): 분류·구분·검색 → 고치기(겹침 막음) → 삭제 · ④ 이름·학교 고치기 → 숨기기 → 숨긴 파일 보기 → 다시 보이기", async ({ page }) => {
  await open(page, "ex-ad@test.kr", "/#/weiz/record/exemplars");
  const saved = page.getByLabel("저장된 합격 사례");
  await expect(saved.getByRole("status")).toContainText("저장된 사례 5건 (문장 4 · 명칭 1) · 조건에 맞는 4건");
  await saved.getByLabel("합격 구분 거르기").selectOption("none");
  await expect(saved.locator("tbody tr")).toHaveCount(1);
  await expect(saved.locator("tbody tr")).toContainText("기존 요약");
  await saved.getByLabel("합격 구분 거르기").selectOption("");
  await expect(saved.locator("tbody tr")).toHaveCount(4); // 거르기를 푼 목록을 받은 뒤 검색(기다리지 않으면 앞 상태 1줄을 보고 지나가 '수정'이 4개 잡히던 흔들림)
  await saved.getByLabel("내용 검색").fill("빛의 굴절");
  await saved.getByLabel("내용 검색").press("Enter");
  await expect(saved.locator("tbody tr")).toHaveCount(1);
  await expect(saved.locator("tbody tr")).toContainText("빛의 굴절");
  // [수정] → 사례 고치기 창(뼈대 9절). 저장은 그 줄의 사례 번호로만 간다
  const [{ id: lightId }] = await db`select id::int as id from admission.exemplars where workspace_id = 'weiz' and content like ${"%빛의 굴절%"}`;
  const fixBtn = () => saved.locator("tbody tr").getByRole("button", { name: "고치기" });
  const ed = dlg(page, "사례 고치기");
  const exCase: DlgCase = { name: "사례 고치기", open: () => fixBtn().click(), opener: fixBtn, edit: () => ed.getByLabel("고칠 내용").fill("가상 버릴 글"),
    save: () => ed.getByRole("button", { name: "저장" }), action: "admExUpdate" };
  await closeChecks(page, exCase); // Esc·바깥 누름·고친 뒤 물음(끝나면 고친 채 열려 있음)
  await ed.getByLabel("고칠 내용").fill("가상 기존 요약 문장으로 자석을 탐구함");
  await ed.getByRole("button", { name: "저장" }).click();
  await expect(ed.getByRole("alert").filter({ hasText: "같은 내용이 이미 있습니다." }).first()).toBeVisible();
  await ed.getByLabel("고칠 내용").fill("가상 탐구 문장으로 빛의 굴절을 다시 실험함");
  await clean(page, "사례 고치기");
  await shot(page, "05_사례_고치기");
  { const vp = page.viewportSize()!; for (const w of [1440, 390]) { await page.setViewportSize({ width: w, height: 844 }); await page.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.timeline instanceof DocumentTimeline && x.effect?.getComputedTiming().iterations !== Infinity).map((x) => x.finished.catch(() => undefined)))); await shot(page, `dlg_exedit_${w}`); } await page.setViewportSize(vp); } // 창 사진 1440·390(열리는 움직임이 끝난 뒤)
  const sentEx = page.waitForRequest((r) => r.url() === API && r.postDataJSON()?.action === "admExUpdate");
  await saveChecks(page, exCase); // 두 번 눌러도 요청 하나 · 저장 중 닫기 물음(닫은 뒤 다시 열어 옛 판으로 저장하는 길도 막힘) · 닫힌 뒤 커서는 [수정]
  expect((await sentEx).postDataJSON(), "창을 연 그 사례로 저장").toMatchObject({ id: lightId, content: "가상 탐구 문장으로 빛의 굴절을 다시 실험함" });
  await expect(ed).toHaveCount(0);
  await expect(saved.locator("tbody tr")).toHaveCount(1);
  await expect(saved.locator("tbody tr")).toContainText("가상 탐구 문장으로 빛의 굴절을 다시 실험함");
  await saved.getByLabel("내용 검색").fill("");
  await saved.getByLabel("내용 검색").press("Enter");
  await expect(saved.locator("tbody tr")).toHaveCount(4);
  await saved.getByLabel("분류").selectOption("clubs");
  await expect(saved.locator("tbody tr")).toHaveText([/가상 천문 동아리/]);
  await saved.locator("tbody tr").getByRole("button", { name: "삭제" }).click();
  await dlg(page, "사례 삭제").getByRole("button", { name: "삭제" }).click();
  await expect(saved.locator("tbody tr")).toHaveText(["없음"]);
  // ④ 이름·학교 고치기 → 학교를 못 찾았던 파일에 학교 넣기
  const files = page.getByLabel("보관된 원본 PDF");
  await expect(files).toContainText("보관 중 3개");
  const row = files.locator("tbody tr").filter({ hasText: "가상을 영재학교 서류 합격" });
  await row.getByRole("button", { name: "이름·학교 고치기" }).click();
  const d = dlg(page, "이름·학교 고치기");
  await d.getByLabel("학교").fill("새가상중학교");
  await d.getByLabel("합격 구분 고치기").selectOption("gifted_final");
  await clean(page, "이름·학교 고치기");
  await shot(page, "06_이름학교_고치기", false);
  await d.getByRole("button", { name: "저장" }).click();
  await expect(files.locator("tbody tr").filter({ hasText: "가상을 새가상중 영재학교 최종 합격" })).toHaveCount(1);
  // 숨기기 → 숨긴 파일 보기 → 다시 보이기 (지우지 않음)
  await files.locator("tbody tr").filter({ hasText: "가상먼저" }).getByRole("button", { name: "숨기기" }).click();
  await expect(dlg(page, "파일 숨기기")).toContainText("원본 PDF와 바꾼 글자는 삭제하지 않으며");
  await dlg(page, "파일 숨기기").getByRole("button", { name: "숨기기" }).click();
  await expect(files).toContainText("보관 중 2개");
  await files.getByText("숨긴 파일 보기").click();
  await expect(files.locator("tbody tr")).toHaveCount(1);
  await expect(files.locator("tbody tr")).toContainText("가상먼저 가상중 과학고 최종 합격");
  await shot(page, "07_숨긴파일");
  await files.locator("tbody tr").getByRole("button", { name: "다시 보이기" }).click();
  await expect(files.locator("tbody tr")).toHaveText(["숨긴 파일이 없습니다."]);
  await files.getByText("숨긴 파일 보기").click();
  await expect(files).toContainText("보관 중 3개");
  const [{ n }] = await db`select count(*)::int as n from admission.exemplar_files where status = 'active'`;
  expect(n).toBe(3);
});

test("③ 고치기 충돌(409, 6-C): 그새 다른 선생님이 고쳤으면 덮어쓰지 않고 최신 글을 다시 불러와 알림 · 거절된 글은 칸에 남지 않음 → 다시 고치면 저장", async ({ page }) => {
  await open(page, "ex-ad@test.kr", "/#/weiz/record/exemplars");
  const saved = page.getByLabel("저장된 합격 사례"), rows = saved.locator("tbody tr");
  await saved.getByLabel("내용 검색").fill("빛의 굴절");
  await saved.getByLabel("내용 검색").press("Enter");
  await expect(rows).toHaveCount(1);
  await rows.getByRole("button", { name: "고치기" }).click();
  const ed = dlg(page, "사례 고치기");
  await ed.getByLabel("고칠 내용").fill("가상 내가 고친 빛의 굴절 글(거절될 글)");
  const OTHER = "가상 다른 선생님이 먼저 고친 빛의 굴절 글";
  await db`update admission.exemplars set content = ${OTHER}, ver = ver + 1 where workspace_id = 'weiz' and content = ${"가상 탐구 문장으로 빛의 굴절을 다시 실험함"}`;
  await ed.getByRole("button", { name: "저장" }).click();
  await expect(saved.getByRole("alert")).toHaveText("다른 분이 이 사례를 먼저 고쳤습니다. 덮어쓰지 않고 최신 내용을 다시 불러왔습니다. 확인한 뒤 다시 고쳐 주세요.");
  await expect(ed, "고치기 창이 닫혀 거절된 글이 남지 않음").toHaveCount(0);
  await expect(rows).toHaveText([new RegExp(OTHER.replace(/[()]/g, "\\$&"))]);
  await expect(page.locator(".head .hsave")).toHaveText("저장 안 됨");
  expect((await db`select count(*)::int as n from admission.exemplars where content like ${"%거절될 글%"}`)[0].n).toBe(0);
  await clean(page, "사례 고치기 충돌");
  await shot(page, "07_사례_고치기_충돌409");
  await rows.getByRole("button", { name: "고치기" }).click();
  await expect(ed.getByLabel("고칠 내용")).toHaveValue(OTHER);
  await ed.getByLabel("고칠 내용").fill("가상 다시 고친 빛의 굴절 글");
  await ed.getByRole("button", { name: "저장" }).click();
  await expect(ed).toHaveCount(0);
  await expect(rows).toHaveText([/가상 다시 고친 빛의 굴절 글/]);
  await expect(page.locator(".head .hsave")).toHaveText("저장됨");
  await expect(saved.getByRole("alert")).toHaveCount(0);
});

test("④ 글자 바꾸기가 중간에 멈춘 파일(작업 없이 '변환 중'): 멈췄다고 알리고 [글자로 다시 바꾸기]를 보여 줌(PR #54 검수)", async ({ page }) => {
  const [r] = await db`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_bucket, storage_path, file_size, parse_status, created_by)
    values ('weiz', 'sci_doc', '가상멈춤', '', 'exemplars', '1700000000009_cccccccccccc.pdf', 1000, 'parsing', 'ex-ad@test.kr') returning id::int as id`;
  try {
    await open(page, "ex-ad@test.kr", "/#/weiz/record/exemplars");
    const row = page.getByLabel("보관된 원본 PDF").locator("tbody tr").filter({ hasText: "가상멈춤" });
    await expect(row).toContainText("글자로 바꾸기가 중간에 멈췄습니다");
    await expect(row).not.toContainText("글자로 바꾸는 중");
    await expect(row.getByRole("button", { name: "글자로 다시 바꾸기" })).toBeEnabled();
  } finally { await db`delete from admission.exemplar_files where id = ${r.id}`; }
});

test("좁은 화면(390px): 합격 사례 탭이 넘치지 않음", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "ex-ad@test.kr", "/#/weiz/record/exemplars");
  await expect(page.getByLabel("저장된 합격 사례")).toBeVisible();
  // 좁은 화면의 본문 폭(공용 옆 칸)은 셸 쪽 일(52번 4-5) — 일괄 화면 시험과 같이 페이지가 가로로 넘치지 않는지만 본다(표는 칸 안에서 가로 스크롤)
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, "좁은 화면에서 가로로 넘치지 않음").toBeLessThanOrEqual(0);
  // 화면이 다 받은 뒤에 목록을 편다(받는 중에 주소를 고쳐 쓰면 펼친 목록이 닫혀, 이 PR 전에도 로컬에서 4번 중 2번 걸리던 흔들림)
  await expect(page.getByLabel("저장된 합격 사례").getByRole("status")).toContainText("저장된 사례");
  await expect(page.locator("main.main[aria-busy=true]")).toHaveCount(0);
  await page.getByRole("button", { name: "화면 목록" }).click();
  // 펼친 목록이 그려진 뒤에 잰다(누르자마자 all() 이 접힌 목록의 숨은 줄을 잡으면 크기가 없음)
  await expect(page.locator("aside.side.over nav[aria-label='입시 화면']")).toBeVisible();
  await expect(tabs(page).first()).toBeVisible();
  for (const t of await tabs(page).all()) expect((await t.boundingBox())!.x + (await t.boundingBox())!.width, `${await t.textContent()} 탭이 화면 안에 다 보임`).toBeLessThanOrEqual(390);
  await shot(page, "08_좁은화면");
});

test("좁은 화면(390px): 맨 위 '저장된 합격 사례 n건' 링크를 누르면 ③ 카드로 감(①·② 를 지나 밀지 않아도 됨)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "ex-ad@test.kr", "/#/weiz/record/exemplars");
  const card = page.getByLabel("저장된 합격 사례");
  await expect(card.getByRole("status")).toContainText("저장된 사례");
  // n = ③ 카드 알림 줄의 '저장된 사례 n건'(같은 counts 를 씀)
  const n = Number((await card.getByRole("status").textContent())?.match(/저장된 사례 (\d+)건/)?.[1] ?? 0);
  expect(n, "앞 시험이 남긴 사례가 있음").toBeGreaterThan(0);
  const link = page.locator("main .ex-jump a");
  await expect(link).toHaveText(`저장된 합격 사례 ${n}건`);
  await expect(link).toBeInViewport();
  await expect(card, "누르기 전에는 ③ 카드 머리가 첫 화면 밖").not.toBeInViewport();
  const before = page.url();
  await link.click();
  await expect(card.getByRole("heading", { name: "③ 저장된 합격 사례" })).toBeInViewport();
  expect(page.url(), "주소는 그대로(화면을 다시 그리지 않음)").toBe(before);
  await shot(page, "09_좁은화면_저장사례로");
});

test("끝: 시험 DB 영역 다시 끄기", async () => {
  sql(`update core.workspace_areas set ready = false where area = 'admission'`);
});
