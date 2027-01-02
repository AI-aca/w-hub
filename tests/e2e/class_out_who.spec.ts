// 실전특강에서 밖으로 나가는 것에 학생을 고친 뒤의 학교 · 이름 구별 글 · 연락처, 이름을 바꾼 반이 들어 있는지(틀393 · 395 · 402): 반별 성적 · 여러 반 석차의 엑셀, 관리 대상의 처리할 것 복사, 학생 리포트 PDF 파일 이름, 보낸 날 적기의 번호 복사 · 글 복사.
//   두 길: 학생 메뉴에 다녀오는 사이 고침 · 화면을 열어 둔 사이 다른 분이 고침. 새로 받지 못하면 나가지 않고 알린다. 자료는 모두 가상.
import { readFileSync } from "node:fs";
import { expect as base, test, type APIRequestContext, type Page } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const expect = base.configure({ timeout: 20_000 }), OWNER = "owner@test.kr", S: J = {}, shot = shooter("class_out_who");
const [A, B] = ["가상나감갑", "가상나감을"], OLD = "가상갑중", NEW = "가상을중", C = "가상나감정", TEL = ["010-0000-1111", "010-0000-2222"];
let rq: APIRequestContext;
const call = (a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000, permissions: ["clipboard-read", "clipboard-write"] });

const edit = async (i: number, v: J) => { await call("studentSave", { ...(await call("studentGet", { id: S.stu[i] })).student, ...v }); };
/** 반 이름 바꾸기(설정) */
const rename = async (value: string) => { const from = ((await call("classMeta")).classes as J[]).find((c) => c.id === S.cls)!.name; if (from !== value) await call("setupCell", { kind: "class", id: S.cls, field: "name", value, from }); };
const CLS = "가상가반", CLS2 = "가상새반";
/** 처음: 이름이 다른 두 학생, 학교는 둘 다 OLD */
const first = async () => { await rename(CLS); await edit(1, { name: B, name_no: 0, school_name: OLD }); await edit(0, { name: A, name_no: 0, school_name: OLD, parent_phone: TEL[0] }); };
/** 다른 분이 고침: 갑의 학교가 바뀌고, 을이 갑과 같은 이름 · 같은 학교가 되어 번호로 가르게 됨 */
const change = async () => { await edit(0, { school_name: NEW }); await edit(1, { name: A, name_no: 2, school_name: NEW }); };

