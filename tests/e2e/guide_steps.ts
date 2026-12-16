// 사용 안내 그림의 단계(web/src/shell/guide/content.ts 의 clip 이름마다 한 동작): 가상 자료 화면을 실제로 누른다.
//   guide.spec.ts 가 늘(CI) 끝까지 눌러 보고 — 단계의 단추가 화면에서 없어지면 실패 — GUIDE_CLIPS=1 이면 단계마다 영상으로 찍는다(npm run guide:clips).
//   단계 글의 [ ] 이름은 여기 다시 적지 않고 ui(clip) 로 글에서 꺼낸다(글과 동작이 따로 고쳐지지 않게, 검수 Rv164 ⑤). 글의 이름을 하나라도 안 쓰면 시험이 실패한다.
//   자료는 모두 가상: 학생 이름·시험 이름·센터·작업공간 이름(시험 DB 에서만 가명으로 바꿈). 실서버에는 아무것도 보내지 않는다.
import { execFileSync } from "node:child_process";
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { API, SIGN, WEB } from "./urls";
import { clipTasks, uiNames } from "../../web/src/shell/guide/content";

// deno-lint-ignore no-explicit-any
type J = any;
export const WS = "weiz";
export const OWNER = { email: "owner@test.kr", name: "가상 선생" };
export const C1 = "달빛(지역)", C2 = "물빛(지역)";
/** 응시자 4명 + 아직 안 넣은 2명(창·학생 넣기 단계에서 넣음) */
export const NAMES = ["한별", "새솔", "온유", "다온", "시우", "하람"];
export const S: { e1: number; e2: number; cA: number; cB: number; tA2: number; sess: number[] } = { e1: 0, e2: 0, cA: 0, cB: 0, tA2: 0, sess: [] };
/** 실전특강 가상 자료 이름: 과정 셋(갑 = 학기 둘·자료 있음, 을 = 학기 둘, 병 = 학기 없음), 갑 과정의 반 둘 */
export const K = { cA: "가상 과정 갑", cB: "가상 과정 을", cC: "가상 과정 병", k1: "가상 1반", k2: "가상 2반" } as const;
/** 권한마다 보이는 일을 보려는 가상 계정(모의고사 열람·입력 + 학생 열람 + 실전특강 수업 열람 · 평가 열람·입력) */
export const USERS = { viewer: "gd-vw@test.kr", editor: "gd-ed@test.kr" } as const;

const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

/** 가상 자료: 작업공간·센터 이름을 가명으로(그림에 실제 기관 이름이 찍히지 않게), 모의고사 시험 2개(1·2차), 학생 6명 중 4명 응시·점수 */
export async function seed(rq: APIRequestContext): Promise<void> {
  sql(`update core.workspaces set name = case id when 'weiz' then '작업공간 A' else '작업공간 B' end`);
  sql(`update org.centers set name = '센터 ' || sort where name not in ('${C1}', '${C2}')`);
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area in ('students', 'scores_mock', 'class', 'scores_weekly')`);
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(OWNER.email)}&name=${encodeURIComponent(OWNER.name)}`)).text();
  const tk = (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token as string;
  for (const [role, email] of Object.entries(USERS)) {
    const c = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
    await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: c } }); // 처음 로그인 = 계정 생김(승인 전)
    await call(rq, tk, "userSave", { email, status: "approved", memberships: [{ workspace_id: WS, area: "scores_mock", role }, { workspace_id: WS, area: "students", role: "viewer" },
      { workspace_id: WS, area: "class", role: "viewer" }, { workspace_id: WS, area: "scores_weekly", role }] });
  }
  const centers = (await call(rq, tk, "me")).centers as J[];
  const cid = (n: string) => centers.find((c) => c.name === n).id;
  const ids: string[] = [];
  for (const [i, n] of NAMES.entries()) ids.push((await call(rq, tk, "studentSave", { name: n, center_id: cid(i % 2 ? C2 : C1) })).id);
  for (const round of [1, 2]) {
    const id = (await call(rq, tk, "mockCreate", { school_year: 2028, round, title: `가상 ${round}차 모의고사` })).id as number;
    if (round === 1) S.e1 = id; else S.e2 = id;
    let g = await call(rq, tk, "mockGet", { id });
    const it = (a: [string, string, number][]) => a.map(([no, area, max]) => ({ id: null, no, area, max }));
    await call(rq, tk, "mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2028, round, title: g.exam.title, date: `2028-0${round + 2}-14`, conv: g.exam.conv, memo: "",
      areas: g.exam.areas, in_mock_total: true, class_session_id: null,
      items: { math: it([["1", "대수", 10], ["2", "기하", 10], ["3", "조합", 10], ["4", "대수", 10]]), sci: it([["1", "물리", 10], ["2", "화학", 10], ["3", "물리", 10]]) },
      cutoffs: [{ name: "가상 과학고", math: 30, sci: 20, grp: null }] });
    g = await call(rq, tk, "mockTakerAdd", { id, student_ids: ids.slice(0, 4) });
    for (const [k, t] of g.takers.entries()) await call(rq, tk, "mockTakerSave", { id, attempt_id: t.id, ver: t.ver, grade: k % 2 ? "중1" : "중2" });
    const cells = g.takers.flatMap((t: J) => { const k = ids.indexOf(t.student_id); return [...g.items.math, ...g.items.sci].map((x: J, j: number) => ({ attempt_id: t.id, item_id: x.id, value: Math.min(10, Math.max(0, 9 - k - (j % 3) + round)), from: null })); });
    await call(rq, tk, "mockPaste", { id, cells });
  }
  await seedClass(rq, tk, ids.slice(0, 4));
}

