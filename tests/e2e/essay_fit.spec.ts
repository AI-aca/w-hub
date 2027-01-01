// 자소서 편집창 오른쪽 칸(학생 메모 + 피드백 · AI 도움받기 · 체크리스트 · 첨삭)이 창 높이 안에 들어오는가(원장님 지적 12-23: 1707×850 에서 아래가 잘리고 스크롤이 둘).
//   안내 띠(최종 제출) · 학교 탭 줄이 있을 때와 없을 때 · 학생 메모가 길 때와 빌 때 × 높이 897(원장님 노트북 크롬의 실제 보이는 높이) · 1000.
//   머리의 주된 단추 [저장하기]는 제목 줄에(둘째 줄로 내려가지 않음), 피드백 칸은 200px 이상. 오른쪽 칸 아래 끝이 창 안에 보이고, 본문 전체가 오른쪽 칸 때문에 굴러가지 않아야 한다.
//   같은 꼴(오른쪽 붙박이 칸): 면접 예상질문 학생 화면도 같이 본다. 자료는 모두 가상. 사진은 SHOTS_DIR 아래 essay_fit/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, token } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "serial" });
const WS = "weiz";
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/essay_fit`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const SCI = "가상맞춤과고", GIF = "가상맞춤영재";
const LONG = (w: string, n: number) => Array.from({ length: n }, (_, i) => `${w} ${i + 1}번째 줄입니다. 가상의 글을 길게 늘여 칸이 넘치게 합니다.`).join("\n");
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}.top .chip.wsname{font-size:0 !important}.top .chip.wsname::after{content:'작업공간 A';font-size:12px !important}" });
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  await maskWs(page);
  await page.mouse.move(1, 1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
/** 오른쪽 칸 아래 끝 · 본문 굴림 */
async function measure(page: Page, side: string) {
  return await page.evaluate((sel) => {
    const c = document.querySelector("main.main>.content") as HTMLElement, s = document.querySelector(sel) as HTMLElement;
    const cr = c.getBoundingClientRect(), sr = s.getBoundingClientRect();
    const pri = document.querySelector(".head .hrow .btn.pri")?.getBoundingClientRect(), ti = document.querySelector(".head .hrow>.title")?.getBoundingClientRect();
    const fb = document.querySelector(".ps-side .ps-fb")?.getBoundingClientRect();
    return { sideBottom: Math.round(sr.bottom), view: Math.round(cr.bottom), scroll: c.scrollHeight - c.clientHeight, sideH: Math.round(sr.height),
      priRow: pri && ti ? pri.top < ti.bottom && pri.bottom > ti.top : null, fbH: fb ? Math.round(fb.height) : null };
  }, side);
}

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}'`);
});

test("준비: 가상 학생 하나 · 과학고 · 영재학교 문항 · 긴 학생 메모 · 긴 피드백 · 긴 AI 결과", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const call = (a: string, b: J = {}) => apiCall(request, a, b, S.owner, WS);
  const me = await call("me");
  const c1 = (me.centers as J[]).find((c) => c.workspace_id === WS && c.name === "달빛(지역)").id;
  S.sid = (await call("studentSave", { name: "가상맞춤갑", center_id: c1, school_name: "가상맞춤중학교" })).id;
  await call("studentTrackSave", { student_id: S.sid, school_year: calYear + 2 });
  for (const sch of [SCI, GIF]) {
    await call("admEssaySchoolSave", { school_name: sch, school_year: null, include_spaces: true, questions: [
      { label: "가상 동기", content: "가상 지원 동기와 노력을 쓰세요.", limit_chars: 800, details: [] }] });
  }
  const rows = (await call("admList")).rows as J[];
  S.tid = rows.find((r) => r.student_id === S.sid).track_id;
  await call("admProfileSave", { track_id: S.tid, ver: 0, target_school: SCI });
  const g = await call("admEssayGet", { track_id: S.tid });
  await call("admEssaySave", { track_id: S.tid, base: g.base, items: [{ school: SCI, label: "가상 동기", content: "가상 학생이 쓴 짧은 첫 문단입니다." }] });
  sql(`update admission.profiles set student_memo = '${LONG("가상 학생 메모", 14)}' where track_id = ${S.tid}`);
  sql(`insert into admission.ai_results (track_id, kind, school_name, question_label, body, model) values (${S.tid}, 'help', '${SCI}', '가상 동기', '${"### 가상 AI 결과\n" + LONG("- 가상 조언", 30)}', 'test-model')`);
  const g2 = await call("admEssayGet", { track_id: S.tid });
  // 면접 예상질문 20개(가상) + 첫 질문의 긴 답
  const QS = Array.from({ length: 20 }, (_, i) => ({ qNum: String(i + 1), mainCategory: "가상 대분류", subCategory: `가상 중분류 ${i + 1}`, subTitle: `가상 소제목 ${i + 1}`,
    mainQuestion: `가상 면접 질문 ${i + 1} 입니다?`, intention: `가상 출제 의도 ${i + 1}`, tailQuestions: [`가상 꼬리 질문 ${i + 1}-1`, `가상 꼬리 질문 ${i + 1}-2`] }));
  sql(`insert into admission.interviews (track_id, kind, questions_json, base_version, model, created_by) values (${S.tid}, 'ps', '${JSON.stringify(QS)}'::jsonb, '자소서 최신버전', 'test-model', 'owner@test.kr')`);
  sql(`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${S.tid}, 'ps', '📝 Q1. [가상 대분류 - 가상 중분류 1] 가상 소제목 1', '${LONG("가상 학생 답", 25)}')`);
  await call("admEssaySave", { track_id: S.tid, base: g2.base, items: [], feedback: [{ school: SCI, label: "가상 동기", feedback: LONG("가상 피드백", 20), ver: 0 }] });
});

