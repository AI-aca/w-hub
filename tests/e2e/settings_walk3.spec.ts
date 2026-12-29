// 설정 걷기 3(1707x897) — 코드로만 보던 설정 화면을 원장 계정으로 연다: 실전특강 설정(과정 · 학기 · 과목 · 반) · 평가·경보 기준의 리포트 기간 ·
//   자소서 설정 · 면접 설정(작업공간 A · B) · 온라인 진단 설정의 다른 탭(세부영역·고유명사 · 학급 평균 · AI 지시문).
//   볼 것: 칸 목록(종류 · 범위) · 첫 [고치기] 창 · 숫자 칸에 틀린 값(-1 · 아주 큰 수 · 글자)을 넣고 칸을 떠났을 때 무슨 일이 생기는지. 자료는 모두 가상.
//   본 것은 results.jsonl 로 남긴다(보고 표용). 막지 못하는 곳을 찾는 걷기라, 무엇이 보였는지만 남기고 막혔는지는 단정하지 않는다.
import { appendFileSync, mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { call, seedBase, seedNormal, type J } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { execFileSync } from "node:child_process";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000, viewport: { width: 1707, height: 897 } });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/settings_walk3`;
const S: J = {};
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 60_000 });

/** 화면 글에서 작업공간 · 씨앗 센터 이름을 가명으로 바꾼다(사진용 — 이름은 DB 에서 받음) */
async function mask(page: Page) {
  await page.evaluate((pairs: [string, string][]) => {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      let t = n.nodeValue ?? "";
      for (const [a, b] of pairs) if (a && t.includes(a)) t = t.split(a).join(b);
      if (t !== n.nodeValue) n.nodeValue = t;
    }
  }, S.pairs as [string, string][]);
}
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(400);
  await mask(page);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
const note = (step: string, value: string, saw: string) => {
  mkdirSync(OUT, { recursive: true });
  appendFileSync(`${OUT}/results.jsonl`, JSON.stringify({ step, value, saw }) + "\n");
  console.log(`[걷기] ${step} «${value}» → ${saw}`);
};
async function seen(page: Page): Promise<string> {
  const read = async () => {
    const t = await page.locator("[role=alert]:visible, #toasts .toast:visible, .fld .err:visible, [aria-invalid=true]:visible, dialog[open] h2:visible, dialog[open] h3:visible, [role=dialog] h2:visible")
      .evaluateAll((els) => els.map((e) => e.getAttribute("aria-invalid") === "true" ? `틀린 칸 표시: ${e.getAttribute("aria-label") ?? ""}` : (e as HTMLElement).innerText));
    return [...new Set(t.map((x) => x.trim().replace(/\s+/g, " ")).filter(Boolean))].join(" | ");
  };
  for (let i = 0; i < 15; i++) { const r = await read(); if (r) { await page.waitForTimeout(400); return await read(); } await page.waitForTimeout(200); }
  return "";
}
const clear = (page: Page) => page.evaluate(() => document.querySelector("#toasts")?.replaceChildren());
/** 본문 칸 목록(이름 · 종류 · 범위 · 글자 수 제한) */
async function controls(page: Page, scope = ".content"): Promise<string> {
  const xs = await page.locator(`${scope} input:visible, ${scope} select:visible, ${scope} textarea:visible`).evaluateAll((els) => els.map((e) => {
    const i = e as HTMLInputElement;
    const lab = i.getAttribute("aria-label") || i.closest("label")?.textContent || i.placeholder || i.name || "";
    const lim = [i.min && `min ${i.min}`, i.max && `max ${i.max}`, i.maxLength > 0 && `최대 ${i.maxLength}자`].filter(Boolean).join(" ");
    return `${lab.trim().replace(/\s+/g, " ").slice(0, 30)}(${e.tagName === "INPUT" ? i.type : e.tagName.toLowerCase()}${lim ? ` ${lim}` : ""})`;
  }));
  return xs.length ? `${xs.length}칸: ${[...new Set(xs)].slice(0, 30).join(" · ")}` : "칸 없음";
}
/** 보이는 숫자 칸마다 틀린 값을 넣고 칸을 떠난 뒤 보인 것 · 칸에 남은 값을 적고, 원래 값으로 되돌린다(저장 단추는 누르지 않음) */
async function badNums(page: Page, where: string, scope = ".content", most = 3) {
  const nums = page.locator(`${scope} input[type=number]:visible:enabled, ${scope} input[inputmode=decimal]:visible:enabled, ${scope} input[inputmode=numeric]:visible:enabled`);
  const n = Math.min(await nums.count(), most);
  for (let i = 0; i < n; i++) {
    const x = nums.nth(i);
    const lab = (await x.getAttribute("aria-label")) ?? `${i + 1}번째 숫자 칸`;
    const orig = await x.inputValue();
    for (const v of ["-1", "99999999"]) {
      await clear(page);
      await x.fill(v); await x.blur();
      note(`${where} 숫자 칸`, `${lab} = ${v}`, `${await seen(page) || "안내 없음"} · 칸 값 ${await x.inputValue()}`);
    }
    await x.fill(orig); await x.blur();
  }
  if (!n) note(`${where} 숫자 칸`, "-", "숫자 칸 없음");
}
async function owner(page: Page) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
}
/** 열린 창 하나를 닫는다(묻기 창이 뜨면 [닫기]·[취소] 쪽) */
async function closeDialog(page: Page) {
  const d = page.getByRole("dialog").last();
  if (!(await d.isVisible())) return;
  const btn = d.getByRole("button", { name: /^(취소|닫기)$/ }).first();
  if (await btn.isVisible()) await btn.click(); else await page.keyboard.press("Escape");
  const q = page.getByRole("dialog", { name: "닫을까요?" });
  if (await q.isVisible().catch(() => false)) await q.getByRole("button").filter({ hasText: /닫기|버리기|나가기/ }).first().click();
}

test.beforeAll(() => { resetDb(); });

test("준비: 보통 묶음 · 사진 가림 이름", async ({ request }) => {
  test.setTimeout(600_000);
  const { owner, me } = await seedBase(request);
  const n = await seedNormal(request, owner, me);
  S.owner = owner; S.ws = n.wsA; S.term = n.term;
  const m = await call(request, owner, "me", {}, S.ws);
  const ws = (m.workspaces as J[]).map((w) => String(w.name));
  const centers = (m.centers as J[]).map((c) => String(c.name));
  // 자소서 설정 글자수 확인 창을 보려고 작업공간 A 첫 등록 줄에 가상 자소서 글 하나(50자)를 넣는다(학교 · 항목명 = 씨앗 설정)
  sql("insert into admission.essays (track_id, school_name, question_label, content) select t.id, q.school_name, q.label, repeat('가', 50) from people.student_tracks t join people.students s on s.id = t.student_id, (select es.school_name, eq.label from admission.essay_schools es join admission.essay_questions eq on eq.school_id = es.id where es.workspace_id = 'weiz' and es.school_year is null order by es.id, eq.sort limit 1) q where s.workspace_id = 'weiz' order by t.id limit 1");
  S.pairs = [...ws.map((x, i) => [x, `작업공간 ${"AB"[i] ?? i}`]), ...centers.filter((x) => x.length > 1 && !x.startsWith("가상")).map((x, i) => [x, `센터 ${i + 1}`])];
});

test("실전특강 설정 › 과정 · 학기 · 과목 · 반: 칸 · 첫 고치기 창 · 틀린 숫자", async ({ page }) => {
  test.setTimeout(480_000);
  await owner(page);
  await page.goto(`/#/${S.ws}/class/${S.term}/setup`);
  await idle(page);
  await expect(page.getByRole("table").first()).toBeVisible({ timeout: 60_000 });
  await shot(page, "01_실전특강설정_과정반");
  note("실전특강 설정", "본문", await controls(page));
  for (const kind of ["과정", "학기", "과목", "반"]) {
    const t = page.getByRole("table", { name: `${kind} 목록` });
    if (!(await t.isVisible().catch(() => false))) { note(`${kind} 고치기`, "-", "표 없음"); continue; }
    const ed = t.getByRole("button", { name: / 고치기$/ }).first();
    if (!(await ed.isVisible().catch(() => false))) { note(`${kind} 고치기`, "-", "고치기 단추 없음"); continue; }
    await ed.click();
    const d = page.getByRole("dialog").last();
    await expect(d).toBeVisible();
    note(`${kind} 고치기 창`, (await d.getByRole("heading").first().innerText().catch(() => "")).trim(), await controls(page, "dialog[open]"));
    await shot(page, `02_${kind}_고치기창`);
    await badNums(page, `${kind} 고치기 창`, "dialog[open]");
    // 이름 칸을 비우고 저장 → 무엇이 보이는지
    const name = d.locator("input[type=text]:visible, input:not([type]):visible").first();
    if (await name.isVisible().catch(() => false)) {
      await name.fill(""); await clear(page);
      const sv = d.getByRole("button", { name: /^저장/ }).first();
      if (await sv.isEnabled().catch(() => false)) { await sv.click(); note(`${kind} 이름 비우고 저장`, "(빈 값)", await seen(page) || "안내 없음"); }
      else note(`${kind} 이름 비우고 저장`, "(빈 값)", "저장 단추 꺼짐");
    }
    await closeDialog(page);
  }
  // 지우기(12-23): 묶인 것이 있는 학기는 지우지 않고 수를 말함 · 과목은 숨기기로 묻고 수를 말함. 사진 뒤 [취소]
  for (const kind of ["학기", "과목"]) {
    await page.getByRole("table", { name: `${kind} 목록` }).getByRole("button", { name: / 고치기$/ }).first().click();
    const d = page.getByRole("dialog").last();
    await clear(page);
    const band = page.locator("#net").getByRole("button", { name: "닫기" }); // 앞 걸음(빈 이름 저장)의 실패 띠는 닫고 찍는다
    if (await band.isVisible().catch(() => false)) await band.click();
    await d.getByRole("button", { name: "삭제", exact: true }).click();
    const q = page.getByRole("dialog", { name: new RegExp(`^${kind} (삭제|숨기기)$`) });
    const saw = await q.isVisible({ timeout: 4000 }).catch(() => false) ? `확인 창: ${(await q.innerText()).replace(/\s+/g, " ").slice(0, 200)}` : await seen(page) || "아무것도 안 뜸";
    note(`${kind} 지우기`, "첫 줄", saw);
    await shot(page, `02b_${kind}_지우기`);
    if (await q.isVisible().catch(() => false)) await q.getByRole("button", { name: "취소" }).click();
    await closeDialog(page);
  }
});