/** 새 학생 하나를 그 반에 넣고 1주차 기록을 적음 */
const join = async (name: string, class_id: number, on_date: string) => {
  const id = (await call("studentSave", { name, school_name: OLD })).id; await call("rosterAdd", { course_id: S.course, student_ids: [id] });
  await call("rosterSave", { course_id: S.course, term_id: S.t, student_id: id, field: "class_id", value: class_id });
  const x = await call("sessionSave", { term_id: S.t, on_date, start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id, subject_id: S.sub, staff_id: null, note: "" }] });
  for (const [field, value] of [["att", "출석"], ["hw", "B"]]) await call("recordsPaste", { session_id: (x.sessions as J[]).find((y) => y.on_date === on_date)!.id, class_id, field, rows: [{ student_id: id, value }] });
};
/** 갑의 안내 문구를 다른 분이 고침(null = 처음 글) */
const put = async (value: string | null) => { const x = ((await call("reportExtra", { term_id: S.t, k: 1 })).sends as J[]).find((s) => s.student_id === S.stu[0]); if ((x?.guide ?? null) !== value) await call("sendSave", { term_id: S.t, student_id: S.stu[0], kind: "report", k: 1, field: "guide", value, from: x?.guide ?? null }); };

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000); resetDb(); rq = await playwright.request.newContext();
  S.owner = await token(rq, OWNER, "가상원장");
  await call("classSetup", { kind: "course", name: "가상 나감과정" }); const course_id = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id, name: "1차", starts_on: "2026-03-01", ends_on: "2026-03-31" });
  await call("classSetup", { kind: "subject", course_id, name: "대수", category: "수학" });
  for (const name of [CLS, "가상빈반", "가상두반"]) await call("classSetup", { kind: "class", course_id, name });
  const m = await call("classMeta"); S.course = course_id; S.sub = m.subjects[0].id; S.t = m.terms[0].id; [S.cls, S.empty, S.two] = [CLS, "가상빈반", "가상두반"].map((n) => (m.classes as J[]).find((c) => c.name === n)!.id); S.stu = [];
  for (const name of [A, B]) {
    const s = await call("studentSave", { name, school_name: OLD }); S.stu.push(s.id);
    await call("rosterAdd", { course_id, student_ids: [s.id] });
    await call("rosterSave", { course_id, term_id: S.t, student_id: s.id, field: "class_id", value: S.cls });
  }
  for (const [on_date, week_label] of [["2026-03-07", "1주차"], ["2026-03-14", "2주차"]]) {
    const x = await call("sessionSave", { term_id: S.t, on_date, start_t: "10:00", end_t: "12:00", week_label, cells: [{ class_id: S.cls, subject_id: m.subjects[0].id, staff_id: null, note: "" }] });
    const session_id = (x.sessions as J[]).find((y) => y.on_date === on_date)!.id;
    for (const [field, a, b] of [["att", "출석", "출석"], ["hw", "D", "A"]]) await call("recordsPaste", { session_id, class_id: S.cls, field, rows: [{ student_id: S.stu[0], value: a }, { student_id: S.stu[1], value: b }] });
  }
  await join(C, S.two, "2026-03-09"); // 학생이 든 반이 둘이어야 [리포트 전체 인쇄]가 나온다
  const at = (on: string) => ({ term_id: S.t, on });
  await call("reportSetSave", { term_id: S.t, name: "가상 리포트", mocks_only: false, from: at("2026-03-07"), to: at("2026-03-14"), mock_ids: [], target: "all", class_ids: [], student_ids: [] });
  await first();
});
test.beforeEach(async () => { await first(); await put(null); });
test.afterAll(() => rq?.dispose());
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const both = async (p: Page, n: string) => { await shot(p, `${n}_1707`); await p.setViewportSize({ width: 1280, height: 720 }); await shot(p, `${n}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
const go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h), toasts = (p: Page) => p.locator("#toasts");
const clip = async (p: Page) => (await p.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, "");
/** 나간 것: 파일은 이름과 속, 복사는 글 */
type Out = { files: { name: string; rows: string[][] }[]; text: () => Promise<string> };
async function outs(p: Page): Promise<Out> {
  await p.evaluate(() => navigator.clipboard.writeText("(복사 전)"));
  const files: Out["files"] = [];
  p.on("download", async (d) => { const name = d.suggestedFilename(), path = (await d.path())!;
    files.push({ name, rows: name.endsWith(".xlsx") ? (await readXlsx(new Uint8Array(readFileSync(path))))[0].rows.map((r) => r.map((c) => String(c ?? ""))) : [] }); });
  return { files, text: () => clip(p) };
}
/** 갑의 줄에서 학교 칸 */
const school = (rows: string[][]) => rows.slice(1).find((r) => r.some((c) => c.startsWith(A)))![rows[0].indexOf("학교")];
const tagOf = async (): Promise<string> => (await call("classTerm", { term_id: S.t })).same[S.stu[0]] ?? "";

/** 인쇄 창 대신 종이마다 한 곳(처음 = 이름 줄)의 글을 모은다 */
const printed = (p: Page, part = ".rp-id") => p.evaluate((sel) => { const w = window as unknown as { __pr: string[] }; w.__pr = []; window.print = () => { w.__pr.push(...[...document.querySelectorAll<HTMLElement>(`#paper-print ${sel}`)].map((x) => x.innerText)); dispatchEvent(new Event("afterprint")); }; }, part);
const papers = (p: Page) => p.evaluate(() => (window as unknown as { __pr: string[] }).__pr);

interface Kind { name: string; at: () => string; out: (p: Page) => Promise<void>; /** 나간 것에서 견줄 것 */ got: (o: Out) => Promise<string | undefined>; /** 고친 뒤에 나가야 할 것 */ want: () => Promise<string> }
const press = (name: string | RegExp) => (p: Page) => p.getByRole("button", { name, exact: typeof name === "string" }).click();
const KINDS: Kind[] = [
  { name: "반별 성적 엑셀의 학교", at: () => `dash/${S.cls}`, out: press("엑셀로 내보내기"), got: async (o) => o.files[0] && school(o.files[0].rows), want: async () => NEW },
  { name: "여러 반 석차 엑셀의 학교", at: () => `rank/${S.cls}`, out: press("엑셀로 내보내기"), got: async (o) => o.files[0] && school(o.files[0].rows), want: async () => NEW },
  { name: "관리 대상 [처리할 것 복사]의 구별 글", at: () => `care/class/${S.cls}`, out: press("처리할 것 복사"),
    got: async (o) => (await o.text()).split("\n").find((l) => l.includes(A))?.match(new RegExp(`${A}( \\([^)]*\\))?`))?.[0], want: async () => `${A} ${await tagOf()}` },
  { name: "학생 리포트 PDF 파일 이름의 구별 글", at: () => `report/${S.cls}/1`,
    out: async (p) => { await p.locator(`tr[data-stu="${S.stu[0]}"]`).getByRole("button", { name: /리포트 보기$/ }).click(); await p.getByRole("dialog", { name: "학생 리포트" }).getByRole("button", { name: "PDF로 저장", exact: true }).click(); },
    got: async (o) => o.files[0]?.name.match(new RegExp(`${A}.*(?=\\(가상가반\\))`))?.[0], want: async () => `${A} ${await tagOf()}` },
];
for (const [i, k] of KINDS.entries()) {
  const open = async (p: Page) => { await openAs(p, OWNER, `/#/weiz/class/${S.t}/${k.at()}`, 60_000); await expect(p.locator("main")).toContainText(A); return await outs(p); };
  const went = async (p: Page, o: Out) => { await k.out(p); await expect.poll(async () => (await k.got(o)) ?? "", "나간 것").not.toBe(""); return await k.got(o); };
  test(`${k.name}: 학생 메뉴에 다녀오는 사이 고치면 새것이 나감`, async ({ page: p }) => {
    const o = await open(p); await go(p, "#/weiz/students"); await expect(p.locator("main")).toContainText(B);
    await change(); await go(p, `#/weiz/class/${S.t}/${k.at()}`); await expect(p.locator("main")).toContainText(A);
    expect(await went(p, o)).toBe(await k.want());
  });
  test(`${k.name}: 화면을 열어 둔 사이 다른 분이 고쳐도 새것이 나감`, async ({ page: p }) => {
    const o = await open(p); await change(); expect(await went(p, o)).toBe(await k.want()); await shot(p, `${i + 1}_열어둠`);
  });
  test(`${k.name}: 새로 받지 못하면 나가지 않고 알림 · 다시 누르면 나감`, async ({ page: p }) => {
    const o = await open(p); await change();
    await p.route(API, (r) => ((r.request().postDataJSON() as J | null)?.action === "classTerm" ? r.fulfill({ status: 400, json: { ok: false, error: "가상으로 거절함" } }) : r.fallback()));
    await k.out(p); await expect(toasts(p)).toContainText("새 값을 받지 못해"); await p.waitForTimeout(1500); await shot(p, `${i + 1}_못받음`);
    expect([o.files.length, await o.text()]).toEqual([0, "(복사 전)"]);
    await p.unrouteAll({ behavior: "ignoreErrors" }); await p.keyboard.press("Escape"); await expect(p.locator("dialog[open]")).toHaveCount(0);
    expect(await went(p, o)).toBe(await k.want());
  });
}

test.describe("보낸 날 적기", () => {
  const open = async (p: Page) => { await openAs(p, OWNER, `/#/weiz/class/${S.t}/reportsend/${S.cls}/1`, 60_000); await expect(p.locator("table.t tbody")).toContainText(TEL[0]); return await outs(p); };
  const tel = press(`${A} 학부모 연락처 번호 복사`), guide = press(`${A} 안내 문구 글 복사`), box = (p: Page) => p.getByLabel(`${A} 안내 문구`, { exact: true }), RE = "가상새이름";
  const fail = (p: Page, action: string) => p.route(API, (r) => ((r.request().postDataJSON() as J | null)?.action === action ? r.fulfill({ status: 400, json: { ok: false, error: "가상으로 거절함" } }) : r.fallback()));

  test("[번호 복사]: 열어 둔 사이 바뀐 연락처가 복사되고 칸도 바뀜 · 지워졌으면 복사하지 않고 알림", async ({ page: p }) => {
    const o = await open(p); await tel(p); await expect.poll(o.text).toBe(TEL[0]);
    await edit(0, { parent_phone: TEL[1] }); await tel(p);
    await expect.poll(o.text).toBe(TEL[1]); await expect(toasts(p)).toContainText("그사이 바뀐 연락처를 복사했습니다"); await expect(p.locator("table.t tbody")).toContainText(TEL[1]); await both(p, "5_번호_바뀜");
    await edit(0, { parent_phone: "" }); await tel(p); await expect(toasts(p)).toContainText("그사이 지워졌습니다"); expect(await o.text()).toBe(TEL[1]);
  });
  test("[번호 복사]: 새로 받지 못하면 옛 번호를 복사하지 않고 알림", async ({ page: p }) => {
    const o = await open(p); await edit(0, { parent_phone: TEL[1] }); await fail(p, "studentPhones");
    await tel(p); await expect(toasts(p)).toContainText("새 값을 받지 못해 복사하지 않았습니다"); await p.waitForTimeout(500); expect(await o.text()).toBe("(복사 전)");
  });
  test("[글 복사]: 열어 둔 사이 바뀐 이름이 든 글이 복사되고 표도 바뀜 · 받지 못하면 복사하지 않고 알림", async ({ page: p }) => {
    const o = await open(p); await expect(box(p)).toHaveValue(new RegExp(A)); await edit(0, { name: RE });
    await fail(p, "reportData"); await guide(p); await expect(toasts(p)).toContainText("새 값을 받지 못해 복사하지 않았습니다"); await p.waitForTimeout(500); expect(await o.text()).toBe("(복사 전)");
    await p.unrouteAll({ behavior: "ignoreErrors" }); await guide(p);
    await expect.poll(o.text).toContain(RE); expect(await o.text()).not.toContain(A); await expect(p.getByLabel(`${RE} 안내 문구`, { exact: true })).toHaveValue(await o.text()); await shot(p, "6_글_바뀜");
  });
  test("[글 복사]: 다른 분이 고친 글은 새 글로 · 내가 치던 글은 보이는 대로 · 고친 글에 앞 이름이 남았으면 알림", async ({ page: p }) => {
    const o = await open(p); await put("가상 다른 분이 고친 글"); await guide(p);
    await expect.poll(o.text).toBe("가상 다른 분이 고친 글"); await expect(box(p)).toHaveValue("가상 다른 분이 고친 글");
    await p.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action === "sendSave") await new Promise((ok) => setTimeout(ok, 1500)); return r.fallback(); });
    await box(p).fill(`${A} 학생 가상 치던 글`); await edit(0, { name: RE }); await guide(p);
    await expect.poll(o.text).toBe(`${A} 학생 가상 치던 글`); await expect(toasts(p)).toContainText("앞 이름이 남아 있습니다"); await both(p, "7_앞이름_알림");
  });
  // 149번: 앞 학생 것의 답을 기다리는 사이 누른 것이 버려져, 다음 학생의 것을 눌렀는데 앞 학생의 글 · 번호가 복사돼 있었다
  //   [글 복사]는 학생이 달라도 서버에 묻는 것이 같아 한 답을 함께 기다리고(api.ts inFlight), [번호 복사]는 저마다 받아 나중 것이 먼저 올 수 있다
  for (const [what, action, thing] of [["글 복사", "reportExtra", "안내 문구"], ["번호 복사", "studentPhones", "연락처"]]) test(`[${what}]: 답이 오기 전에 다음 학생의 것을 누르면 나중에 누른 학생의 것만 복사되고 알림에 그 이름`, async ({ page: p }) => {
    await edit(1, { parent_phone: "010-0000-3333" }); const o = await open(p), at = (n: string) => press(`${n} ${what === "글 복사" ? "안내 문구" : "학부모 연락처"} ${what}`)(p);
    const want = what === "글 복사" ? (await p.getByLabel(`${B} 안내 문구`, { exact: true }).inputValue()).replace(/\r/g, "") : "010-0000-3333"; expect(want).not.toBe("");
    let n = 0, free = () => {}; const gate = new Promise<void>((ok) => { free = ok; }), done = { late: false };
    await p.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action !== action || n++) return r.fallback(); const res = await r.fetch(); await gate; await r.fulfill({ response: res }); done.late = true; });
    await at(A); await expect.poll(() => n, "앞 학생 것의 답을 붙잡음").toBe(1);
    await at(B); if (what === "번호 복사") await expect.poll(o.text).toBe(want);
    free(); await expect.poll(() => done.late, "앞 학생 것의 답이 늦게 옴").toBe(true); await expect.poll(o.text).toBe(want); await expect(toasts(p)).toContainText(`${B} 학생의 ${thing}를 복사했습니다`); await both(p, `8_${what.replace(" ", "")}_나중`);
    expect(await o.text(), "늦게 온 앞 학생 것이 덮지 않음").toBe(want); await expect(toasts(p)).not.toContainText(A);
  });
});

