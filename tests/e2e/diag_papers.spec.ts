// 온라인 진단 › 시험지·문항 관리와 응시 화면의 글 모양(대조서 S-04·S-19 · B-24·B-28·B-29·B-36·B-37 · S-16~S-18 · B-05·B-06). 자료는 모두 지어낸 가상 자료.
// 차례: ① 서식(밑줄·굵게) — 문항 창 막대로 밑줄 → 목록·응시 화면에 그대로 · 붙여넣기 정리 · 기호 고르기 · DB 에 바로 넣은 위험한 글도 응시 화면에서 실행되지 않음
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagAudio, diagIssue, diagPaper, diagTake, WS } from "./diag_kit";
import { API } from "./urls";
import { readFileSync } from "node:fs";
import { prepare, resetDb } from "./fixtures";
import { execFileSync } from "node:child_process";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("diag_papers");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const url = (scr: string, p?: number) => `/#/${WS}/diag/${scr}${p ? `?p=${p}` : ""}`;
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
/** 위험한 글이 실행되면 남는 표시(창 띄우기 포함)를 지킨다 */
const watchXss = (page: Page) => { page.on("dialog", (d) => { if (d.type() === "beforeunload") { void d.accept(); return; } S.alerted = d.message(); void d.dismiss(); }); };
const xssRan = (page: Page) => page.evaluate(() => (window as unknown as { __xss?: unknown }).__xss ?? null);

test("준비: 계정 · 가상 시험지(문항 넷)", async ({ request }) => {
  S.T = await diagAccounts(request, "dp");
  S.p = await diagPaper(request, S.T.owner, "가상 서식 시험지", 30);
});