/** 실전특강 가상 자료(그림 c-*·b-cond): 날짜는 모두 지난 해 — 기본 학기·기본 회차가 오늘 날짜에 따라 바뀌지 않게(갑 과정 [2차]·마지막 회차).
 *  수강생은 모의고사 응시자 넷만(학생 넣기 창의 기본 목록이 바뀌지 않게): 1반 둘·2반 둘. 회차 셋 × 수학·과학, 반 둘이 같은 회차 */
async function seedClass(rq: APIRequestContext, tk: string, stu: string[]): Promise<void> {
  const setup = (kind: string, body: J) => call(rq, tk, "classSetup", { kind, ...body });
  for (const n of [K.cA, K.cB, K.cC]) await setup("course", { name: n });
  let m = await call(rq, tk, "classMeta");
  const course = (n: string) => m.courses.find((c: J) => c.name === n).id as number;
  S.cA = course(K.cA); S.cB = course(K.cB);
  for (const c of [S.cA, S.cB]) {
    const nm = c === S.cA ? "갑" : "을";
    await setup("term", { course_id: c, name: `[1차] 가상 ${nm}`, starts_on: "2025-03-01", ends_on: "2025-06-30" });
    await setup("term", { course_id: c, name: `[2차] 가상 ${nm}`, starts_on: "2025-08-01", ends_on: "2025-12-20" });
  }
  await setup("subject", { course_id: S.cA, name: "대수", category: "수학" });
  await setup("subject", { course_id: S.cA, name: "물리", category: "과학" });
  for (const n of [K.k1, K.k2]) await setup("class", { course_id: S.cA, name: n });
  m = await call(rq, tk, "classMeta");
  S.tA2 = m.terms.find((t: J) => t.course_id === S.cA && t.name.startsWith("[2차]")).id;
  const sub = (n: string) => m.subjects.find((x: J) => x.course_id === S.cA && x.name === n).id as number;
  const kls = [K.k1, K.k2].map((n) => m.classes.find((x: J) => x.course_id === S.cA && x.name === n).id as number);
  const math = sub("대수"), sci = sub("물리");
  await call(rq, tk, "rulesSave", { course_id: S.cA, weights: { att: 5, book: 5, beh: 5, act: 5, hw: 10, test: 20, mock: 50 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 },
    note_penalty: 2, alert: { drop: 15, gap: 20, rep: 2, days: 7 }, mock_default: { [math]: 40, [sci]: 30 } });
  for (const [i, id] of stu.entries()) {
    await call(rq, tk, "rosterAdd", { course_id: S.cA, student_ids: [id] });
    const r = (await call(rq, tk, "rosterList", { course_id: S.cA })).rows.find((x: J) => x.student_id === id);
    await call(rq, tk, "rosterSave", { course_id: S.cA, student_id: id, ver: r.ver, class_id: kls[i < 2 ? 0 : 1] });
  }
  S.sess = [];
  for (const [w, d] of ["2025-08-02", "2025-08-09", "2025-08-16"].entries()) {
    for (const [subject_id, day] of [[math, d], [sci, d.replace(/\d\d$/, (x) => String(Number(x) + 1).padStart(2, "0"))]] as const) {
      const r = await call(rq, tk, "sessionSave", { term_id: S.tA2, on_date: day, start_t: "10:00", end_t: "12:00", week_label: `${w + 1}주`, mock: true,
        cells: kls.map((class_id) => ({ class_id, subject_id, staff_id: null })) });
      const sid = r.sessions.find((x: J) => x.on_date === day).id as number;
      S.sess.push(sid);
      const max = subject_id === math ? 40 : 30;
      for (const [k, class_id] of kls.entries()) {
        const mine = stu.filter((_, i) => (i < 2 ? 0 : 1) === k);
        const paste = (field: string, f: (i: number) => unknown) => call(rq, tk, "recordsPaste", { session_id: sid, class_id, field, rows: mine.map((student_id, i) => ({ student_id, value: f(i + 2 * k) })) });
        await paste("mock", (i) => max - 4 * i - w);
        await paste("test", (i) => 92 - 7 * i + 2 * w);
        await paste("hw", (i) => "ABCD"[i]);
      }
    }
  }
}