test("평가·경보 기준 › 리포트 기간: 칸 · 고치기 · 빈 이름", async ({ page }) => {
  test.setTimeout(480_000);
  await owner(page);
  await page.goto(`/#/${S.ws}/class/${S.term}/rules`);
  await idle(page);
  const card = page.locator("[data-card=report-periods]");
  await expect(card).toBeVisible({ timeout: 60_000 });
  await card.scrollIntoViewIfNeeded();
  await shot(page, "03_리포트기간");
  note("리포트 기간", "카드 글", (await card.innerText()).replace(/\s+/g, " ").slice(0, 200));
  const ed = card.getByRole("button", { name: "고치기" });
  if (await ed.isVisible().catch(() => false)) {
    await ed.click();
    note("리포트에 넣는 모의고사 고치기", "칸", await controls(page, "[data-card=report-periods]"));
    const nm = card.locator("input[type=text]:visible, input:not([type]):visible").first();
    if (await nm.isVisible().catch(() => false)) {
      await nm.fill(""); await clear(page);
      const sv = card.getByRole("button", { name: /저장/ }).first();
      if (await sv.isEnabled().catch(() => false)) { await sv.click(); note("리포트 기간 이름 비우고 저장", "(빈 값)", await seen(page) || "안내 없음"); }
      else note("리포트 기간 이름 비우고 저장", "(빈 값)", "저장 단추 꺼짐");
      await shot(page, "04_리포트기간_빈이름");
      await nm.fill("가상 1기"); await clear(page);
      await card.getByRole("button", { name: /저장/ }).first().click();
      const q = page.getByRole("dialog", { name: "리포트에 넣는 모의고사 바꾸기" });
      if (await q.isVisible({ timeout: 6000 }).catch(() => false)) {
        note("리포트 기간 이름 바꿔 저장", "가상 1기", `확인 창: ${(await q.innerText()).replace(/\s+/g, " ").slice(0, 240)}`);
        await page.waitForTimeout(500); await shot(page, "04b_리포트기간_바꾸기_확인창");
        await q.getByRole("button", { name: "취소" }).click();
      } else note("리포트 기간 이름 바꿔 저장", "가상 1기", `확인 창 없음 · ${await seen(page)}`);
    }
  } else note("리포트에 넣는 모의고사 고치기", "-", "고치기 단추 없음(기간 없음 또는 권한)");
  const un = page.getByRole("button", { name: "평가에서 빼기", exact: true }).first();
  if (await un.isVisible().catch(() => false)) {
    await un.click();
    const q = page.getByRole("dialog", { name: "이 학기 평가에서 뺄까요?" });
    await expect(q).toBeVisible();
    note("학기에서 풀기", "첫 회", `확인 창: ${(await q.innerText()).replace(/\s+/g, " ").slice(0, 240)}`);
    await page.waitForTimeout(500); await shot(page, "04c_학기에서풀기_확인창");
    await q.getByRole("button", { name: "취소" }).click();
  } else note("학기에서 풀기", "-", "풀기 단추 없음");
});