test("① 서식: 막대로 밑줄·굵게 → 목록에 그대로 · 붙여넣기는 굵게·밑줄만 남김 · 기호 넣기", async ({ page, request }) => {
  watchXss(page);
  await openAs(page, "owner@test.kr", url("questions", S.p.pid));
  await page.getByTestId("diag-questions").locator("tr", { hasText: "가상 듣기 질문" }).getByRole("button", { name: "고치기" }).click();
  const q = dlg(page, "1번 문항 고치기");
  const title = q.getByTestId("diag-q-title");
  // 질문 끝 낱말 '질문'을 골라 밑줄, 그다음 '듣기'를 골라 굵게
  await title.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Control+Shift+ArrowLeft");
  await q.getByRole("button", { name: "밑줄", exact: true }).first().click();
  await title.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Control+ArrowLeft");
  await page.keyboard.press("Control+ArrowLeft");
  await page.keyboard.press("Control+Shift+ArrowRight");
  await q.getByRole("button", { name: "굵게", exact: true }).first().click();
  await expect(title.locator("u")).toHaveText("질문");
  await expect(title.locator("b")).toContainText("듣기");
  // 기호: 질문 맨 앞에 ※(밑줄 친 끝에 넣으면 밑줄을 이어 받는다 — 글 편집기와 같음)
  await title.click();
  await page.keyboard.press("Home");
  await q.getByLabel("기호 넣기").first().click();
  await q.getByRole("button", { name: "기호 ※" }).first().click();
  await expect(title).toContainText("※");
  // 붙여넣기: 다른 곳에서 복사한 글(밑줄 글자 모양·그림·스크립트) → 밑줄만 남음
  const passage = q.getByTestId("diag-q-passage");
  await passage.click();
  await passage.evaluate((el) => {
    const dt = new DataTransfer();
    dt.setData("text/html", "<p style=\"color:red;font-size:30px\"><span style=\"text-decoration:underline\">가상 붙인 밑줄</span> 뒤 글<img src=x onerror=\"window.__xss=1\"><script>window.__xss=2</script></p><p><b>둘째 줄</b></p>");
    dt.setData("text/plain", "가상 붙인 밑줄 뒤 글\n둘째 줄");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(passage.locator("u")).toHaveText("가상 붙인 밑줄");
  await expect(passage.locator("b")).toHaveText("둘째 줄");
  await expect(passage.locator("img, script, [style]")).toHaveCount(0);
  await shot(page, "rich_edit_1440");
  await q.getByTestId("diag-q-save").click();
  await expect(q).toHaveCount(0);
  // 목록: 질문이 서식째 보임
  const row = page.getByTestId("diag-q-rich").first();
  await expect(row.locator("u")).toHaveText("질문");
  await expect(row.locator("b")).toContainText("듣기");
  // 서버에 저장된 글: 허용 태그만
  const one = (await apiCall(request, "bankQuestions", { paper_id: S.p.pid }, S.T.owner, WS)).questions.find((x: J) => x.id === S.p.q[0]);
  expect(one.title_html).toMatch(/<u>질문<\/u>/);
  expect(one.title_html).toContain("※");
  expect(one.passage_html).toBe("<u>가상 붙인 밑줄</u> 뒤 글<br><b>둘째 줄</b>");
  expect(await xssRan(page)).toBeNull();
  expect(S.alerted ?? null).toBeNull();
});

test("① 서식: 응시 화면에 밑줄·굵게가 그대로 · DB 에 바로 넣은 위험한 글은 실행되지 않고 허용 태그만 보임", async ({ page, request }) => {
  watchXss(page);
  // 둘째 문항은 옮겨 온 자료처럼 DB 에 바로(저장 거름을 지나지 않음)
  sql(`update bank.questions set title_html = '다음 중 <u onclick="window.__xss=3">밑줄 친</u> 낱말<img src=x onerror="window.__xss=1"><script>window.__xss=2</script><svg onload="window.__xss=4"></svg>',
    choices = '["<b>가상 가</b>", "<a href=\\"javascript:window.__xss=5\\">가상 나</a>", "가상 다", "<i>가상 라</i>"]'::jsonb where id = ${S.p.q[1]}`);
  const c = await diagIssue(request, S.T.de, S.p.pid, "가상서식생");
  await prepare(page);
  await page.goto("/?diag=1");
  await page.getByLabel("입장 코드", { exact: true }).fill(c.code);
  await page.getByLabel("이름", { exact: true }).fill("가상서식생");
  await page.getByRole("button", { name: "입장" }).click();
  await page.getByRole("button", { name: "시험 시작" }).click();
  const ask = page.locator(".dx-ask");
  await expect(ask.locator("u")).toHaveText("질문");
  await expect(ask.locator("b")).toContainText("듣기");
  await expect(page.locator(".dx-pass u")).toHaveText("가상 붙인 밑줄");
  await page.getByRole("button", { name: "다음 ▶" }).click();
  await expect(ask).toContainText("다음 중 밑줄 친 낱말");
  await expect(ask.locator("u")).toHaveText("밑줄 친");
  await expect(page.locator(".dx-q img, .dx-q script, .dx-q svg, .dx-q a, .dx-q [onclick]")).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: /가상 가/ }).locator("xpath=..").locator("b")).toHaveText("가상 가");
  await page.getByRole("checkbox", { name: /가상 나/ }).check();
  await ask.locator("u").click();
  await shot(page, "rich_exam_1440");
  expect(await xssRan(page)).toBeNull();
  expect(S.alerted ?? null).toBeNull();
});

