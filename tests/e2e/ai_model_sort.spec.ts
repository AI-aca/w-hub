// 관리 › AI 기능별 모델을 '지금 모델' 차례로 놓고 칸에 쳐도 줄이 옮겨 가지 않고, 친 글은 치던 그 기능에만 들어간다. 저장하면 새 값의 자리로 간다. 자료는 모두 가상.
import { expect as expect0, test } from "@playwright/test";
import { modelKey } from "../../web/src/areas/admin/ai_order";
import { type Col, sortRows } from "../../web/src/shared/ui/table";
import { OWNER, seedBase, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = expect0.configure({ timeout: 20_000 });

test("셈: 치는 글이 아니라 저장된 모델로 세움(브라우저 없이)", () => {
  const rows = [["가", "aaa"], ["나", "bbb"], ["다", "ccc"], ["라", ""]].map(([id, m]) => ({ id: id!, models: m ? [m] : [] as string[], typed: m! }));
  const at = (value: Col<(typeof rows)[number]>["value"], desc = false) => sortRows(rows, [{ key: "models", label: "지금 모델", value }], { sort: "models", desc }).map((r) => r.id).join("");
  expect([at(modelKey), at(modelKey, true)], "빈 기능은 늘 아래").toEqual(["가나다라", "다나가라"]);
  rows[2]!.typed = "a";
  expect(at((r) => r.typed), "치는 글로 세우면 셋째 줄이 첫 글자에 맨 위로 옮겨 감").toBe("다가나라");
  expect(at(modelKey), "저장된 값으로 세우면 그대로").toBe("가나다라");
  rows[2]!.models = ["a"];
  expect(at(modelKey), "저장한 뒤에는 새 값의 자리로").toBe("다가나라");
});

test("'지금 모델' 차례에서 글자를 이어 쳐도 그 기능의 칸에 온전히 남고 옆 기능은 그대로", async ({ page, request }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1707, height: 897 });
  resetDb();
  const ws = (await seedBase(request)).me.workspaces[0].id;
  sql(`insert into core.settings (key, value) values ('gemini_key', '"secret-fake-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`);
  await prepare(page); await page.goto("/"); await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${ws}/admin/settings`);
  const card = page.locator('[aria-label="AI 기능별 모델"]').first(), boxes = card.getByRole("textbox"), save = card.getByRole("button", { name: "저장", exact: true });
  const look = () => boxes.evaluateAll((a) => a.map((x) => [x.getAttribute("aria-label")!, (x as HTMLInputElement).value]));
  await expect(boxes.first()).toBeVisible();
  for (const [i, v] of [[2, "fake-lite"], [5, "no-such-a"]] as const) await boxes.nth(i).fill(v);
  await save.click();
  const ask = page.getByRole("dialog"); await ask.getByRole("button", { name: "그대로 저장" }).click();
  await expect(page.getByText("AI 모델을 저장했습니다(2개 기능)")).toBeVisible();
  await card.getByRole("columnheader", { name: /지금 모델/ }).click();
  await expect.poll(async () => (await look()).slice(0, 3).map((x) => x[1])).toEqual(["fake-lite", "no-such-a", ""]);
  const was = await look(), at = 7;
  await boxes.nth(at).click(); await page.keyboard.type("fake-fast, fake-lite", { delay: 20 });
  expect(await look(), "줄 차례 그대로 · 친 글은 그 기능에만").toEqual(was.map((x, i) => (i === at ? [x[0], "fake-fast, fake-lite"] : x)));
  await save.click();
  await expect(page.getByText("AI 모델을 저장했습니다(1개 기능)")).toBeVisible();
  await expect.poll(async () => (await look()).slice(0, 4), "저장한 뒤에는 새 값의 자리로").toEqual([[was[at]![0], "fake-fast, fake-lite"], was[0], was[1], was[2]]);
});
