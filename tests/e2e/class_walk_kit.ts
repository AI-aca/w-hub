// 실전특강 걸음 시험(class_tt_walk 등)이 같이 쓰는 준비와 도구. 자료는 모두 지어낸 가상 자료.
//   선생님이 쓰는 식: 저장이 끝나기 전에 이어 누르기 · 순서 바꿔 넣기 · 빈칸 · 0점 · 같은 이름 둘 · 뒤로 가기.
import { expect, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, token } from "./daily_kit";
import { API } from "./urls";

export const OWNER = "owner@test.kr", WS = "weiz";
export const day = (n: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(Date.now() + n * 86_400_000);
export const wd = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** '3/7' — 화면의 날짜 글은 줄마다 요일이 붙어 앞머리로만 찾는다 */
export const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
export type Call = (action: string, body?: J) => Promise<J>;

/** 원장으로 서버 동작 부르기(준비와 견줌에만 — 걷는 일은 모두 화면으로) */
// deno-lint-ignore no-explicit-any
export async function caller(playwright: any): Promise<Call> {
  const rq = await playwright.request.newContext(), tk = await token(rq, OWNER, "원장");
  return (a, b = {}) => apiCall(rq, a, b, tk, WS);
}
export interface Base { cen: string; course: number; term: number; cls: Record<string, number>; sub: Record<string, number>; staff: Record<string, string>; stu: Record<string, string> }
/** 과정 하나 · 학기 하나 · 반 · 과목 · 선생님 · 학생(반 이름을 주면 그 반에) */
export async function seedCourse(call: Call, x: { name: string; term?: [string, string]; classes: string[]; subjects: [string, string][]; staff?: string[]; students?: [string, string | null, string?][] }): Promise<Base> {
  const cen = ((await call("me")).centers as J[]).find((c) => c.workspace_id === WS)!.id;
  await call("classSetup", { kind: "course", name: x.name });
  const course = ((await call("classMeta")).courses as J[]).find((c) => c.name === x.name)!.id as number;
  const [a, b] = x.term ?? [day(-60), day(120)];
  await call("classSetup", { kind: "term", course_id: course, name: "가상학기", starts_on: a, ends_on: b });
  for (const [name, category] of x.subjects) await call("classSetup", { kind: "subject", course_id: course, name, category });
  for (const name of x.classes) await call("classSetup", { kind: "class", course_id: course, name });
  for (const name of x.staff ?? []) await call("staffSave", { name });
  const m = await call("classMeta"), ids = (k: string) => Object.fromEntries((m[k] as J[]).filter((r) => r.course_id === undefined || r.course_id === course).map((r) => [r.name, r.id]));
  const o: Base = { cen, course, term: (m.terms as J[]).find((t) => t.course_id === course)!.id, cls: ids("classes"), sub: ids("subjects"), staff: ids("staff"), stu: {} };
  for (const [name, k, school] of x.students ?? []) o.stu[`${name}${school ? `/${school}` : ""}`] = await addKid(call, o, name, k, school);
  return o;
}
export async function addKid(call: Call, o: Base, name: string, k: string | null, school = "가상중"): Promise<string> {
  const id = (await call("studentSave", { name, center_id: o.cen, school_name: school })).id as string;
  await call("rosterAdd", { course_id: o.course, student_ids: [id] });
  if (k) await call("rosterSave", { course_id: o.course, student_id: id, field: "class_id", value: o.cls[k] });
  return id;
}

/** 느린 인터넷: 이 동작의 답을 ms 만큼 늦춘다. 돌려줌: 보낸 몸 목록 · off() */
export async function slow(page: Page, action: string, ms = 700): Promise<{ sent: J[]; off: () => void }> {
  const s = { sent: [] as J[], off: () => { on = false; } };
  let on = true;
  await page.route(API, async (r) => {
    const q = r.request().postData() ?? "";
    if (!on || !q.includes(`"action":"${action}"`)) return r.fallback();
    s.sent.push(JSON.parse(q));
    await new Promise((ok) => setTimeout(ok, ms));
    await r.fallback();
  });
  return s;
}
/** 지금 열린 맨 위 창 */
export const top = (page: Page): Locator => page.locator("dialog[open]").last();
export const save = (page: Page) => top(page).getByRole("button", { name: "저장", exact: true });
/** 물음 창이면 그 단추를 누른다 */
export const answer = (page: Page, name: string | RegExp) => top(page).getByRole("button", { name }).click();
export const noDialog = (page: Page) => expect(page.locator("dialog[open]")).toHaveCount(0);
/** 새로 고친 뒤 '불러오는 중'이 사라질 때까지 */
export async function fresh(page: Page): Promise<void> { await page.reload(); await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 }); }
/** 뒤로 가기 */
export async function back(page: Page): Promise<void> { await page.goBack(); await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 }); }
export async function goto(page: Page, url: string): Promise<void> { await page.goto(url); await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 }); }