test("③ 붙여 넣어 추가: 글을 붙이면 문항·보기·정답·묶음으로 나뉘어 보이고 · 끈 문항은 빼고 한꺼번에 더함", async ({ page, request }) => {
  const pid = (await diagPaper(request, S.T.owner, "가상 붙여 넣기 시험지", 30)).pid;
  await openAs(page, "owner@test.kr", url("questions", pid));
  await page.getByTestId("diag-paste-new").click();
  const d = dlg(page, "붙여 넣어 한꺼번에 추가");
  await d.getByTestId("diag-paste-text").fill([
    "[5~6] 다음 가상 글을 읽고 물음에 답하시오.",
    "가상 묶음 지문 한 줄",
    "5. 가상 글의 주제는?",
    "① 가상 가 ② 가상 나 ③ 가상 다",
    "정답: ②",
    "6. 가상 글에서 빠진 낱말을 쓰세요.",
    "정답: apple",
    "7. 뺄 가상 문항?",
    "① 가 ② 나",
    "8. 가상 대화를 읽고 물음에 답하세요.",
    "Answer: He is at home.",
  ].join("\n"));
  const qs = d.getByTestId("diag-paste-q");
  await expect(qs).toHaveCount(4);
  // 정답으로 읽은 줄은 원문째 보이고 · [정답 줄 아님]이면 그 줄이 지문으로 돌아감(검수 Rv279 중간 2)
  await expect(qs.nth(1).getByTestId("diag-paste-ansline")).toHaveText("정답으로 읽은 줄: “정답: apple”");
  await expect(qs.nth(3).getByTestId("diag-paste-ansline")).toContainText("Answer: He is at home.");
  await qs.nth(3).getByTestId("diag-paste-notans").click();
  await expect(qs.nth(3).getByTestId("diag-paste-ansline")).toHaveCount(0);
  await expect(qs.nth(3)).toContainText("정답: 없음");
  await expect(qs.nth(3).locator(".bk-pt.note")).toHaveText("Answer: He is at home.");
  await d.getByLabel("8번 넣기").uncheck();
  await expect(qs.nth(0)).toContainText("객관형");
  await expect(qs.nth(0)).toContainText("묶음 1");
  await expect(qs.nth(0).locator("li.ok")).toContainText("가상 나");
  await expect(qs.nth(1)).toContainText("주관형");
  await expect(qs.nth(1)).toContainText("정답: apple");
  await d.getByLabel("7번 넣기").uncheck();
  await shot(page, "paste_1440");
  await d.getByTestId("diag-paste-save").click();
  await expect(d).toHaveCount(0);
  const r = await apiCall(request, "bankQuestions", { paper_id: pid }, S.T.owner, WS);
  const added = r.questions.slice(-2);
  expect(added.map((q: J) => [q.qtype, q.title_html, q.answer])).toEqual([["객관형", "가상 글의 주제는?", "2"], ["주관형", "가상 글에서 빠진 낱말을 쓰세요.", "apple"]]);
  expect(r.questions.some((q: J) => q.title_html.includes("뺄 가상"))).toBe(false);
  const b = r.bundles.find((x: J) => x.title.includes("다음 가상 글"));
  expect(b.body_html).toBe("가상 묶음 지문 한 줄");
  expect(added.every((q: J) => q.bundle_id === b.id)).toBe(true);
});

