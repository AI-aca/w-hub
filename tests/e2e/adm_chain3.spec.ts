// 항목 116 끝까지 해 보는 시험 묶음 5 — 생기부 일괄 업로드·일괄 진단(옛 일 28·62·64~66·74·75·78·84·96).
//   화면에서 PDF 둘을 골라 올림 → 진짜 서버(가짜 저장소에 올리기 · 가짜 AI 로 글자 바꾸기 · 이름 확인) → 한 명은 이름이 맞아 완료, 한 명은 PDF 에 이름이 없어 '확인 필요'
//   → [맞음, 그대로 사용] → ② 두 명 진단 → 진짜 서버 작업(가짜 AI) → 진단 끝 → 생기부 목록 점수 = 6-2 계산.
//   가짜 AI(tests/local/fake_ai.ts)는 PDF 글자를 올린 파일 글자 그대로 돌려준다 — 이름 확인은 서버가 진짜로 한다.
// 자료는 모두 가상. 입시 영역·AI 키 자리·지시문은 이 시험 DB 에만 넣는다. 사진은 SHOTS_DIR 아래 adm_chain3/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { API, SIGN, WEB } from "./urls";
import { DEFAULT_SCORING, scoreByStage } from "../../supabase/functions/api/lib/admission_score";
import { mergeExtract } from "../../supabase/functions/api/lib/admission_termtag";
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
const FULL = mergeExtract([makeExtract(rng(63), true)]); // 진단이 저장하는 꼴(봉사활동 학년별 칸을 채움)
const WANT = scoreByStage(FULL, "B", DEFAULT_SCORING).currentTotal;
/** 가짜 AI 근거의 모든 문장 — 합격 사례 PDF 에 넣어 서버의 '생기부에 그대로 있는 문장만 저장' 확인을 진짜로 통과시킨다 */
const SENTENCES: string[] = [];
const walk = (v: unknown): void => { if (typeof v === "string") SENTENCES.push(v); else if (v && typeof v === "object") Object.values(v).forEach(walk); };
walk(FULL);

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
  const card = page.getByLabel("생기부 일괄 올리기", { exact: true });
  await card.getByLabel("반영 학기").selectOption("B");
  const pdf = (name: string, text: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 ${text}`) });
  // 갑: PDF 안에 이름·학교가 있음 → 완료 · 을: 파일명은 을인데 PDF 안에는 다른 이름 → 서버가 '확인 필요'
  await card.getByLabel("생기부 PDF 여러 개").setInputFiles([pdf(`[생기부] ${A} 가상묶중.pdf`, `성명 ${A} ${SCHOOL}`), pdf(`${B}.pdf`, `성명 가상다른이 ${SCHOOL}`)]);
  await expect(card.getByRole("status")).toHaveText("파일 2개 · 올리기 대상 2명");
  await card.getByRole("button", { name: "올리기 시작" }).click();
  await dlg(page, "일괄 올리기").getByRole("button", { name: "확인" }).click();
  const end = dlg(page, "올리기 끝");
  await expect(end).toContainText("올리기가 끝났습니다. 끝남 1건 · 다시 해야 함 1건.", { timeout: 90_000 });
  await end.getByRole("button", { name: "확인" }).click();
  const rows = card.locator("tbody tr");
  await expect(rows.nth(0)).toContainText("끝남");
  await expect(rows.nth(1)).toContainText("다시 해야 함");
  await shot(page, "5_업로드_확인필요");
  await expect(rows.nth(1)).toContainText(`생기부에서 읽은 이름 가상다른이 / 학생 이름 ${B}`);
  await rows.nth(1).getByRole("button", { name: "이 학생 것이 맞음" }).click();
  await dlg(page, "이 학생의 생기부가 맞나요?").getByRole("button", { name: "이 학생 것이 맞음" }).click();
  await expect(rows.nth(1)).toContainText("올림 → 아래 [② 진단하기]에서 고르기");

  await page.reload();
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  const dc = page.getByLabel("올린 생기부 진단");
  await expect(dc.locator("tbody tr")).toHaveCount(2);
  await dc.getByRole("checkbox", { name: "모두 고르기" }).check();
  await dc.getByRole("button", { name: "고른 2명 진단" }).click();
  await dlg(page, "일괄 진단").getByRole("button", { name: "확인" }).click();
  // 가짜 AI 의 생기부 글은 1학년뿐인데 2-1까지로 골랐으므로 시작 전에 한 번 묻는다(그대로 진행)
  const short = dlg(page, "반영 학기 확인");
  await expect(short).toContainText("학생이 2명 있습니다", { timeout: 60_000 });
  await expect(short).toContainText(`${A}`);
  await shot(page, "5_일괄진단_학기확인");
  // 먼저 [이 학생들은 빼기]: 끝 알림이 뺀 수와 까닭을 말하고(예전에는 '모두 끝났습니다 (끝남 0명)'), 목록에 남아 이어서 할 수 있다
  await short.getByRole("button", { name: "이 학생들은 빼기" }).click();
  const fin = dlg(page, "진단 끝");
  await expect(fin).toContainText("끝남 0명 · 다시 해야 함 0명 · 뺀 학생 2명(");
  for (const t of [A, B, "고른 반영 학기의 내용이 생기부 글에 보이지 않아 진단하지 않았습니다."]) await expect(fin).toContainText(t);
  await expect(fin).not.toContainText("모두 끝났습니다");
  await prPhoto(page, 0, "bulk-left-out");
  await fin.getByRole("button", { name: "확인" }).click();
  await expect(dc.getByRole("status")).toHaveText("끝남 0 · 다시 해야 함 0 · 하는 중 0 · 안 함 2");
  await dc.getByRole("button", { name: "실패·중지된 것 다시 진단" }).click();
  await expect(short).toContainText("학생이 2명 있습니다", { timeout: 60_000 });
  await short.getByRole("button", { name: "없는 학기는 만점으로 치고 진단하기" }).click();
  await expect(fin).toContainText("진단이 모두 끝났습니다. (끝남 2명)", { timeout: 150_000 });
  await expect(page.getByLabel("진단 진행 로그")).toContainText(`${A} 완료 (${WANT}점)`);
  await expect(page.getByLabel("진단 진행 로그")).toContainText(`${B} 완료 (${WANT}점)`);
  await shot(page, "5_일괄진단_끝");
  await fin.getByRole("button", { name: "확인" }).click();
  const kinds = ((await (await request.get(AI_CALLS)).json()) as { kind: string }[]).map((c) => c.kind).filter((k) => k !== "advice").sort();
  expect(kinds, "가짜 AI: PDF 둘 · 근거 넷씩 둘").toEqual(["A1", "A1", "A2", "A2", "A3", "A3", "GATE", "GATE", "pdf", "pdf"]);

  await page.goto("/#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  // 새로 고침 없이(같은 창에서 메뉴로 옮김) 생기부 목록에 새 점수 — 예전에는 받아 둔 목록이 남아 '진단 전'이었음(bulk.ts L.data = null)
  for (const n of [A, B]) {
    const hs = await page.locator(".content table.t thead th").allTextContents(), i = hs.findIndex((h) => h.trim().startsWith("생기부 점수"));
    expect(i, "점수 열").toBeGreaterThanOrEqual(0);
    await expect(page.locator(".content table.t tbody tr").filter({ hasText: n }).locator("td").nth(i), `${n} 목록 점수(점수 칸만 — PR #195 검수 11)`).toHaveText(String(WANT));
  }
});

