// 항목 116 끝까지 해 보는 시험 묶음 5 — 생기부 일괄 업로드·일괄 진단(옛 일 28·62·64~66·74·75·78·84·96).
//   화면에서 PDF 둘을 골라 올림 → 진짜 서버(가짜 저장소에 올리기 · 가짜 AI 로 글자 바꾸기 · 이름 확인) → 한 명은 이름이 맞아 완료, 한 명은 PDF 에 이름이 없어 '확인 필요'
//   → [맞음, 그대로 사용] → ② 두 명 진단 → 진짜 서버 작업(가짜 AI) → 진단 끝 → 생기부 목록 점수 = 6-2 계산.
//   가짜 AI(tests/local/fake_ai.ts)는 PDF 글자를 올린 파일 글자 그대로 돌려준다 — 이름 확인은 서버가 진짜로 한다.
// 자료는 모두 가상. 입시 영역·AI 키 자리·지시문은 이 시험 DB 에만 넣는다. 사진은 SHOTS_DIR 아래 adm_chain3/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { DEFAULT_SCORING, scoreByStage } from "../../supabase/functions/api/lib/admission_score";
import { makeExtract, rng } from "../server/wadmission/gen";

test.describe.configure({ mode: "serial" });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/adm_chain3`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, unknown>;
const S: Record<string, string | number> = {};
const A = "가상묶갑", B = "가상묶을", SCHOOL = "가상묶중학교";
/** fake_ai.ts FAKE_PROMPTS 와 같은 표지(화면 시험은 Deno 파일을 가져오지 않아 같은 글을 여기 둔다) */
const PROMPTS: Record<string, string> = { pdf: "PDF 지시문", common: "공통 지시문", area1: "<<A1>>", area2: "<<A2>>", area3: "<<A3>>", gate: "<<GATE>>", advice: "ADVICE {{PLAN}} 값={{PAYLOAD}}" };
const AI_CALLS = SIGN.replace(/\/sign$/, "/ai-calls");
const WANT = scoreByStage(makeExtract(rng(63), true), "B", DEFAULT_SCORING).currentTotal;

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = String(S.owner)): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  const vals = Object.entries(PROMPTS).map(([k, v]) => `('weiz', 'admission', '${k}', 1000, '${v}')`).join(", ");
  sql(`insert into ai.prompts (workspace_id, area, key, version, content) values ${vals}`);
});
test.afterAll(() => {
  sql(`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission' and version = 1000`);
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`);
});

test("준비: 같은 학교 가상 학생 둘(과학고 지원)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as { workspace_id: string; id: number }[]).find((c) => c.workspace_id === "weiz")!.id;
  for (const n of [A, B]) {
    const sid = (await call(request, "studentSave", { name: n, center_id: cid, school_name: SCHOOL })).id as number;
    await call(request, "studentTrackSave", { student_id: sid, school_year: 2028 });
    const t = ((await call(request, "admList")).rows as { student_id: number; track_id: number; ver: number }[]).find((x) => x.student_id === sid)!;
    await call(request, "admProfileSave", { track_id: t.track_id, ver: t.ver, target_school: "가상묶과학고" });
  }
});

test("5. 일괄 업로드 → 서버 이름 확인(맞음·확인 필요) → [맞음, 그대로 사용] → 일괄 진단 두 명 → 목록 점수 = 6-2 계산", async ({ page, request }) => {
  test.setTimeout(240_000);
  await request.delete(AI_CALLS);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/record/bulk");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  const card = page.getByLabel("생기부 일괄 업로드");
  await card.getByLabel("반영 학기").selectOption("B");
  const pdf = (name: string, text: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 ${text}`) });
  // 갑: PDF 안에 이름·학교가 있음 → 완료 · 을: 파일명은 을인데 PDF 안에는 다른 이름 → 서버가 '확인 필요'
  await card.getByLabel("생기부 PDF 여러 개").setInputFiles([pdf(`[생기부] ${A} 가상묶중.pdf`, `성명 ${A} ${SCHOOL}`), pdf(`${B}.pdf`, `성명 가상다른이 ${SCHOOL}`)]);
  await expect(card.getByRole("status")).toHaveText("파일 2개 · 업로드 대상 2명");
  await card.getByRole("button", { name: "업로드 시작" }).click();
  await dlg(page, "일괄 업로드").getByRole("button", { name: "확인" }).click();
  const end = dlg(page, "업로드 끝");
  await expect(end).toContainText("업로드가 끝났습니다. 완료 1건 · 실패 0건 · 확인 필요 1건.", { timeout: 90_000 });
  await end.getByRole("button", { name: "확인" }).click();
  const rows = card.locator("tbody tr");
  await expect(rows.nth(0)).toContainText("완료");
  await expect(rows.nth(1)).toContainText("확인 필요");
  await shot(page, "5_업로드_확인필요");
  await rows.nth(1).getByRole("button", { name: "맞음, 그대로 사용" }).click();
  await expect(rows.nth(1)).toContainText("진단 대기");

  await page.reload();
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  const dc = page.getByLabel("업로드한 생기부 진단");
  await expect(dc.locator("tbody tr")).toHaveCount(2);
  await dc.getByRole("button", { name: "전체 선택" }).click();
  await dc.getByRole("button", { name: "선택한 2명 진단" }).click();
  await dlg(page, "일괄 진단").getByRole("button", { name: "확인" }).click();
  const fin = dlg(page, "진단 끝");
  await expect(fin).toContainText("진단이 모두 끝났습니다. (2명 완료)", { timeout: 150_000 });
  await expect(page.getByLabel("진단 진행 로그")).toContainText(`${A} 완료 (${WANT}점)`);
  await expect(page.getByLabel("진단 진행 로그")).toContainText(`${B} 완료 (${WANT}점)`);
  await shot(page, "5_일괄진단_끝");
  await fin.getByRole("button", { name: "확인" }).click();
  const kinds = ((await (await request.get(AI_CALLS)).json()) as { kind: string }[]).map((c) => c.kind).filter((k) => k !== "advice").sort();
  expect(kinds, "가짜 AI: PDF 둘 · 근거 넷씩 둘").toEqual(["A1", "A1", "A2", "A2", "A3", "A3", "GATE", "GATE", "pdf", "pdf"]);

  await page.goto("/#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  // 새로 고침 없이(같은 창에서 메뉴로 옮김) 생기부 목록에 새 점수 — 예전에는 받아 둔 목록이 남아 '진단 전'이었음(bulk.ts L.data = null)
  for (const n of [A, B]) await expect(page.locator(".content table.t tbody tr").filter({ hasText: n }), `${n} 목록 점수`).toContainText(String(WANT));
});