test("④ 문항 보조 AI: 제안만 보이고 칸은 그대로 → [넣기]를 눌러야 바뀜 → [저장]해야 저장", async ({ page, request }) => {
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  for (const [k, t] of [["q_analyze", "<<QA>>"], ["q_choices", "<<QC>>"], ["q_model", "<<QM>>"], ["q_refine", "<<QR>> difficulty wrong answer text"]]) {
    sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ('${WS}', 'diag', '${k}', 1, '${t}', 'owner@test.kr') on conflict do nothing`);
  }
  await openAs(page, "owner@test.kr", url("questions", S.p.pid));
  await page.getByTestId("diag-questions").locator("tr", { hasText: "가상 듣기 질문" }).getByRole("button", { name: "고치기" }).click();
  const q = dlg(page, "1번 문항 고치기");
  await q.getByTestId("diag-ai-q_analyze").click();
  const res = q.getByTestId("diag-ai-result");
  await expect(res).toContainText("상");
  await expect(q.getByLabel("난이도")).toHaveValue("중");
  await res.getByRole("button", { name: "넣기" }).first().click();
  await expect(q.getByLabel("난이도")).toHaveValue("상");
  await q.getByTestId("diag-ai-q_choices").click();
  await expect(res).toContainText("가상 AI 오답 2");
  await expect(q.getByTestId("diag-q-choice-1")).not.toContainText("가상 AI");
  await q.getByTestId("diag-ai-put").click();
  await dlg(page, "보기 바꾸기").getByRole("button", { name: "바꾸기" }).click();
  await expect(q.getByTestId("diag-q-choice-4")).toContainText("가상 AI");
  await shot(page, "ai_help_1440");
  await q.getByTestId("diag-q-save").click();
  await dlg(page, "풀고 있는 시험지").getByRole("button", { name: "그래도 저장" }).click(); // 앞 시험의 가상서식생이 아직 풀고 있음
  await expect(q).toHaveCount(0);
  const one = (await apiCall(request, "bankQuestions", { paper_id: S.p.pid }, S.T.owner, WS)).questions.find((x: J) => x.id === S.p.q[0]);
  expect(one.difficulty).toBe("상");
  expect(one.choices).toHaveLength(4);
  expect(one.choices[Number(one.answer) - 1]).toBe("가상 AI 정답");
  // 주관식으로 바꾸면 모범답안 제안 — 결과 제목이 "모범답안 제안 제안"으로 겹치지 않음(저장하지 않고 닫음)
  await page.getByTestId("diag-questions").locator("tr", { hasText: "가상 듣기 질문" }).getByRole("button", { name: "고치기" }).click();
  await q.getByLabel("유형", { exact: true }).selectOption("주관형");
  await q.getByTestId("diag-ai-q_model").click();
  await expect(res).toContainText("가상 AI 모범답안");
  await expect(res.locator("b").first()).toHaveText("모범답안 제안");
});

test("⑤ 세부영역·고유명사 설정 → 문항 창에서 세부영역 고르기 · 학생 화면 미리 보기·원문 대조 · 끌어서 순서 바꾸기", async ({ page, request }) => {
  const pid = (await diagPaper(request, S.T.owner, "가상 순서 시험지", 30)).pid; // 화면을 열기 전에(시험지 목록은 열 때 받음)
  await openAs(page, "owner@test.kr", `/#/${WS}/diag/settings?t=words`);
  await page.getByTestId("diag-subs-Reading").fill("가상 주제\n가상 요지");
  await page.getByTestId("diag-nouns").fill("Tom, 톰\nMina, 미나, 민아");
  await page.getByTestId("diag-words-save").click();
  // 저장이 끝나면 단추가 '저장'으로 돌아오고 꺼짐(바뀐 것 없음)
  await expect(page.getByTestId("diag-words-save")).toHaveText("저장");
  await expect(page.getByTestId("diag-words-save")).toBeDisabled();
  const cfg = (await apiCall(request, "bankConfigGet", {}, S.T.owner, WS)).config;
  expect(cfg.sub_types.Reading).toEqual(["가상 주제", "가상 요지"]);
  expect(cfg.proper_nouns).toEqual([["Tom", "톰"], ["Mina", "미나", "민아"]]);
  await shot(page, "words_1440");
  // 문항 창: 세부영역 목록 · 미리 보기 · 원문 대조
  await page.goto(url("questions", pid));
  await page.getByTestId("diag-questions").locator("tr", { hasText: "가상 독해 질문" }).getByRole("button", { name: "고치기" }).click();
  const q = dlg(page, "3번 문항 고치기");
  await expect(q.locator("#diag-subs option")).toHaveCount(2);
  await q.getByTestId("diag-q-sub").fill("가상 요지");
  await q.getByTestId("diag-side-preview").click();
  const pv = q.getByTestId("diag-preview");
  await expect(pv).toContainText("가상 독해 질문");
  await q.getByTestId("diag-q-title").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" 더함");
  await expect(pv).toContainText("가상 독해 질문 더함");
  await q.getByTestId("diag-side-source").click();
  await q.getByTestId("diag-source-text").fill("가상 원문 글");
  await expect(q.getByTestId("diag-source-copy")).toBeEnabled();
  await shot(page, "side_1440");
  await q.getByTestId("diag-q-save").click();
  await expect(q).toHaveCount(0);
  // 끌어서: 4번을 1번 자리에
  await page.getByLabel("4번 끌어서 옮기기").dragTo(page.getByTestId("diag-questions").locator("tr", { hasText: "가상 듣기 질문" }));
  await expect.poll(async () => (await apiCall(request, "bankQuestions", { paper_id: pid }, S.T.owner, WS)).questions.map((x: J) => x.title_html))
    .toEqual(["가상 작문 질문", "가상 듣기 질문", "가상 문법 질문", "가상 독해 질문 더함"]);
  const r = await apiCall(request, "bankQuestions", { paper_id: pid }, S.T.owner, WS);
  expect(r.questions.find((x: J) => x.title_html.includes("독해")).sub_type).toBe("가상 요지");
});