for (const [ws, wsName] of [["weiz", "A"], ["yonsei", "B"]] as const) {
  for (const [part, title] of [["essay", "자소서 설정"], ["interview", "면접 설정"]] as const) {
    test(`${title}(작업공간 ${wsName}): 칸 · 첫 고치기 창 · 틀린 숫자`, async ({ page }) => {
      test.setTimeout(480_000);
      await owner(page);
      await page.goto(`/#/${ws}/${part}/settings`);
      await idle(page);
      await expect(page.locator(".content .card").first()).toBeVisible({ timeout: 60_000 });
      await shot(page, `05_${title}_${wsName}`);
      note(`${title} ${wsName}`, "본문", await controls(page));
      const ed = page.locator(".content").getByRole("button", { name: /^고치기$|고치기$/ }).first();
      if (await ed.isVisible().catch(() => false)) {
        await ed.click();
        const d = page.getByRole("dialog").last();
        if (await d.isVisible().catch(() => false)) {
          note(`${title} ${wsName} 첫 고치기 창`, (await d.getByRole("heading").first().innerText().catch(() => "")).trim(), await controls(page, "dialog[open]"));
          await shot(page, `06_${title}_${wsName}_고치기창`);
          await badNums(page, `${title} ${wsName} 고치기 창`, "dialog[open]", 2);
          // 글자수 -1 로 저장해 본다(저장 단추 이름이 '저장'으로 시작하지 않아 이름 끝으로 찾음)
          const lim = d.locator("input[type=number]:visible").first(), sv = d.getByRole("button", { name: /저장$/ }).first();
          if (await lim.isVisible().catch(() => false) && await sv.isVisible().catch(() => false)) {
            await lim.fill("-1"); await clear(page); await sv.click();
            note(`${title} ${wsName} 글자수 -1 저장`, "1번 글자수 -1", await seen(page) || "안내 없음");
            await shot(page, `06b_${title}_${wsName}_글자수음수`);
          }
          // 글자수를 줄여 저장 → 이미 쓴 자소서가 있으면 넘는 수와 함께 묻는다(12-23). 사진 뒤 [취소]
          const l1 = d.getByLabel("1번 글자 수", { exact: true });
          if (await l1.isVisible().catch(() => false)) {
            await d.getByLabel("적용 학년도", { exact: true }).fill("").catch(() => {});
            await l1.fill("30"); await clear(page); await sv.click();
            const q = page.getByRole("dialog", { name: "글자 수 바꾸기" });
            if (await q.isVisible({ timeout: 6000 }).catch(() => false)) {
              note(`${title} ${wsName} 글자수 30 저장`, "1번 글자수 30", `확인 창: ${(await q.innerText()).replace(/\s+/g, " ").slice(0, 240)}`);
              await page.waitForTimeout(500); await shot(page, `06c_${title}_${wsName}_글자수_확인창`);
              await q.getByRole("button", { name: "취소" }).click();
            } else note(`${title} ${wsName} 글자수 30 저장`, "1번 글자수 30", `확인 창 없음 · ${await seen(page)}`);
          }
          await closeDialog(page);
        } else note(`${title} ${wsName} 첫 고치기`, "-", "창이 아니라 그 자리에서 고침");
      } else note(`${title} ${wsName} 고치기`, "-", "고치기 단추 없음");
      await badNums(page, `${title} ${wsName}`);
    });
  }
}