async function openEssay(page: Page, h: number) {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: h });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/${WS}/essay/${S.sid}/${S.tid}`);
  await expect(page.locator(".ps-side")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".loading")).toHaveCount(0);
}

const MEMO = LONG("가상 학생 메모", 14);
const CASES: { name: string; set: string }[] = [
  { name: "띠없음_탭없음", set: `update admission.profiles set essay_status = '작성중', gifted_school = '', student_memo = '${MEMO}' where track_id = ${"$T"}` },
  { name: "띠있음_탭있음", set: `update admission.profiles set essay_status = '최종제출', gifted_school = '${GIF}', student_memo = '${MEMO}' where track_id = ${"$T"}` },
  { name: "띠있음_탭있음_메모없음", set: `update admission.profiles set essay_status = '최종제출', gifted_school = '${GIF}', student_memo = '' where track_id = ${"$T"}` },
];
for (const cs of CASES) {
  for (const h of [897, 1000]) {
    test(`자소서 편집 오른쪽 칸 ${cs.name} 높이 ${h}: 아래 끝이 창 안 · 본문 굴림 없음`, async ({ page }) => {
      sql(cs.set.replace("$T", String(S.tid)));
      await openEssay(page, h);
      for (const tab of ["선생님 의견", "AI 의견 받기"]) {
        await page.getByRole("tablist", { name: "오른쪽 칸" }).getByRole("tab", { name: tab }).click();
        await page.waitForTimeout(400);
        const m = await measure(page, ".ps-side");
        await shot(page, `자소서_${cs.name}_${h}_${tab.replace(/\s/g, "")}`);
        expect.soft(m.sideBottom, `${tab}: 오른쪽 칸 아래 끝(${m.sideBottom}) ≤ 본문 아래(${m.view})`).toBeLessThanOrEqual(m.view);
        expect.soft(m.scroll, `${tab}: 본문 전체 굴림(오른쪽 칸 때문)`).toBeLessThanOrEqual(0);
        expect.soft(m.priRow, `${tab}: [저장하기]가 제목 줄에`).toBe(true);
        if (tab === "선생님 의견") expect.soft(m.fbH ?? 0, `피드백 칸 높이(${m.fbH})`).toBeGreaterThanOrEqual(200);
      }
    });
  }
}

// 옛 과학고 사이트 자소서 창(2027SCI index.html 625~)처럼 체크리스트를 보면서 의견을 쓴다: 폭 1200 부터 세 칸(1280 노트북 포함), 그보다 좁으면 오른쪽 탭
const CK = JSON.stringify({ exclusions: { found: false, detail: "" }, checklist: ["지원 동기가 드러나는지", "스스로 한 탐구 과정", "협력한 경험", "앞으로의 계획", "문항이 묻는 것에 답했는지", "맞춤법 · 띄어쓰기", "같은 말 되풀이"]
  .map((category, i) => ({ category, status: ["완료", "보완", "위기"][i % 3], feedback: "가상 확인: 이 항목에 해당하는 문장이 한 군데뿐입니다. 무엇을 왜 했는지 한두 문장을 더 쓰면 좋겠습니다." })) });
test("넓은 창(1707): 빠진 것 점검을 왼쪽에 두고 의견을 씀 · 1280 도 세 칸이 잘리지 않고 들어옴 · 1199 는 오른쪽 탭 · 폭을 바꿔도 쓰던 의견이 남음", async ({ page }) => {
  sql(`update admission.profiles set essay_status = '작성중', gifted_school = '', student_memo = '${MEMO}' where track_id = ${S.tid}`);
  sql(`insert into admission.ai_results (track_id, kind, school_name, question_label, body, model) values (${S.tid}, 'checklist', '${SCI}', '가상 동기', '${CK}', 'test-model')`);
  await openEssay(page, 897);
  const left = page.locator(".ps-chk"), tabs = page.getByRole("tablist", { name: "오른쪽 칸" }), fb = page.getByRole("textbox", { name: "문항별 선생님 의견" });
  await expect(left.locator(".ck-st")).toHaveCount(7);
  await expect(tabs.getByRole("tab")).toHaveText(["선생님 의견", "AI 의견 받기", "문장 표시"]);
  await fb.fill("가상 의견: 탐구 과정을 한 문장 더 쓰세요.");
  const box = async (s: string) => (await page.locator(s).boundingBox())!;
  const [a, b, c] = [await box(".ps-chk"), await box(".ps-main"), await box(".ps-side")];
  expect(a.x + a.width <= b.x && b.x + b.width <= c.x, "점검 · 쓰는 칸 · 의견 차례로 옆에").toBe(true);
  await expect(left).toBeVisible();
  const m = await measure(page, ".ps-chk");
  expect(m.sideBottom, "왼쪽 칸 아래 끝이 창 안").toBeLessThanOrEqual(m.view);
  expect(m.scroll, "본문 전체 굴림 없음").toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "옆으로 밀리지 않음").toBe(true);
  await shot(page, "자소서_세칸_1707");
  for (const w of [1280, 1200]) {
    await page.setViewportSize({ width: w, height: 800 });
    await expect(left.locator(".ck-st"), `${w}: 점검이 왼쪽에`).toHaveCount(7);
    await page.waitForTimeout(300);
    const s = await page.evaluate(() => {
      const c = document.querySelector("main.main>.content")!, low = c.getBoundingClientRect().bottom, r = [".ps-chk", ".ps-main", ".ps-side"].map((q) => document.querySelector(q)!.getBoundingClientRect());
      return { order: r[0]!.right <= r[1]!.left && r[1]!.right <= r[2]!.left, out: r.filter((x) => x.bottom > low).length, roll: c.scrollHeight - c.clientHeight, side: document.documentElement.scrollWidth - innerWidth,
        cut: [...document.querySelectorAll<HTMLElement>(".ps-grid *")].filter((e) => e.clientWidth && getComputedStyle(e).display !== "inline" && e.scrollWidth > e.clientWidth + 1).map((e) => `${e.tagName}.${e.className}`),
        tabs: new Set([...document.querySelectorAll(".ps-side [role=tab]")].map((e) => Math.round(e.getBoundingClientRect().top))).size };
    });
    expect(s, `${w}: 차례대로 옆에 · 아래 끝이 창 안 · 본문 굴림 없음 · 옆으로 밀리거나 잘린 것 없음 · 탭은 한 줄`).toEqual({ order: true, out: 0, roll: 0, side: 0, cut: [], tabs: 1 });
    await expect(fb, "쓰던 의견이 남음").toHaveValue("가상 의견: 탐구 과정을 한 문장 더 쓰세요.");
    await shot(page, `자소서_세칸_${w}`);
  }
  await page.setViewportSize({ width: 1199, height: 800 });
  await expect(left).toHaveCount(0);
  await expect(fb, "쓰던 의견이 남음").toHaveValue("가상 의견: 탐구 과정을 한 문장 더 쓰세요.");
  await tabs.getByRole("tab", { name: "빠진 것 점검" }).click();
  await expect(page.locator(".ps-side .ck-st")).toHaveCount(7);
  await shot(page, "자소서_두칸_1199_점검");
  await page.setViewportSize({ width: 1707, height: 897 });
  await expect(left.locator(".ck-st")).toHaveCount(7);
  await expect(page.locator(".ps-side .ck-st"), "같은 결과가 두 번 나오지 않음").toHaveCount(0);
  await expect(fb).toHaveValue("가상 의견: 탐구 과정을 한 문장 더 쓰세요.");
});

// 총괄 2027-01-01: 가운데 칸이 좁아지므로 긴 글(800자 가까이)과 작은 문항이 여럿인 문항에서도 쓰는 칸이 창 높이 안에 있고 아래가 비지 않는지. 작업공간 B 도 같이
/** 작업공간 B 의 점검 결과 꼴(범주 안에 항목) */
const CKB = JSON.stringify({ exclusions: { items: [] }, checklist: [["가상 지원 동기", ["학교를 고른 까닭", "관심이 생긴 때"]], ["가상 학습 과정", ["스스로 세운 계획", "어려움을 넘긴 방법", "배운 것을 쓴 일"]], ["가상 인성", ["함께 한 일", "느낀 점"]]]
  .flatMap(([category, its]) => (its as string[]).map((item, i) => ({ category, item, status: ["완료", "보완 필요"][i % 2], feedback: "가상 확인: 한두 문장을 더 쓰면 좋겠습니다." }))), summary: "가상 총평" });
const PART = "가상 학생은 물이 식는 빠르기를 재는 탐구를 하며 온도를 일정하게 맞추는 일이 가장 어렵다는 것을 알았습니다. 그래서 그릇의 크기와 물의 양을 똑같이 하고 다섯 번씩 되풀이해 재었습니다. ";
const BODY = (n: number) => PART.repeat(Math.ceil(n / PART.length)).slice(0, n).trim();
test("긴 자소서 · 작은 문항 넷: 1707 세 칸은 쓰는 칸이 창 안에서 굴러가고 아래가 비지 않음 · 1280 · 작업공간 B 1707", async ({ page, request }) => {
  const call = (a: string, b: J = {}, ws = WS) => apiCall(request, a, b, S.owner, ws);
  const names = ["탐구 동기", "탐구 과정", "협력한 경험", "배운 점"], ONE = "가상 한 글", MANY = "가상 작은 문항";
  const questions = [{ label: ONE, content: "가상 지원 동기와 노력을 쓰세요.", limit_chars: 800, details: [] },
    { label: MANY, content: "가상 탐구 경험을 아래 작은 문항에 맞춰 쓰세요.", limit_chars: 800, details: names.map((title) => ({ title, limit_chars: 200 })) }];
  const YS = "가상국제고";
  sql(`update core.workspace_areas set ready = true where workspace_id = 'yonsei' and area = 'admission'`);
  const yc = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "yonsei").id;
  const ysid = (await call("studentSave", { name: "가상국제갑", center_id: yc, school_name: "가상맞춤중학교" }, "yonsei")).id;
  await call("studentTrackSave", { student_id: ysid, school_year: calYear + 2 }, "yonsei");
  const ytid = ((await call("admList", {}, "yonsei")).rows as J[]).find((r) => r.student_id === ysid).track_id;
  const LONGS = "가상긴글과고";
  for (const [ws, school, sid, tid] of [[WS, LONGS, S.sid, S.tid], ["yonsei", YS, ysid, ytid]] as const) {
    await call("admEssaySchoolSave", { school_name: school, school_year: ws === WS ? null : "", include_spaces: true, questions }, ws);
    const { ver } = ((await call("admList", {}, ws)).rows as J[]).find((r) => r.track_id === tid)!;
    await call("admProfileSave", { track_id: tid, ver, target_school: school }, ws);
    sql(`update admission.profiles set gifted_school = '', student_memo = '가상 학생 메모 한 줄입니다.' where track_id = ${tid}`);
    const g = await call("admEssayGet", { track_id: tid }, ws);
    await call("admEssaySave", { track_id: tid, base: g.base, items: [{ school, label: ONE, content: BODY(790) }, { school, label: MANY, content: names.map(() => BODY(195)).join("[상세분할]") }] }, ws);
    for (const label of [ONE, MANY]) sql(`insert into admission.ai_results (track_id, kind, school_name, question_label, body, model) values (${tid}, 'checklist', '${school}', '${label}', '${ws === WS ? CK : CKB}', 'test-model')`);
    await prepare(page);
    await page.setViewportSize({ width: 1707, height: 897 });
    await page.goto("/");
    if (ws === WS) await loginAs(page, "owner@test.kr", "원장");
    await page.goto(`/#/${ws}/essay/${sid}/${tid}`);
    const q = page.getByLabel("문항", { exact: true }), cb = page.locator(".ps-main>.cb"), areas = page.locator(".ps-main .ps-body");
    await expect(q).toBeVisible({ timeout: 30_000 });
    const look = () => cb.evaluate((e) => {
      const view = document.querySelector("main.main>.content")!.getBoundingClientRect(), r = e.getBoundingClientRect(), chk = document.querySelector(".ps-chk")?.getBoundingClientRect(), side = document.querySelector(".ps-side")!.getBoundingClientRect();
      const ta = e.querySelector(".ps-body") as HTMLTextAreaElement, kids = [...e.children].map((x) => x.getBoundingClientRect().bottom);
      return { bottom: Math.round(r.bottom), view: Math.round(view.bottom), chk: chk ? Math.round(chk.bottom) : null, side: Math.round(side.bottom), blank: Math.round(r.bottom - Math.max(...kids)),
        taH: Math.round(ta.getBoundingClientRect().height), taRoll: ta.scrollHeight - ta.clientHeight, roll: e.scrollHeight - e.clientHeight, page: document.querySelector("main.main>.content")!.scrollHeight - document.querySelector("main.main>.content")!.clientHeight };
    });
    for (const [label, file] of [[ONE, "긴글"], [MANY, "작은문항"]]) {
      await q.selectOption({ label: `${school} · ${label}` });
      await expect(areas).toHaveCount(label === ONE ? 1 : 4);
      await expect(page.locator(".ps-chk .ck-st")).toHaveCount(7);
      await page.waitForTimeout(300);
      const m = await look();
      console.log(`[잰 값] ${ws} ${file} 1707 ${JSON.stringify(m)}`);
      expect(m.bottom, "쓰는 칸 아래 끝이 창 안").toBeLessThanOrEqual(m.view);
      expect(Math.abs(m.bottom - m.chk!), "왼쪽 칸과 아래가 나란함").toBeLessThanOrEqual(2);
      expect(Math.abs(m.bottom - m.side), "오른쪽 칸과 아래가 나란함").toBeLessThanOrEqual(2);
      expect(m.blank, "아래가 크게 비지 않음").toBeLessThanOrEqual(60);
      expect(m.page, "본문 전체 굴림 없음").toBeLessThanOrEqual(0);
      if (ws !== WS) { await shot(page, `작업공간B_${file}_1707`); continue; }
      await shot(page, `자소서_${file}_1707`);
      if (label === MANY) {
        await cb.evaluate((e) => { e.scrollTop = e.scrollHeight; });
        await expect(page.locator(".ps-main .ps-cnt").last(), "끝까지 굴리면 글자 수 줄까지 보임").toBeInViewport();
        await shot(page, `자소서_${file}_1707_끝까지`);
      }
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(page.locator(".ps-chk .ck-st")).toHaveCount(7);
      await shot(page, `자소서_${file}_1280`);
      const n = await look();
      console.log(`[잰 값] ${ws} ${file} 1280 ${JSON.stringify(n)}`);
      expect(n.bottom, "1280: 쓰는 칸 아래 끝이 창 안").toBeLessThanOrEqual(n.view);
      expect(n.page, "1280: 본문 전체 굴림 없음").toBeLessThanOrEqual(0);
      await page.setViewportSize({ width: 1707, height: 897 });
    }
  }
});