test("⑥ 문항 삭제 → 되살리기로 같은 자리 · 복사 창(구분 B·학생 기록) · 구분 잠금 · 학생 기록 비우기(이름 다시 적기) → 응시 기록의 묶음에서 되살리기 · 창을 겹쳐 열지 않음", async ({ page, request }) => {
  const stacked: string[] = [];
  page.on("console", (m) => { if (m.type() === "error" && m.text().includes("창 위에 보통 창")) stacked.push(m.text()); });
  const P = await diagPaper(request, S.T.owner, "가상 되살림 시험지", 30);
  await diagTake(request, S.T.de, P.pid, "가상응시생", { [P.q[0]]: "1" });
  await openAs(page, "owner@test.kr", url("questions", P.pid));
  // 2번 문항 삭제 → 머리의 [되살리기] → 2번 자리로
  await page.getByTestId("diag-questions").locator("tr", { hasText: "가상 문법 질문" }).getByRole("button", { name: "고치기" }).click();
  const qd = dlg(page, "2번 문항 고치기");
  await qd.getByRole("button", { name: "삭제", exact: true }).click();
  await page.getByRole("dialog", { name: "문항 삭제" }).getByRole("button", { name: "삭제", exact: true }).click();
  await expect.poll(async () => (await apiCall(request, "bankQuestions", { paper_id: P.pid }, S.T.owner, WS)).questions.length).toBe(3);
  await page.getByTestId("diag-q-trash").click();
  const tr = page.getByTestId("diag-trash");
  await expect(tr).toContainText("2번");
  await shot(page, "trash_1440");
  await tr.getByTestId("diag-trash-restore").first().click();
  await expect(tr).toContainText("되살릴 것이 없습니다");
  const qs = (await apiCall(request, "bankQuestions", { paper_id: P.pid }, S.T.owner, WS)).questions;
  expect(qs.map((x: J) => x.id)).toEqual(P.q);
  await page.keyboard.press("Escape");
  // 시험지 창: 구분 잠금 · 복사 창
  await page.goto(url("papers"));
  await page.getByTestId("diag-papers").getByRole("button", { name: "가상 되살림 시험지 설정", exact: true }).click();
  const pd = page.getByRole("dialog", { name: "시험지 고치기" });
  await expect(pd.getByTestId("diag-paper-class")).toBeDisabled();
  await pd.getByTestId("diag-paper-copy").click();
  const cd = page.getByRole("dialog", { name: "시험지 복사" });
  await expect(cd).toBeVisible();
  await expect(pd).toHaveCount(0); // 시험지 창을 닫고 복사 창을 연다(창 위에 보통 창을 겹치지 않음)
  await cd.getByTestId("diag-copy-name").fill("가상 되살림 복사본");
  await cd.getByTestId("diag-copy-class").selectOption("B");
  await cd.getByTestId("diag-copy-r").check();
  await shot(page, "copy_1440");
  await cd.getByTestId("diag-copy-go").click();
  await expect(cd).toHaveCount(0);
  const papers = (await apiCall(request, "bankPapers", {}, S.T.owner, WS)).rows as J[];
  const cp = papers.find((x) => x.name === "가상 되살림 복사본")!;
  expect([cp.classification, cp.q_count]).toEqual(["B", 4]);
  const att = (await apiCall(request, "diagAttempts", { paper_id: cp.id }, S.T.owner, WS)).rows as J[];
  expect(att.map((x) => x.taker_name)).toEqual(["가상응시생"]);
  // 학생 기록 비우기: 이름을 다시 적어야 단추가 켜짐
  await page.goto(url("papers"));
  await page.getByTestId("diag-papers").getByRole("button", { name: "가상 되살림 시험지 설정", exact: true }).click();
  // 쓰지 않은 코드가 남은 때의 경고 상자도 같이 본다(셈만 2개로 바꿔 받음): 윗글을 덮지 않아야 한다
  await page.route((u) => u.href === API, async (r) => {
    const b = JSON.parse(r.request().postData() ?? "{}");
    if (b.action !== "bankRecordsClear" || !b.dry) return r.fallback();
    const res = await r.fetch();
    await r.fulfill({ response: res, json: { ...await res.json(), live: 2 } });
  });
  await page.getByRole("dialog", { name: "시험지 고치기" }).getByTestId("diag-records-open").click();
  const rd = page.getByRole("dialog", { name: "학생 기록 비우기" });
  await expect(rd.getByTestId("diag-records-clear")).toContainText("1건");
  const [lead, warn] = [(await rd.locator(".diag-lead").boundingBox())!, (await rd.locator(".diag-err").boundingBox())!];
  expect(warn.y, "경고 상자가 윗글 아래에서 시작").toBeGreaterThanOrEqual(lead.y + lead.height);
  await expect(rd.getByTestId("diag-records-go")).toBeDisabled();
  await rd.getByTestId("diag-records-name").fill("가상 되살림 시험지");
  await shot(page, "records_1440");
  await rd.getByTestId("diag-records-go").click();
  await expect(rd).toHaveCount(0);
  expect(((await apiCall(request, "diagAttempts", { paper_id: P.pid }, S.T.owner, WS)).rows as J[]).length).toBe(0);
  // 비운 기록은 응시 기록 '삭제한 기록'에 묶음 한 줄(남은 1건) → 펼쳐 하나 되살리기 → 묶음이 닫힘(문제은행 되살리기 상자에서도)
  await page.goto(url("attempts", P.pid));
  await page.getByRole("button", { name: "삭제한 기록 보기" }).click();
  const bt = page.getByTestId("diag-att-batch");
  await expect(bt).toHaveCount(1);
  await expect(bt).toContainText("학생 기록 비우기");
  await expect(bt.getByTestId("diag-att-batch-left")).toHaveText("남은 1건 · 입장 코드 1개"); // 비우기 묶음은 아직 숨긴 입장 코드 수도(Rv282 6)
  await bt.getByTestId("diag-att-batch-open").click();
  await expect(bt.getByTestId("diag-att-batch-row")).toContainText("가상응시생");
  await shot(page, "attempts_batch_1440");
  await bt.getByTestId("diag-att-one-restore").click();
  await expect(page.getByTestId("diag-att-batch")).toHaveCount(0);
  expect(((await apiCall(request, "diagAttempts", { paper_id: P.pid }, S.T.owner, WS)).rows as J[]).length).toBe(1);
  await page.goto(url("papers"));
  await page.getByTestId("diag-papers").getByRole("button", { name: "가상 되살림 시험지 설정", exact: true }).click();
  await page.getByRole("dialog", { name: "시험지 고치기" }).getByTestId("diag-trash-open").click();
  await expect(page.getByRole("dialog", { name: "시험지 고치기" })).toHaveCount(0);
  await expect(page.getByTestId("diag-trash")).toContainText("되살릴 것이 없습니다");
  expect(stacked).toEqual([]);
});