test("온라인 진단 설정(작업공간 B) › 세부영역·고유명사 · 학급 평균 · AI 지시문", async ({ page, request }) => {
  test.setTimeout(480_000);
  // 학급 평균 탭에 칸이 나오게 가상 학년 · 학급을 먼저 넣는다(씨앗에는 진단 학급이 없음)
  await call(request, S.owner, "diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상A반" }, { name: "가상B반" }] }, "yonsei");
  await owner(page);
  for (const [t, label] of [["words", "세부영역·고유명사"], ["avg", "학급 평균"], ["ai", "AI 지시문"]] as const) {
    await page.goto(`/#/yonsei/diag/settings?t=${t}`);
    // 앞 탭(학급 평균)에 틀린 값을 넣어 둔 채라 떠날 때 묻는다 — 저장하지 않고 옮긴다
    const lv = page.getByRole("dialog", { name: "화면을 옮길까요?" });
    if (await lv.isVisible({ timeout: 2000 }).catch(() => false)) await lv.getByRole("button", { name: "버리고 옮기기" }).click();
    await idle(page);
    await expect(page.locator(".content").first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(800);
    await shot(page, `07_진단설정_${label.replace(/[·\s]/g, "")}`);
    note(`진단 설정 ${label}`, "본문", await controls(page));
    note(`진단 설정 ${label}`, "빈 자리 글", (await page.locator(".content .empty:visible").allInnerTexts()).join(" | ").replace(/\s+/g, " ").slice(0, 200) || "-");
    if (t === "avg") { const g = page.getByLabel("학년", { exact: true }); if ((await g.locator("option").allInnerTexts()).includes("중2")) await g.selectOption("중2"); await page.waitForTimeout(800); note("진단 설정 학급 평균 중2", "본문", await controls(page)); await shot(page, "07b_진단설정_학급평균_중2"); }
    await badNums(page, `진단 설정 ${label}`, ".content", 4);
    if (t === "avg") { await shot(page, "07c_진단설정_학급평균_틀린값뒤"); const sv = page.getByRole("button", { name: /^저장/ }).first(); if (await sv.isVisible().catch(() => false)) { const x = page.locator(".content input[inputmode=decimal]:visible, .content input[type=number]:visible").first(); if (await x.isVisible().catch(() => false)) { await x.fill("-1"); await clear(page); await sv.click(); note("진단 설정 학급 평균 -1 저장", "첫 칸 -1", await seen(page) || "안내 없음"); await shot(page, "07d_진단설정_학급평균_음수저장"); } } }
  }
});