/** 보이는 마우스(영상에 찍히게): 화살표가 마우스를 따라다니고 누르면 동그라미가 퍼진다. 창(맨 위 층)이 열려도 그 위에 보이게 popover 로 다시 올린다 */
export const CURSOR = `(() => {
  const put = () => {
    if (document.getElementById("gd-cursor")) return;
    const c = document.createElement("div");
    c.id = "gd-cursor"; c.setAttribute("popover", "manual"); c.setAttribute("aria-hidden", "true");
    c.style.cssText = "position:fixed;inset:auto;left:0;top:0;margin:0;padding:0;border:0;background:transparent;overflow:visible;pointer-events:none;width:26px;height:26px;transform:translate(-100px,-100px)";
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 26 26"><path d="M3 2l17 10-7.5 1.6L9 21z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg><i style="position:absolute;left:-13px;top:-13px;width:26px;height:26px;border-radius:50%;border:3px solid #f2b632;opacity:0"></i>';
    document.body.appendChild(c);
    const raise = () => { try { if (c.matches(":popover-open")) c.hidePopover(); c.showPopover(); } catch {} };
    raise();
    new MutationObserver(raise).observe(document.body, { childList: true });
    addEventListener("mousemove", (e) => { c.style.transform = "translate(" + e.clientX + "px," + e.clientY + "px)"; }, true);
    addEventListener("mousedown", () => { c.querySelector("i").animate([{ opacity: 1, transform: "scale(.4)" }, { opacity: 0, transform: "scale(1.6)" }], { duration: 450 }); }, true);
  };
  if (document.body) put(); else addEventListener("DOMContentLoaded", put);
})();`;

const TEXT = new Map(clipTasks().flatMap((t) => t.steps.flatMap((s) => (s.clip ? [[s.clip, s.text] as const] : []))));
/** 그 단계 글의 n 번째 [ ] 이름('N' 은 수 자리 → num). 쓴 것을 적어 두어 안 쓴 이름이 있으면 시험이 잡는다 */
const used = new Map<string, Set<number>>();
export function ui(clip: string, n = 0, num?: number): string {
  const name = uiNames(TEXT.get(clip) ?? "")[n];
  if (!name) throw new Error(`${clip}: 글에 ${n + 1}번째 [ ] 이름이 없음`);
  used.set(clip, (used.get(clip) ?? new Set()).add(n));
  return num === undefined ? name : name.replace(/\bN\b|N(?=명)/, String(num));
}
/** 글의 [ ] 이름 가운데 동작이 쓰지 않은 것(단계별) */
export const unusedUi = (): string[] => [...TEXT].flatMap(([clip, text]) => uiNames(text).flatMap((nm, i) => (used.get(clip)?.has(i) ? [] : [`${clip}: [${nm}]`])));

