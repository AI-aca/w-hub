// 크기가 똑같고 내용이 다른 PDF 두 개를 함께 올려도 저마다 제 자리를 받아 둘 다 저장된다(틀118).
//   올릴 자리를 묻는 요청은 보내는 내용이 크기뿐이라, 크기가 같으면 '같은 요청 합치기'(shared/core/api.ts)에 걸려 한 자리를 나눠 받던 것.
//   화면 → 이 PC 안의 진짜 서버 함수 → 가짜 저장소(메모리) · 가짜 AI(올린 파일 글자를 그대로 돌려줌). 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 same_size/.
import { execFileSync } from "node:child_process";
import { expect as base, test } from "@playwright/test";
import { addPromptsSql } from "./ai_prompts";
import { openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const db = testDb(), shot = shooter("same_size");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const text = (w: string) => `%PDF-1.4 가상합격${w} 가상크기중학교 ${`${w} 학생이 지어낸 실험을 했다. `.repeat(20)}`;

test.beforeAll(() => {
  test.setTimeout(180_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area = 'admission'");
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do nothing`);
  sql(addPromptsSql("weiz", ["pdf", "common", "area1", "area2", "area3"]));
});
test.afterAll(() => db.end());

test("합격 사례: 크기가 똑같은 두 PDF 를 함께 올리면 서로 다른 자리에 둘 다 저장", async ({ page }) => {
  const files = ["갑", "을"].map((w) => ({ name: `가상합격${w}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(text(w)) }));
  expect(files[0].buffer.length, "크기가 똑같은 두 파일").toBe(files[1].buffer.length);
  await openAs(page, "owner@test.kr", "/#/weiz/record/exemplars", 60_000);
  const card = page.getByLabel("합격자 생기부 올리기");
  await card.getByLabel("합격자 생기부 PDF 여러 개").setInputFiles(files);
  await card.getByLabel("합격 구분").selectOption("gifted_doc");
  await card.getByRole("button", { name: "올리기" }).click();
  await page.getByRole("dialog", { name: "합격 사례 올리기" }).getByRole("button", { name: "확인" }).click();
  const end = page.getByRole("dialog", { name: "올리기 끝" });
  await expect(end).toBeVisible({ timeout: 60_000 });
  await shot(page, "1_올리기끝");
  await expect.soft(end).toContainText("올리기가 모두 끝났습니다. (2건 완료)");
  const rows = await db`select display_name as name, storage_path as path, parsed_text as body from admission.exemplar_files order by display_name`;
  expect(rows.map((r) => r.name).sort()).toEqual(["가상합격갑", "가상합격을"]);
  expect(new Set(rows.map((r) => r.path)).size, "서로 다른 자리").toBe(2);
  for (const r of rows) expect(r.body, `${r.name}: 제 파일의 내용`).toContain(r.name);
});