// 지우기 훑기(12-23): 공통과제 · 공통면접질문은 줄을 빼고 [저장]하면 지워진다 — 저장 전에 수와 함께 묻는지 본다(사진 뒤 [취소], 가상 자료만)
test("공통과제 · 공통면접질문(작업공간 B): 넣고 저장 → 한 줄 삭제 → 저장하면 묻기", async ({ page }) => {
  test.setTimeout(300_000);
  await owner(page);
  await page.goto("/#/yonsei/interview/assign");
  await idle(page);
  const asg = page.getByRole("main").getByLabel("공통과제", { exact: true });
  await expect(asg).toBeVisible({ timeout: 60_000 });
  for (const i of [1, 2]) {
    await asg.getByRole("button", { name: "+ 과제 추가" }).click();
    await asg.getByLabel(`${i}번째 과제 내용`).fill(`가상 공통과제 내용 ${i}`);
  }
  const readmAsgSettings = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"admAsgSettings"')); // 저장 뒤 다시 읽기가 끝난 뒤에 줄을 뺀다(읽기가 줄을 되돌리지 않게)
  await asg.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("공통과제를 저장했습니다");
  await readmAsgSettings;
  await asg.getByRole("button", { name: "2번째 과제 삭제" }).click();
  await asg.getByRole("button", { name: "저장", exact: true }).click();
  const qa = page.getByRole("dialog", { name: "과제 삭제" });
  await expect(qa).toBeVisible();
  note("공통과제 삭제", "2번째 과제 빼고 저장", `확인 창: ${(await qa.innerText()).replace(/\s+/g, " ").slice(0, 240)}`);
  await page.waitForTimeout(500); await shot(page, "08_공통과제_삭제_확인창");
  await qa.getByRole("button", { name: "취소" }).click();

  await page.goto("/#/yonsei/interview/settings");
  await page.getByRole("dialog", { name: "화면을 옮길까요?" }).getByRole("button", { name: "버리고 옮기기" }).click(); // [취소]로 둔 삭제는 저장하지 않고 떠남
  await idle(page);
  await page.getByRole("tablist", { name: "면접 설정 갈래" }).getByRole("tab", { name: "공통면접질문" }).click();
  const ciq = page.getByRole("main").getByLabel("공통면접질문", { exact: true });
  await expect(ciq).toBeVisible({ timeout: 60_000 });
  for (const i of [1, 2]) {
    await ciq.getByRole("button", { name: "+ 1문항" }).click();
    await ciq.getByLabel(`${i}번째 질문`, { exact: true }).fill(`가상 공통 질문 ${i}`);
  }
  const readmCiqGet = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"admCiqGet"')); // 저장 뒤 다시 읽기가 끝난 뒤에 줄을 뺀다(읽기가 줄을 되돌리지 않게)
  await ciq.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("공통면접질문을 저장했습니다");
  await readmCiqGet;
  await ciq.getByRole("button", { name: "2번째 질문 삭제" }).click();
  await ciq.getByRole("button", { name: "저장", exact: true }).click();
  const qq = page.getByRole("dialog", { name: "질문 삭제" });
  await expect(qq).toBeVisible();
  note("공통면접질문 삭제", "2번째 질문 빼고 저장", `확인 창: ${(await qq.innerText()).replace(/\s+/g, " ").slice(0, 240)}`);
  await page.waitForTimeout(500); await shot(page, "09_공통면접질문_삭제_확인창");
  await qq.getByRole("button", { name: "취소" }).click();
});