let pace = 1; // 찍을 때 1(사람 눈에 보이는 빠르기), 시험만 돌릴 때 0(기다리지 않음)
export const setPace = (p: number) => { pace = p; };
const rest = (page: Page, ms: number) => (pace ? page.waitForTimeout(ms) : Promise.resolve());
const at: { x: number; y: number } = { x: 640, y: 400 };
/** 마우스를 그 칸 가운데로 천천히 옮긴다(없으면 실패 — 단계의 단추가 화면에서 사라짐) */
async function point(page: Page, el: Locator): Promise<void> {
  await expect(el, "사용 안내 단계의 화면 요소").toBeVisible({ timeout: 10_000 });
  await el.scrollIntoViewIfNeeded();
  const b = (await el.boundingBox())!;
  const x = b.x + Math.min(b.width / 2, 40), y = b.y + b.height / 2;
  await page.mouse.move(x, y, { steps: pace ? 18 : 1 });
  at.x = x; at.y = y;
  await rest(page, 250);
}
async function click(page: Page, el: Locator): Promise<void> { await point(page, el); await el.click(); await rest(page, 700); }
async function type(page: Page, el: Locator, text: string): Promise<void> { await click(page, el); await el.pressSequentially(text, { delay: pace ? 130 : 0 }); await rest(page, 500); }
async function choose(page: Page, el: Locator, value: string): Promise<void> { await point(page, el); await el.selectOption(value); await rest(page, 900); }

const top = (page: Page, name: string) => page.locator("header.top nav.menu").getByRole("link", { name, exact: true });
const side = (page: Page, name: string) => page.locator("aside.side").getByRole("link", { name, exact: true });
const dlg = (page: Page) => page.locator("dialog[open]").last();
/** 실전특강 왼쪽 위 칸(과정·학기) */
const mtop = (page: Page) => page.locator("aside.side .s1.mtop");
/** 서버 자료를 받아 그리기를 기다릴 때(시작 화면 go() 와 같은 15초) */
const LOAD = { timeout: 15_000 };
/** 학생 넣기 창: 기본 목록(영재학교·과학고·실전특강)에 없는 가상 학생은 이름으로 찾아 고른다 */
async function findPick(p: Page, name: string, clip?: string): Promise<void> {
  await type(p, dlg(p).getByLabel(clip ? ui(clip, 0) : "이름 찾기", { exact: true }), name);
  await click(p, dlg(p).getByRole("button", { name: clip ? ui(clip, 1) : "찾기", exact: true }));
  await click(p, dlg(p).locator("label.item", { hasText: name }).locator("input"));
}
const mockUrl = (id: number, screen: string, q = "") => `/#/${WS}/mock/${id}/${screen}${q}`;

