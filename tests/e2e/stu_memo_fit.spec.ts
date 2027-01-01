// 틀140: 학생 링크 › 자소서 쓰기의 오른쪽 칸 — 아래 상자(빠진 것 점검 · 문장 표시 · 선생님 의견)가 길어도 위 학생 메모의 글 칸과 [메모 저장]이 늘 보이는가.
//   아래 상자가 길면 메모 상자가 같이 눌려 제목만 남던 것. 1707×897 · 1280×800, 메모가 길 때와 빌 때, 세 갈래 모두. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, shooter, token } from "./daily_kit";
import { prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "serial" });
const WS = "weiz", SCH = "가상메모과고", Q = "가상 동기", S: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shot = shooter("stu_memo_fit");
const LONG = (w: string, n: number) => Array.from({ length: n }, (_, i) => `${w} ${i + 1}번째 줄입니다. 가상의 글을 길게 늘여 칸이 넘치게 합니다.`).join("\n");
const CHECK = JSON.stringify({ exclusions: { found: false }, checklist: Array.from({ length: 8 }, (_, i) => ({ category: `가상 항목 ${i + 1}`, status: "보완", feedback: "🎯 가상 확인 사항을 여든 자쯤 되게 길게 적어 줄이 여러 번 바뀌게 합니다. ".repeat(3) })) });

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000);
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area = 'admission'`);
  const rq = await playwright.request.newContext(), owner = await token(rq, "owner@test.kr", "원장"), call = (a: string, b: J = {}) => apiCall(rq, a, b, owner, WS);
  const cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === WS)!.id;
  const sid = (await call("studentSave", { name: "가상메모학생", center_id: cid, school_name: "가상중" })).id;
  await call("studentTrackSave", { student_id: sid, school_year: calYear + 2 });
  await call("admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [{ label: Q, content: "가상 지원 동기를 쓰세요.", limit_chars: 800, details: [] }] });
  S.tid = ((await call("admList")).rows as J[]).find((r) => r.student_id === sid)!.track_id;
  await call("admProfileSave", { track_id: S.tid, ver: 0, target_school: SCH });
  const g = await call("admEssayGet", { track_id: S.tid });
  await call("admEssaySave", { track_id: S.tid, base: g.base, items: [{ school: SCH, label: Q, content: "가상 학생이 쓴 첫 문단입니다." }], feedback: [{ school: SCH, label: Q, feedback: LONG("가상 피드백", 40), ver: 0 }] });
  sql(`insert into admission.ai_results (track_id, kind, school_name, question_label, body, model) values (${S.tid}, 'checklist', '${SCH}', '${Q}', '${CHECK}', 'test-model')`);
  S.link = (await call("admLink", { track_id: S.tid })).token;
  await rq.dispose();
});

/** 메모 상자 안에서 가려지지 않고 보이는가: 상자(카드 · 안쪽 굴림 칸)와 창 안에 통째로 있음 */
const seen = (page: Page) => page.evaluate(() => {
  const card = document.querySelector(".ps-side>.card:first-child")!, cb = card.querySelector(".cb")!.getBoundingClientRect(), c = card.getBoundingClientRect();
  const ta = card.querySelector("textarea")!.getBoundingClientRect(), b = [...card.querySelectorAll("button")].at(-1)!.getBoundingClientRect();
  const low = Math.min(c.bottom, cb.bottom, innerHeight), top = Math.max(c.top, cb.top);
  const next = card.nextElementSibling!.getBoundingClientRect();
  return { ta: ta.top >= top - 1 && ta.bottom <= low + 1, taH: Math.round(ta.height), btn: b.top >= ta.bottom - 1 && b.bottom <= low + 1, btnH: Math.round(b.height), apart: next.top >= c.bottom - 1, nextH: Math.round(next.height) };
});

for (const [w, h] of [[1707, 897], [1280, 800]] as const) {
  for (const [name, memo] of [["긴메모", LONG("가상 메모", 20)], ["빈메모", ""]] as const) {
    test(`학생 메모 글 칸 · [메모 저장]이 늘 보임 ${w}×${h} ${name}`, async ({ page }) => {
      test.setTimeout(90_000);
      sql(`update admission.profiles set student_memo = '${memo}' where track_id = ${S.tid}`);
      await prepare(page);
      await page.setViewportSize({ width: w, height: h });
      await page.goto(`/?student=${encodeURIComponent(S.link)}`);
      await expect(page.locator(".loading")).toHaveCount(0, { timeout: 20_000 });
      await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
      const tabs = page.getByRole("tablist", { name: "오른쪽 칸" });
      await expect(page.getByLabel("학생 메모 글")).toHaveValue(memo);
      for (const t of ["선생님 의견", "빠진 것 점검", "문장 표시"]) {
        await tabs.getByRole("tab", { name: t }).click();
        if (t === "빠진 것 점검") {
          await expect(page.getByLabel("빠진 것 점검 결과")).toContainText("가상 항목 8");
          await expect(page.locator(".ck-ex"), "결격 확인 띠: 그림 글자 없이 글과 색으로").toHaveText(/^0점 처리되는 외부 수상/);
        }
        await page.waitForTimeout(400);
        const m = await seen(page);
        if (t === "빠진 것 점검") await shot(page, `${name}_${w}x${h}`);
        expect.soft(m, `${t}: ${JSON.stringify(m)}`).toMatchObject({ ta: true, btn: true, apart: true });
        expect.soft(m.taH, `${t}: 글 두 줄은 보임`).toBeGreaterThanOrEqual(66);
        expect.soft(m.btnH, `${t}: 단추가 눌리지 않음`).toBeGreaterThanOrEqual(28);
      }
      // 보이기만 하는 것이 아니라 실제로 쓰고 저장된다
      await tabs.getByRole("tab", { name: "빠진 것 점검" }).click();
      await expect(page.locator(".ck-grid")).toContainText("가상 확인 사항");
      await expect(page.locator(".ck-grid"), "AI 글의 그림 글자는 보일 때 뗌(원장님 12-18)").not.toContainText("🎯");
      if (w === 1280) await prPhoto(page, 910, "student-checklist", 1280);
      await page.getByLabel("학생 메모 글").fill("가상 새 메모입니다.");
      await page.getByRole("button", { name: "메모 저장" }).click();
      await expect(page.locator("#toasts")).toContainText("메모를 저장했습니다.");
    });
  }
}