for (const h of [897, 1000]) {
  test(`면접 예상질문(질문 20개 · 긴 답) 높이 ${h}: 질문 목록 · 고른 질문 칸 아래 끝이 창 안`, async ({ page }) => {
    sql(`update admission.profiles set essay_status = '작성중', gifted_school = '' where track_id = ${S.tid}`);
    await prepare(page);
    await page.setViewportSize({ width: 1707, height: h });
    await page.goto("/");
    await loginAs(page, "owner@test.kr", "원장");
    await page.goto(`/#/${WS}/interview/${S.sid}/${S.tid}`);
    await expect(page.locator(".iq-grid")).toBeVisible({ timeout: 30_000 });
    await page.locator(".iq-item").first().click();
    await expect(page.locator(".iq-detail")).toBeVisible();
    await page.waitForTimeout(500);
    const m = await page.evaluate(() => {
      const c = document.querySelector("main.main>.content") as HTMLElement, cb = c.getBoundingClientRect().bottom;
      const b = (sel: string) => Math.round((document.querySelector(sel) as HTMLElement | null)?.getBoundingClientRect().bottom ?? -1);
      return { view: Math.round(cb), list: b(".iq-list"), detail: b(".iq-detail"), notes: b(".iq-notes"), scroll: c.scrollHeight - c.clientHeight };
    });
    await shot(page, `면접_${h}`);
    for (const k of ["list", "detail", "notes"] as const) expect.soft(m[k], `${k} 아래 끝(${m[k]}) ≤ 본문 아래(${m.view})`).toBeLessThanOrEqual(m.view);
    expect.soft(m.scroll, "본문 전체 굴림").toBeLessThanOrEqual(0);
  });
}