// 틀402: 설정에서 반 이름을 바꾼 뒤
const classCol = (o: Out): string => { const [h, ...L] = o.files[0]?.rows ?? [[]]; return L.find((r) => r.some((c) => c.startsWith(A)))?.[h.indexOf("반")] ?? ""; };
const CLASS: { name: string; at: () => string; out: (p: Page) => Promise<void>; got: (o: Out) => Promise<string> }[] = [
  { name: "반별 성적 엑셀의 반 칸", at: () => "dash/all", out: press("엑셀로 내보내기"), got: async (o) => classCol(o) },
  { name: "반별 성적 엑셀의 파일 이름", at: () => `dash/${S.cls}`, out: press("엑셀로 내보내기"), got: async (o) => o.files[0]?.name.split("_")[2] ?? "" },
  { name: "여러 반 석차 엑셀의 반 칸", at: () => `rank/${S.cls}`, out: press("엑셀로 내보내기"), got: async (o) => classCol(o) },
  { name: "관리 대상 [처리할 것 복사]의 제목과 줄", at: () => `care/class/${S.cls}`, out: press("처리할 것 복사"), got: async (o) => [...new Set((await o.text()).match(new RegExp(`${CLS}|${CLS2}`, "g")) ?? [])].join(" · ") },
  { name: "학생 리포트 PDF 파일 이름의 반", at: () => `report/${S.cls}/1`, out: KINDS[3].out, got: async (o) => o.files[0]?.name.match(/\(([^)]*)\)\.pdf$/)?.[1] ?? "" },
];
for (const k of CLASS) for (const away of [true, false]) test(`${k.name}: ${away ? "설정에 다녀오는 사이" : "화면을 열어 둔 사이"} 반 이름이 바뀌면 새 이름이 나감`, async ({ page: p }) => {
  await openAs(p, OWNER, `/#/weiz/class/${S.t}/${k.at()}`, 60_000); await expect(p.locator("main")).toContainText(A); const o = await outs(p);
  if (away) { await go(p, `#/weiz/class/${S.t}/detail`); await expect(p.getByRole("button", { name: /날짜·시간 고치기$/ }).first()).toBeVisible(); }
  await rename(CLS2);
  if (away) { await go(p, `#/weiz/class/${S.t}/${k.at()}`); await expect(p.locator("main")).toContainText(A); }
  await k.out(p); await expect.poll(async () => (await k.got(o)).replace("(복사 전)", ""), "나간 것").not.toBe(""); expect(await k.got(o)).toBe(CLS2);
});
test("리포트 전체 인쇄 · 안내 문구 [글 복사]: 열어 둔 사이 바뀐 반 이름이 나감", async ({ page: p }) => {
  await call("guideTextSave", { course_id: S.course, term_id: S.t, value: "{이름} {반} 가상 안내", from: "" });
  await openAs(p, OWNER, `/#/weiz/class/${S.t}/reportsend/${S.cls}/1`, 60_000); await expect(p.getByLabel(`${A} 안내 문구`, { exact: true })).toHaveValue(`${A} ${CLS} 가상 안내`); const o = await outs(p);
  await rename(CLS2); await press(`${A} 안내 문구 글 복사`)(p); await expect.poll(o.text).toBe(`${A} ${CLS2} 가상 안내`);
  await rename(CLS); await p.reload(); await go(p, `#/weiz/class/${S.t}/report/${S.cls}/1`); await expect(p.getByRole("button", { name: /^반 전체 인쇄/ })).toBeVisible();
  await printed(p); await rename(CLS2); await press(/^리포트 전체 인쇄/)(p); await expect.poll(() => papers(p)).toHaveLength(3); for (const t of (await papers(p)).filter((x) => !x.includes(C))) expect(t).toContain(CLS2);
});
/** 리포트의 학생은 만들 때 정해져 있고, 다른 분이 범위를 바꿔 저장하면 그때의 반 학생으로 다시 뽑힌다(weekly/report_set.ts) */
const range = async (to: string) => { const s = ((await call("reportSets", { term_id: S.t })).sets as J[])[0]!; await call("reportSetSave", { term_id: S.t, no: s.no, ver: s.ver, name: s.name, mocks_only: false, from: { term_id: S.t, on: "2026-03-07" }, to: { term_id: S.t, on: to }, mock_ids: [], target: "all", class_ids: [], student_ids: [] }); };
test("리포트 전체 인쇄: 열어 둔 사이 다른 분이 범위를 바꿔 저장해 새 반의 학생이 들면 그 학생의 종이도 나감", async ({ page: p }) => {
  await openAs(p, OWNER, `/#/weiz/class/${S.t}/report/${S.cls}/1`, 60_000); await expect(p.getByRole("button", { name: /^반 전체 인쇄/ })).toBeVisible(); await printed(p);
  await join("가상나감병", S.empty, "2026-03-08"); await range("2026-03-08");
  expect((((await call("reportSets", { term_id: S.t })).sets as J[])[0]!.classes as J[]).map((c) => c.name)).toContain("가상빈반");
  await press(/^리포트 전체 인쇄/)(p); await expect.poll(async () => (await papers(p)).map((t) => [A, B, C, "가상나감병"].find((n) => t.includes(n))).sort()).toEqual([A, B, C, "가상나감병"].sort());
});

