// 입시 AI 단추 잠금(공용 ailock.ts): 앞 단계가 비어 있으면(AI 키 없음 · 지시문 없음) 누르면 늘 실패하는 단추를 잠그고 옆에 까닭 한 줄.
//   판정은 서버가 응답 ready 칸에 싣는다(작업을 시작할 때 멈추는 판정과 같음 — lib/admission_ai.ts aiBlock). 다섯 화면 × 세 경우:
//   ① AI 키 없음 → 잠김 + 화면이 쓰던 글 · ② 키만 있고 지시문 없음 → 잠김 + 서버 글 + 그 설정의 'AI 지시문' 링크 · ③ 둘 다 있음 → 풀림, 까닭 줄 없음.
//   화면: 생기부 한 명(작업공간 A) · 생기부 한 명(작업공간 B) · 자소서 편집창 · 생기부 일괄 진단 · 합격 사례.
// 자료는 모두 지어낸 가상 자료. 단추는 누르지 않는다(잠김·풀림만 봄) — 실제 AI·저장소에는 아무것도 보내지 않는다. 입시 영역은 이 시험 DB 에서만 켠다.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { REC_ACT } from "../../web/src/shared/core/rec_words";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_ailock`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const SCH = "가상과학고", Q1 = "가상 지원 동기";
const TEXT = "가상 생기부 글 ".repeat(40);

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, ws = "weiz"): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}

// 세 경우: 시험 DB 의 설정·지시문만 바꾼다(가짜 키 — 실제 AI 는 부르지 않음)
const PROMPTS_A = ["pdf", "common", "area1", "area2", "area3", "gate", "essay_help", "essay_check"], PROMPTS_B = ["pdf", "common", "area1"];
function setState(k: "none" | "key" | "both") {
  sql(`delete from core.settings where key in ('gemini_key', 'gemini_model'); delete from ai.prompts where area = 'admission'`);
  if (k === "none") return;
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`);
  if (k === "key") return;
  const v = [...PROMPTS_A.map((p) => `('weiz', 'admission', '${p}', 1, '가상 지시문 ${p}')`), ...PROMPTS_B.map((p) => `('yonsei', 'admission', '${p}', 1, '가상 지시문 ${p}')`)];
  sql(`insert into ai.prompts (workspace_id, area, key, version, content) values ${v.join(", ")}`);
}

test("준비: 입시 영역 켜기(시험 DB 만) · 가상 학생(작업공간 A·B) · 글자로 바꾼 생기부 · 자소서 학교·지원학교 · 합격 사례 파일", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await call(request, "me")).centers as J[];
  const cid = (ws: string) => centers.find((c) => c.workspace_id === ws).id;
  S.A = (await call(request, "studentSave", { name: "가상잠금갑", center_id: cid("weiz"), school_name: "가상중학교" })).id;
  await call(request, "studentTrackSave", { student_id: S.A, school_year: 2028 });
  S.F = (await call(request, "studentSave", { name: "가상잠금을", center_id: cid("yonsei"), school_name: "가상중학교" }, "yonsei")).id;
  await call(request, "studentTrackSave", { student_id: S.F, school_year: 2028 }, "yonsei");
  // 글자로 바꾼(진단 전) 생기부 하나씩 — A 는 일괄 진단 목록에도 뜸
  sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by)
       values ('${S.A}', 'B', '${S.A}/1_B_lock.pdf', '[생기부] 가상잠금갑.pdf', 512345, '${TEXT}', now(), 'owner@test.kr'),
              ('${S.F}', 'ALL', '${S.F}/1_ALL_lock.pdf', '[생기부] 가상잠금을.pdf', 512345, '${TEXT}', now(), 'owner@test.kr')`);
  await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [{ label: Q1, content: "가상 문항", limit_chars: 100, details: [] }] });
  S.tA = ((await call(request, "admList")).rows as J[]).find((r) => r.student_id === S.A).track_id;
  await call(request, "admProfileSave", { track_id: S.tA, ver: 0, target_school: SCH });
  // 합격 사례: 글자로 바꾼 파일 하나(추출 대상) · 글자로 바꾸기에 실패한 파일 하나
  sql(`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_bucket, storage_path, file_size, parse_status, parsed_text, created_by)
       values ('weiz', 'sci_final', '가상합격갑', '가상중', 'exemplars', '1700000000000_lockaaaaaaaa.pdf', 523456, 'done', '${TEXT}', 'owner@test.kr'),
              ('weiz', 'sci_final', '가상합격을', '가상중', 'exemplars', '1700000000001_lockbbbbbbbb.pdf', 523456, 'failed', null, 'owner@test.kr')`);
});