export interface Task { id: string; prep: (page: Page) => Promise<void>; steps: Record<string, (page: Page) => Promise<void>> }
/** 일마다 시작 화면(prep, 찍지 않음) + 단계(clip 이름 → 동작). 차례대로 돈다(앞 일이 넣은 응시자·바뀐 내역을 뒤 일이 씀) */
export const TASKS: Task[] = [
  { id: "g-menu", prep: (p) => go(p, `/#/${WS}/home`), steps: {
    "g-menu-1": (p) => click(p, top(p, ui("g-menu-1"))),
    "g-menu-2": (p) => click(p, side(p, ui("g-menu-2"))),
    "g-menu-3": async (p) => { await click(p, p.getByRole("button", { name: ui("g-menu-3", 0) })); await click(p, p.getByRole("button", { name: ui("g-menu-3", 1) })); },
  } },
  { id: "g-cond", prep: (p) => go(p, mockUrl(S.e2, "total")), steps: {
    "g-cond-1": (p) => choose(p, p.getByLabel(ui("g-cond-1"), { exact: true }), String(S.e1)),
    "g-cond-2": (p) => choose(p, p.getByLabel(ui("g-cond-2"), { exact: true }), C1),
    "g-cond-3": (p) => click(p, side(p, ui("g-cond-3"))),
  } },
  { id: "g-student", prep: async (p) => { await go(p, mockUrl(S.e2, "input")); await p.getByLabel("센터", { exact: true }).selectOption(""); }, steps: {
    "g-stu-1": (p) => click(p, top(p, ui("g-stu-1"))),
    "g-stu-2": (p) => type(p, p.getByLabel(ui("g-stu-2"), { exact: true }), NAMES[1]),
    "g-stu-3": (p) => click(p, p.locator(".main table tbody tr", { hasText: NAMES[1] }).first()),
  } },
  { id: "g-dialog", prep: (p) => go(p, mockUrl(S.e2, "input")), steps: {
    "g-dlg-1": (p) => click(p, p.getByRole("button", { name: ui("g-dlg-1") })),
    "g-dlg-2": (p) => findPick(p, NAMES[4], "g-dlg-2"),
    "g-dlg-3": async (p) => {
      await point(p, dlg(p).getByRole("button", { name: "닫기", exact: true }).last()); await p.keyboard.press("Escape"); await rest(p, 900);
      await click(p, dlg(p).getByRole("button", { name: ui("g-dlg-3"), exact: true }));
      await expect(dlg(p).getByRole("button", { name: "1명 넣기" })).toBeVisible();
    },
    "g-dlg-4": async (p) => { await click(p, dlg(p).getByRole("button", { name: ui("g-dlg-4", 0, 1) })); await expect(p.locator("dialog[open]")).toHaveCount(0); },
  } },
  { id: "m-open", prep: (p) => go(p, `/#/${WS}/home`), steps: {
    "m-open-1": (p) => click(p, top(p, ui("m-open-1"))),
    "m-open-2": (p) => choose(p, p.getByLabel(ui("m-open-2"), { exact: true }), String(S.e1)),
    "m-open-3": async (p) => { await click(p, side(p, ui("m-open-3", 0))); await click(p, p.locator(".main table tbody tr", { hasText: "가상 2차" }).getByRole("button", { name: ui("m-open-3", 1) })); },
  } },
  { id: "m-score", prep: (p) => go(p, mockUrl(S.e2, "input")), steps: {
    "m-score-1": (p) => click(p, p.getByRole("button", { name: ui("m-score-1") })),
    "m-score-2": async (p) => { await findPick(p, NAMES[5]); await click(p, dlg(p).getByRole("button", { name: ui("m-score-2", 0, 1) })); await expect(p.locator("dialog[open]")).toHaveCount(0); },
    "m-score-3": async (p) => {
      for (const [n, v] of [["1", "8"], ["2", "7"], ["3", "10"]]) { await type(p, p.getByLabel(`${NAMES[5]} 수학 ${n}번`, { exact: true }), v); await p.keyboard.press("Tab"); await rest(p, 300); }
      await expect(p.locator(".hsave")).toContainText("저장");
    },
    "m-score-4": async (p) => {
      const cell = p.getByLabel(`${NAMES[5]} 수학 4번`, { exact: true });
      await type(p, cell, "12");
      await expect(cell.locator("xpath=..")).toHaveClass(/over/);
      await rest(p, 700);
      await cell.fill(""); await cell.pressSequentially("0", { delay: pace ? 130 : 0 }); await p.keyboard.press("Tab"); await rest(p, 900);
    },
  } },
  { id: "m-undo", prep: (p) => go(p, mockUrl(S.e2, "input")), steps: {
    "m-undo-1": (p) => click(p, p.getByRole("button", { name: ui("m-undo-1") })),
    "m-undo-2": async (p) => { const rows = dlg(p).locator("table tbody tr"); await expect(rows.first()).toBeVisible(); await point(p, rows.nth(0)); await point(p, rows.nth(1)); await rest(p, 600); },
    "m-undo-3": async (p) => { await click(p, dlg(p).locator("table tbody tr").first().getByRole("button", { name: ui("m-undo-3") })); await click(p, dlg(p).getByRole("button", { name: ui("m-undo-3"), exact: true })); },
  } },
  // 실전특강(가상 과정 갑·을·병). 넓은 폭(1280)에서 과정·학기는 왼쪽 위 칸, 1024 에서는 조건 줄 맨 앞(#183)
  { id: "c-pick", prep: (p) => go(p, `/#/${WS}/home`), steps: {
    "c-pick-1": async (p) => { await click(p, top(p, ui("c-pick-1"))); await expect(mtop(p).getByLabel("과정", { exact: true })).toBeVisible(LOAD); },
    "c-pick-2": async (p) => { await choose(p, mtop(p).getByLabel(ui("c-pick-2"), { exact: true }), String(S.cB)); await expect(mtop(p).getByRole("button", { name: "[2차]", exact: true })).toHaveAttribute("aria-pressed", "true", LOAD); },
    "c-pick-3": async (p) => {
      await click(p, mtop(p).getByRole("group", { name: ui("c-pick-3", 0), exact: true }).getByRole("button", { name: "[1차]", exact: true }));
      await click(p, side(p, ui("c-pick-3", 1)));
      await expect(mtop(p).getByRole("button", { name: "[1차]", exact: true })).toHaveAttribute("aria-pressed", "true", LOAD);
    },
    // 영상 크기가 정해져 있어 창 폭을 바꾸지 않고 접기 단추로 보인다(좁은 폭과 같은 자리 — #183 시험이 1024·768·390 을 봄)
    "c-pick-4": async (p) => {
      await click(p, p.getByRole("button", { name: ui("c-pick-4", 0), exact: true }));
      const c = p.locator(".head .cond");
      await point(p, c.getByLabel("과정", { exact: true })); await point(p, c.getByRole("group", { name: "학기", exact: true })); await rest(p, 500);
      await click(p, p.getByRole("button", { name: ui("c-pick-4", 1), exact: true }));
      await expect(mtop(p).getByLabel("과정", { exact: true })).toBeVisible();
    },
  } },
  { id: "c-input", prep: (p) => go(p, `/#/${WS}/class/${S.tA2}/summary`), steps: {
    "c-input-1": async (p) => { await click(p, side(p, ui("c-input-1"))); await expect(p.getByLabel(`${NAMES[0]} 출결`, { exact: true })).toBeVisible(LOAD); },
    "c-input-2": async (p) => {
      await choose(p, p.locator(".head .cond").getByLabel(ui("c-input-2", 0), { exact: true }), String(S.sess[2]));
      await click(p, p.getByRole("tablist", { name: ui("c-input-2", 1), exact: true }).getByRole("tab", { name: K.k2, exact: true }));
      await expect(p.getByLabel(`${NAMES[3]} 출결`, { exact: true })).toBeVisible(LOAD);
    },
    "c-input-3": async (p) => {
      await choose(p, p.getByLabel(`${NAMES[3]} 출결`, { exact: true }), "지각");
      await choose(p, p.getByLabel(`${NAMES[3]} 과제`, { exact: true }), "B");
      const t = p.getByLabel(`${NAMES[3]} 위클리테스트`, { exact: true });
      await click(p, t); await t.fill(""); await t.pressSequentially("88", { delay: pace ? 130 : 0 }); await p.keyboard.press("Enter"); await rest(p, 900);
      await expect(p.locator(".head .savest")).toHaveText("저장됨", { timeout: 15_000 }); // 서버가 답한 뒤에만 저장됨(보내는 동안은 저장 중…)
    },
    "c-input-4": async (p) => {
      await click(p, p.getByRole("button", { name: ui("c-input-4"), exact: true }));
      await point(p, dlg(p).getByLabel("붙여넣을 내용", { exact: true })); await rest(p, 600);
      await p.keyboard.press("Escape"); await expect(p.locator("dialog[open]")).toHaveCount(0); await rest(p, 500);
    },
  } },
  { id: "c-dash", prep: (p) => go(p, `/#/${WS}/class/${S.tA2}/summary`), steps: {
    "c-dash-1": async (p) => {
      await click(p, side(p, ui("c-dash-1", 0)));
      await click(p, p.getByRole("tablist", { name: ui("c-dash-1", 1), exact: true }).getByRole("tab", { name: K.k2, exact: true }));
      await expect(p.locator(".main table.ev tbody tr")).toHaveCount(2, LOAD);
    },
    "c-dash-2": async (p) => { const th = p.locator(".main table.ev th", { hasText: new RegExp(`^${ui("c-dash-2")}`) }); await click(p, th); await click(p, th); },
    "c-dash-3": async (p) => {
      await click(p, p.locator(".main table.ev tbody tr").first());
      const sh = p.locator("dialog.ev-sheet");
      await point(p, sh.locator(".mini4")); await rest(p, 600);
      await click(p, sh.getByRole("button", { name: ui("c-dash-3", 0) }));
      await click(p, sh.getByRole("button", { name: ui("c-dash-3", 1) }));
    },
  } },
  // 공통 글 b-cond 첫 단계(그림 하나): 메뉴 전체 고르기는 왼쪽 위 칸, 화면 조건(회차·반)은 조건 줄
  { id: "b-cond", prep: (p) => go(p, `/#/${WS}/class/c${S.cB}/summary`), steps: {
    "b-cond-1": async (p) => {
      await choose(p, mtop(p).getByLabel(ui("b-cond-1", 0), { exact: true }), String(S.cA));
      await point(p, mtop(p).getByRole("group", { name: ui("b-cond-1", 1), exact: true }));
      await click(p, side(p, "성적 입력"));
      await point(p, p.locator(".head .cond").getByLabel("회차", { exact: true }));
      await point(p, p.getByRole("tablist", { name: "반", exact: true }));
    },
  } },
];

