// 내신 두 길 걷기(거른 채로 함 · 답이 오기 전에 다음 일을 함)의 공통 도움. 자료는 모두 지어낸 것이다.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { naesinYear as year } from "./naesin_year";
import { API } from "./urls";

export const expect = base.configure({ timeout: 10_000 });
export const OWNER = "owner@test.kr", S: J = {};
export const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
export const call = (a: string, b: J = {}, ws = "weiz"): Promise<J> => apiCall(S.rq, a, b, S.T, ws);

/** 이 동작의 첫 답을 붙잡아 둔다(서버 일은 이미 끝남). go() 뒤에 화면에 닿는다 */
export async function hold(page: Page, action: string, when: (b: J) => boolean = () => true): Promise<{ n: number; go: () => void }> {
  let free = () => {};
  const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free() };
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J;
    if (b?.action !== action || h.n || !when(b)) return r.fallback();
    const res = await r.fetch(); h.n++; await gate; return r.fulfill({ response: res }).catch(() => {}); // 화면이 그 요청을 이미 버렸으면 그대로 둔다
  });
  return h;
}
export const held = (h: { n: number }) => expect.poll(() => h.n, "답을 붙잡음").toBe(1);
export const idle = async (page: Page) => { await expect(page.getByText("저장 중…"), "저장이 끝남").toHaveCount(0); await expect(page.locator(".loading")).toHaveCount(0); };
export const hash = (page: Page, h: string) => page.evaluate((x) => { location.hash = x; }, h.slice(1));
export const grade = (page: Page, g: string) => page.getByLabel("학년", { exact: true }).selectOption(g);
export const school = (page: Page, n: string) => page.getByLabel("학교", { exact: true }).selectOption(String(S.sch[n]));
export const cellOf = (page: Page, who: string, what = "점수") => page.getByLabel(new RegExp(`${who} ${what}$`));
/** 시험 단추: e = "1-중간" */
export const goExam = (page: Page, e: string) => page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: new RegExp(e.replace("-", "학기 ")) }).click();

/** 걸음마다 제 과목 하나(다른 걸음의 줄과 섞이지 않게) */
export class Walk {
  constructor(readonly subject: string) {}
  key = (e: string) => ({ center_id: S.cid, school_year: year, semester: Number(e.split("-")[0]), period: e.split("-")[1], subject: this.subject });
  url = (tab: string, e: string, more: J = {}) => `/#/weiz/naesin/${tab}?${new URLSearchParams({ c: String(S.cid), y: String(year), s: this.subject, e, h: "1", ...more })}`;
  open = (page: Page, tab: string, e: string, more: J = {}) => openAs(page, OWNER, this.url(tab, e, more), 30_000);
  rows = async (e: string): Promise<J[]> => (await call("naesinExamGet", this.key(e))).rows as J[];
  /** 서버에 든 점수(이름 → 점수) */
  scores = async (e: string): Promise<J> => Object.fromEntries((await this.rows(e)).map((r) => [r.name, r.score === null ? null : Number(r.score)]));
  async seed(e: string, val: Record<string, number | null>): Promise<void> {
    const id = (await call("naesinExamEnsure", this.key(e))).id as number;
    for (const [n, v] of Object.entries(val)) {
      const k = S.kids[n];
      await call("naesinRowAdd", { id, school_id: k.school, grade_at: k.at, student_id: k.id, score: v === null ? "" : String(v), status: "정상", detail_subject: "", achievement: "", rank_grade: "", teacher_name: "", memo: "" });
    }
  }
}
let made = 0;
/** 새 과목 하나와 그 시험들의 줄 */
export async function walk(exams: Record<string, Record<string, number | null>>): Promise<Walk> {
  const name = `걸음${++made}`, w = new Walk(name);
  await call("naesinSubjectSave", { center_id: S.cid, name, layout: "basic", sort: 100 + made });
  for (const [e, v] of Object.entries(exams)) await w.seed(e, v);
  return w;
}

/** 가상 센터의 학교 둘 · 학생 여섯: 길중 1학년 셋(가하나 · 가두리 · 가세나) · 2학년 둘(나하나 · 나두리), 길고 1학년 하나(다하나) */
export async function setup(): Promise<void> {
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('analysis','scores_naesin')");
  S.rq = await rqNew.newContext();
  S.T = await token(S.rq, OWNER, "원장");
  S.cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상길중', '중'), ('weiz', ${S.cid}, '가상길고', '고')`);
  S.sch = Object.fromEntries(((await call("naesinPick", { area: "scores_naesin" })).schools as J[]).map((s) => [s.name, s.id])); S.kids = {};
  for (const [n, sc, at] of [["가하나", "가상길중", "중1"], ["가두리", "가상길중", "중1"], ["가세나", "가상길중", "중1"], ["나하나", "가상길중", "중2"], ["나두리", "가상길중", "중2"], ["다하나", "가상길고", "고1"]]) {
    S.kids[n] = { school: S.sch[sc], at, id: (await call("naesinStudentAdd", { center_id: S.cid, school_year: year, name: n, school_id: S.sch[sc], grade_at: at })).student.id };
  }
}
/** 줄의 학년 바꾸기(줄의 고르기 칸은 커서가 올 때 목록을 채운다) */
export async function rowGrade(page: Page, who: string, g: string): Promise<void> { const c = cellOf(page, who, "학년"); await c.focus(); await c.selectOption(g); }