/** 무음 WAV(초) — 듣기 소리 대신 */
function silentWav(sec: number): Buffer {
  const rate = 8000, n = rate * sec, b = Buffer.alloc(44 + n, 0x80);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write("data", 36); b.writeUInt32LE(n, 40);
  return b;
}

test("⑦ 응시 화면: 한 쪽 3문항·2열(이 PC 에 남음) · 복수정답은 정답 수만큼 · 듣기 미리 받기 · 창 닫기 경고 · 제출이 안 되면 답 파일 내려받기", async ({ page, request }) => {
  const P = await diagPaper(request, S.T.owner, "가상 응시 모양", 30);
  await diagAudio(request, S.T.owner, P.pid, P.q[0]);
  const c = await diagIssue(request, S.T.de, P.pid, "가상파일생");
  await prepare(page);
  await page.route((u) => u.href.includes("/storage/v1/object/sign/"), (r) => r.fulfill({ contentType: "audio/wav", headers: { "access-control-allow-origin": "*" }, body: silentWav(3) }));
  let cutSubmit = false;
  await page.route((u) => u.href === API, (r) => (cutSubmit && (r.request().postDataJSON() as J | null)?.action === "diagSubmit" ? r.abort("internetdisconnected") : r.fallback()));
  await page.goto("/?diag=1");
  await page.getByLabel("입장 코드", { exact: true }).fill(c.code);
  await page.getByLabel("이름", { exact: true }).fill("가상파일생");
  await page.getByRole("button", { name: "입장" }).click();
  const who = page.getByRole("region", { name: "응시자 확인" });
  await who.getByRole("button", { name: "소리 확인" }).click();
  await who.getByRole("checkbox", { name: "소리가 잘 들렸습니다" }).check({ timeout: 10_000 });
  await who.getByRole("button", { name: "시험 시작" }).click();
  // 쪽 모양
  await page.getByTestId("dx-size").selectOption("3");
  await expect(page.getByTestId("dx-q")).toHaveCount(3);
  await page.getByTestId("dx-cols").selectOption("2");
  await expect(page.locator(".dx-qs.c2").first()).toBeVisible();
  // 복수정답(2번 = 정답 둘): 둘을 고르면 남은 보기는 막힘
  const q2 = page.locator("#dx-q-" + P.q[1]);
  await expect(q2).toContainText("정답 2개를 고르세요.");
  await q2.getByRole("checkbox", { name: /가상 가/ }).check();
  await q2.getByRole("checkbox", { name: /가상 다/ }).check();
  await expect(q2.getByRole("checkbox", { name: /가상 나/ })).toBeDisabled();
  await expect(q2).toContainText("2 / 2");
  await shot(page, "exam_layout_1440");
  // 듣기: 미리 받은 소리(이 화면 안 주소)로 틂 — 횟수는 서버가 셈
  await page.waitForLoadState("networkidle");
  await page.locator(".dx-audio").getByRole("button", { name: "듣기" }).click();
  await expect(page.locator("audio.dx-player")).toHaveAttribute("src", /^blob:/);
  await expect(page.locator(".dx-audio")).toContainText("남은 듣기 1 / 2번");
  // 새로 고침 → 창 닫기 경고가 한 번 뜸(받으면 이어서 열림 — 쪽 모양 그대로)
  const kinds: string[] = [];
  page.on("dialog", (d) => { kinds.push(d.type()); void d.accept(); });
  await page.reload();
  expect(kinds).toEqual(["beforeunload"]);
  await expect(page.getByTestId("dx-size")).toHaveValue("3");
  await expect(page.getByTestId("dx-q")).toHaveCount(3);
  // 제출이 끊기면 [답 파일 내려받기]
  await page.getByLabel("3번 답").fill("가상 파일 답");
  cutSubmit = true;
  await page.locator(".dx-bar").getByRole("button", { name: "제출" }).click();
  const box = page.getByRole("dialog", { name: "제출할까요?" });
  await box.getByRole("button", { name: "제출" }).click();
  await expect(box.getByRole("alert")).toContainText("제출하지 못했습니다");
  const [dl] = await Promise.all([page.waitForEvent("download"), box.getByTestId("dx-download").click()]);
  expect(dl.suggestedFilename()).toMatch(/^가상파일생\(\d{4}-\d\d-\d\d\)\.txt$/);
  const text = readFileSync(await dl.path(), "utf8");
  expect(text).toContain("2번: ① ③");
  expect(text).toContain("3번: 가상 파일 답");
  expect(text).not.toContain("모범");
  // 다시 이어지면 제출됨(창 닫기 경고 없음)
  cutSubmit = false;
  await box.getByRole("button", { name: "제출" }).click();
  await expect(page.getByRole("button", { name: "다음 응시자" })).toBeVisible();
  expect(kinds).toEqual(["beforeunload"]);
});