/** 화면 뼈대 지문(검수 Rv164 ⑤, Cf164 L1·L2): 위 띠·왼쪽 목록·본문·열린 창에 보이는 단추·링크·입력 칸의 종류와 이름, 제목(h1~h3)·표 머리(th) 글자(처음 나온 차례, 겹치면 한 번).
 *  이름은 aria-label, 없으면 감싼 label 의 바로 아래 글자만(고르는 칸의 선택지 글자는 넣지 않음). 가상 자료 글자(학생·센터·작업공간·계정 이름)는 ＊ 로 바꿔 자료만 바뀌어서는 다르지 않게.
 *  그림을 찍을 때 단계마다 남기고(clips/prints.json), 늘(CI) 같은 단계 끝에서 다시 떠 비교한다 — 다르면 그림이 낡았다는 뜻(다시 찍어야 함).
 *  값(점수·날짜·표 제목의 소수 평균)·글 내용은 넣지 않는다(이름만). 그리는 중에 뜨지 않게 두 번 연달아 같을 때까지 기다린다 */
const DATA = [...NAMES, C1, C2, OWNER.name, "작업공간 A", "작업공간 B"];
export async function skeleton(page: Page): Promise<string[]> {
  const read = () => page.evaluate((data) => {
    const out: string[] = [];
    const clean = (t: string) => { let x = t.replace(/\s+/g, " ").trim(); for (const d of data) x = x.split(d).join("＊"); return x.replace(/센터 \d+/g, "＊"); };
    const add = (k: string) => { if (!out.includes(k)) out.push(k); };
    for (const root of document.querySelectorAll("header.top, aside.side, main.main, dialog[open]")) {
      for (const el of root.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [role=tab], h1, h2, h3, th")) {
        if (!el.checkVisibility()) continue;
        const tag = el.tagName.toLowerCase();
        if (/^(h[123]|th)$/.test(tag)) { const t = clean(el.textContent ?? ""); add(`${tag}:${/^\d+\.\d+$/.test(t) ? "＃" : t}`); continue; } // 소수 제목(평균 등)은 값이라 ＃
        const lb = (el as HTMLInputElement).labels?.[0];
        const lab = lb ? [...lb.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join("") : "";
        const field = tag === "input" || tag === "select" || tag === "textarea";
        const name = clean(el.getAttribute("aria-label") || lab.trim() || (field ? el.getAttribute("placeholder") ?? "" : el.textContent ?? ""));
        add(`${tag}${el.getAttribute("type") ? `[${el.getAttribute("type")}]` : ""}:${name}`);
      }
    }
    return out;
  }, DATA);
  // 불러오는 중에는 두 번 같아도 다 그려진 것이 아니다(학생 화면이 늦게 오면 본문 없이 같게 읽힘) — 먼저 다 불러오기를 기다린다
  await expect(page.locator("main.main .loading, dialog[open] .loading")).toHaveCount(0, { timeout: 15_000 });
  // 서버를 기다리는 동안 본문 자리는 aria-busy(공용 기다림 표시 net.ts, #161) — 앞 화면이 옅게 남아 있어도 다 받은 것이 아니다
  await expect(page.locator("main.main[aria-busy=true]")).toHaveCount(0, { timeout: 15_000 });
  let prev = await read();
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(250);
    const now = await read();
    if (JSON.stringify(now) === JSON.stringify(prev)) return now;
    prev = now;
  }
  return prev;
}

/** 시작 화면: 주소로 가서 그려질 때까지(불러오는 중이 없어질 때까지) */
async function go(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(page.locator(".main .loading")).toHaveCount(0, { timeout: 15_000 });
  await page.mouse.move(at.x, at.y);
}