test.describe("리포트를 열어 둔 사이 다른 분이 고친 실행 계획", () => {
  const NEWP = "가상 새 실행 계획", plan = async (value: string) => { const x = ((await call("reportExtra", { term_id: S.t, k: 1 })).plans as J[]).find((q) => q.student_id === S.stu[0] && q.line === 1); if ((x?.title ?? "") !== value) await call("reportPlanSave", { term_id: S.t, student_id: S.stu[0], k: 1, line: 1, field: "title", value, from: x?.title ?? "" }); };
  test.beforeEach(() => plan("가상 앞 실행 계획"));
  const open = async (p: Page) => { await openAs(p, OWNER, `/#/weiz/class/${S.t}/report/${S.cls}/1`, 60_000); await expect(p.getByRole("button", { name: /^반 전체 인쇄/ })).toBeVisible(); await expect(p.locator(".loading")).toHaveCount(0); await printed(p, ".rp-plan"); };
  for (const b of [/^반 전체 인쇄/, /^리포트 전체 인쇄/]) test(`[${b.source.slice(1)}]에 새 글이 나감`, async ({ page: p }) => {
    await open(p); await plan(NEWP); await press(b)(p); await expect.poll(async () => (await papers(p)).length).toBeGreaterThan(0);
    const all = (await papers(p)).join("\n"); expect(all).toContain(NEWP); expect(all).not.toContain("가상 앞 실행 계획");
  });
  test("새로 받지 못하면 인쇄하지 않고 알림 · 다시 누르면 나감", async ({ page: p }) => {
    await open(p); await plan(NEWP);
    await p.route(API, (r) => ((r.request().postDataJSON() as J | null)?.action === "reportExtra" ? r.fulfill({ status: 400, json: { ok: false, error: "가상으로 거절함" } }) : r.fallback()));
    await press(/^반 전체 인쇄/)(p); await expect(toasts(p)).toContainText("적어 둔 실행 계획을 받지 못해 인쇄하지 않았습니다"); await p.waitForTimeout(800); await shot(p, "8_실행계획_못받음"); expect(await papers(p)).toEqual([]);
    await p.unrouteAll({ behavior: "ignoreErrors" }); await press(/^반 전체 인쇄/)(p); await expect.poll(async () => (await papers(p)).join("\n")).toContain(NEWP);
  });
});