test("⑧ 응시 화면 [그만두기]: 답을 저장하고 입장 화면으로 · 서버 세션은 닫혀 '그만둠'(선생님이 이어하기 코드)", async ({ page, request }) => {
  const P = await diagPaper(request, S.T.owner, "가상 그만두기", 30);
  const c = await diagIssue(request, S.T.de, P.pid, "가상그만생");
  await prepare(page);
  await page.goto("/?diag=1");
  await page.getByLabel("입장 코드", { exact: true }).fill(c.code);
  await page.getByLabel("이름", { exact: true }).fill("가상그만생");
  await page.getByRole("button", { name: "입장" }).click();
  await page.getByRole("button", { name: "시험 시작" }).click();
  await page.getByRole("radio", { name: /가상 둘/ }).check();
  await page.getByTestId("dx-quit").click();
  const box = page.getByRole("dialog", { name: "시험을 그만둘까요?" });
  await shot(page, "exam_quit_1440");
  await box.getByTestId("dx-quit-go").click();
  await expect(page.getByRole("region", { name: "입장 코드 입력" })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => /diag/i.test(k)))).toEqual([]);
  const row = ((await apiCall(request, "diagSessions", { paper_id: P.pid }, S.T.de, WS)).rows as J[]).find((r) => r.id === c.id)!;
  // 그만둠 표시: open + 코드 기한 = 시작 시각(응시 관리 '그만둠(이어하기 가능)') · 답은 저장됨
  expect([row.status, !!row.attempt_id, Date.parse(row.code_expires_at) <= Date.parse(row.started_at)]).toEqual(["open", true, true]);
});