const CASES = [
  { k: "none" as const, name: "AI 키 없음", off: true, why: "ai_off" },
  { k: "key" as const, name: "키만 있고 지시문 없음", off: true, why: "prompt_missing" },
  { k: "both" as const, name: "키·지시문 모두 있음", off: false, why: "" },
];
/** 단추의 잠김 · 까닭 줄(data-ai-block) · 지시문 없음이면 그 설정의 AI 지시문 링크 */
async function look(page: Page, btn: ReturnType<Page["getByRole"]>, c: typeof CASES[number], where: ReturnType<Page["locator"]>, setting: string) {
  await expect(btn).toBeVisible();
  if (c.off) await expect(btn).toBeDisabled(); else await expect(btn).toBeEnabled();
  const why = where.locator("[data-ai-block]");
  if (!c.why) { await expect(why).toHaveCount(0); return; }
  await expect(why.first()).toHaveAttribute("data-ai-block", c.why);
  if (c.why === "ai_off") await expect(why.first()).toContainText("AI 키가 아직 없어");
  else {
    await expect(why.first()).toContainText("AI 지시문이 아직 없습니다");
    await expect(why.first().getByRole("link", { name: `${setting} › AI 지시문` })).toBeVisible();
  }
}

for (const c of CASES) {
  test(`${c.name}: 다섯 화면의 AI 단추가 ${c.off ? "잠기고 까닭 한 줄" : "풀리고 까닭 줄 없음"}`, async ({ page }) => {
    setState(c.k);
    // 생기부 한 명(작업공간 A): 머리 카드 주 단추 [진단하기] · 올린 생기부 파일 줄 [진단하기](같은 이름 — rec_words.ts)
    await open(page, `/#/weiz/record/${S.A}`);
    await look(page, page.locator(".content .card", { hasText: "올린 생기부가 있습니다" }).getByRole("button", { name: REC_ACT.diag }), c, page.locator("main"), "생기부 설정");
    await look(page, page.getByLabel("올린 생기부", { exact: true }).getByRole("button", { name: REC_ACT.diag, exact: true }), c, page.locator("main"), "생기부 설정");
    await shot(page, `${c.k}_1_생기부A`);
    if (c.why === "prompt_missing") { // 링크는 그 지시문이 사는 설정으로
      await page.locator("main [data-ai-block]").first().getByRole("link", { name: "생기부 설정 › AI 지시문" }).click();
      await expect(page).toHaveURL(/#\/weiz\/record\/settings/);
    }
    // 학생 화면 [다시 올리기] 창(키가 있을 때만 열림 — 진단 전 줄의 목록 [할 일]은 [진단하기] 하나라 다시 올리기는 학생 화면에서, 총괄 msg_5dd1c7a93bf0 2): 학생 자료(잠금 판정)가 창을 연 뒤에 와도 창의 [올리고 진단하기]에 잠김이 보임
    //   (앞에는 창을 다시 그리지 않아 지시문이 없어도 눌렸다 — 통합 가지 검사에서 느린 회차에만 잠겨 흐름 시험이 운에 따라 실패하던 까닭)
    if (c.k !== "none") {
      await page.goto(`/#/weiz/record/${S.A}`);
      await page.reload(); // 앞에서 연 학생 자료를 지워 창이 자료를 새로 받게
      await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
      await page.locator(".content table.t tbody tr").filter({ hasText: "가상잠금갑" }).locator("td").first().click(); // 목록 → 학생 화면
      await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
      const reup = page.locator(".content .card", { hasText: "올린 생기부가 있습니다" }).getByRole("button", { name: REC_ACT.reup });
      // 잠기면 학생 화면 [생기부 다시 올리기]부터 막힘(창을 열기 전에 까닭이 카드에 보임) — 앞에는 목록 줄 단추로 창을 열어 창 안 잠김을 봤다
      if (c.off) { await expect(reup).toBeDisabled(); await shot(page, `${c.k}_2_올리기창`); }
      else {
      await reup.click();
      const up = page.getByRole("dialog", { name: `가상잠금갑 ${REC_ACT.reup}` }) // 다시 올리기로 연 창은 제목도 다시 올리기(rec_words.ts);
      const go = up.getByRole("button", { name: "올리고 진단하기" });
      if (c.off) await expect(go).toBeDisabled(); else await expect(go).toBeEnabled();
      // 창 맨 위 잠김 까닭 한 줄(학생 화면 카드와 같은 판정 — 입시 둘러보기 117): 잠기면 있고, 풀리면 없음
      await expect(up.locator("[data-ai-block]")).toHaveCount(c.off ? 1 : 0);
      await shot(page, `${c.k}_2_올리기창`);
      await up.getByRole("button", { name: "올리기 닫기" }).click();
      await expect(up).toHaveCount(0);
      }
    }
    // 생기부 한 명(작업공간 B): 파일 줄 [진단하기](자동 채점)
    await page.goto(`/#/yonsei/record/${S.F}`);
    await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
    await look(page, page.getByLabel("생기부 PDF").getByRole("button", { name: REC_ACT.diag, exact: true }), c, page.getByLabel("생기부 PDF"), "생기부 설정");
    // 자소서 편집창: [AI 도움받기]
    await page.goto(`/#/weiz/essay/${S.A}/${S.tA}`);
    await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
    await page.getByRole("tab", { name: "AI 도움받기" }).click();
    await look(page, page.locator(".ps-side").getByRole("button", { name: "AI 도움받기" }), c, page.locator(".ps-side"), "자소서 설정");
    await shot(page, `${c.k}_2_자소서`);
    // 생기부 일괄 진단: 줄을 고른 뒤 [선택한 1명 진단]
    await page.goto("/#/weiz/record/bulk");
    await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
    const dg = page.getByLabel("올린 생기부 진단");
    await dg.getByRole("checkbox", { name: /가상잠금갑.* 고르기/ }).check();
    await look(page, dg.getByRole("button", { name: "선택한 1명 진단" }), c, dg, "생기부 설정");
    // 합격 사례: ② [고른 1건 추출] · ④ [글자로 다시 바꾸기]
    await page.goto("/#/weiz/record/exemplars");
    await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
    const ex = page.getByLabel("추출할 파일 고르기");
    await ex.getByRole("checkbox", { name: /가상합격갑.* 고르기/ }).check();
    await look(page, ex.getByRole("button", { name: "고른 1건 추출" }), c, ex, "생기부 설정");
    await look(page, page.getByLabel("보관된 원본 PDF").getByRole("button", { name: "글자로 다시 바꾸기" }), c, page.getByLabel("합격자 생기부 올리기"), "생기부 설정");
    await shot(page, `${c.k}_3_합격사례`);
  });
}

test("끝: 시험 DB 영역 다시 끄기 · 가짜 키·지시문 지우기", () => {
  setState("none");
  sql(`update core.workspace_areas set ready = false where area = 'admission' and workspace_id in ('weiz', 'yonsei')`);
});