test("6. 합격 사례: 등록해 둔 파일(진짜 서버 · 가짜 저장소·가짜 AI 로 글자 바꾸기) → ① 추출(가짜 AI) → ② 저장된 문장에 '신규'(추출 때 ②가 다른 거름이어도 — saved_ids) (옛 일 1·7·8·11~18 등)", async ({ page, request }) => {
  test.setTimeout(240_000);
  await request.delete(AI_CALLS);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  // 화면의 올리기 구역은 뺐다(원장님 12-19) — 손으로 올렸던 파일은 서버 동작으로 만든다: 자리 받기 → 가짜 저장소에 올리기 → 등록 → PDF 읽기가 끝날 때까지
  const T = await page.evaluate(() => localStorage.getItem("whub_token")), call = async (action: string, body: J): Promise<J> => {
    const j = await (await request.post(API, { headers: { origin: WEB }, data: { action, token: T, ws: "weiz", ...body } })).json() as J;
    if (j.ok === false) throw new Error(`${action}: ${String(j.error)}`);
    return j;
  };
  const pdf = Buffer.from(`%PDF-1.4 학교명 가상사례중학교\n성명 가상사례갑\n${SENTENCES.join("\n")}\n${"가상 채움 글 ".repeat(30)}`); // 200자 넘게
  const u = await call("admExUploadUrl", { size: pdf.length });
  expect((await request.put(u.url as string, { data: pdf, headers: { "content-type": "application/pdf" } })).ok()).toBe(true);
  const added = await call("admExAdd", { path: u.path, outcome: "gifted_doc", person: "가상사례갑", school: "" });
  await expect.poll(async () => ((await call("admExJobGet", { job_id: added.job_id })).job as J).status, { timeout: 90_000 }).toBe("done");
  await page.goto("/#/weiz/record/exemplars");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });

  // '신규' 표시는 서버가 돌려준 새 줄 번호(saved_ids)로 붙는다 — ②이 추출 때 무엇을 보고 있든(항목 116). 일부러 ②을 아무 줄도 없는 검색으로 걸어 둔 채 추출하고,
  //   검색을 푼 뒤 '신규'가 보이는지 본다(앞뒤 목록 비교였던 옛 화면은 여기서 '신규'가 붙지 않았음)
  const cat = page.getByRole("combobox", { name: "분류" });
  await cat.selectOption((await cat.locator("option", { hasText: "전체 보기" }).getAttribute("value"))!);
  const q = page.getByLabel("내용 검색");
  await q.fill("가상없는검색어");
  await q.dispatchEvent("change");
  await expect(page.getByLabel("저장된 문장").locator("tbody tr").filter({ hasText: "방금 넣음" })).toHaveCount(0);
  const pick = page.getByLabel("문장 모을 파일 고르기");
  await expect(pick.locator("tbody tr").filter({ hasText: "가상사례갑" })).toHaveCount(1);
  await pick.getByRole("button", { name: "전체 고르기" }).click();
  await pick.getByRole("button", { name: "고른 1명 문장 모으기" }).click();
  await dlg(page, "문장 모으기").getByRole("button", { name: "확인" }).click();
  const fin = dlg(page, "문장 모으기 끝");
  await expect(fin).toContainText("문장 모으기가 모두 끝났습니다. (1건 완료)", { timeout: 150_000 });
  await shot(page, "6_합격사례_추출_끝");
  await fin.getByRole("button", { name: "확인" }).click();
  await q.fill("");
  await q.dispatchEvent("change");
  await expect(page.getByLabel("저장된 문장").locator("tbody tr").filter({ hasText: "방금 넣음" }).first(), "추출 때 ②이 다른 거름(검색)이어도 모은 사례가 ②에 신규로").toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "저장된 문장" }), "생기부에 그대로 있는 문장만 저장됨 — 0건이 아님").not.toContainText("저장된 문장 0건");
  await shot(page, "6_합격사례_저장됨");
  const kinds = ((await (await request.get(AI_CALLS)).json()) as { kind: string }[]).map((c) => c.kind);
  expect(kinds[0], "글자 바꾸기는 가짜 AI").toBe("pdf");
  expect(kinds, "추출도 가짜 AI").toContain("A1");
});
