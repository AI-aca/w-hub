// 실전특강 · 관리에서 서버가 받지 않아 뜬 붉은 알림(오른쪽 아래)이, 같은 것을 다시 저장해 되면 걷히는가 — 셈만 브라우저 없이 본다(규칙 자체는 toast_done.spec.ts).
//   글과 대상 칸은 화면 파일에 적힌 것을 그대로 꺼내 쓴다(saidAs 를 빼거나 대상 칸을 바꾸면 이 시험이 진다). 이름 · 값은 모두 가상.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import * as n from "../../web/src/shared/ui/net_lost";

type Body = Record<string, unknown>;
const G = globalThis as unknown as Record<string, unknown>;
let boxes: { gone: boolean; dataset: { msg: string; at: string }; querySelector: () => null }[] = [];
// 가짜 알림판은 이 파일이 도는 동안만 — 같은 일꾼이 이어 돌리는 다른 시험(toast_done.spec.ts)의 것을 가리지 않게 되돌려 놓는다
const was = { location: G.location, document: G.document };
test.beforeAll(() => { G.location = { hash: "#/a/class" }; G.document = { querySelectorAll: () => boxes.filter((b) => !b.gone) }; });
test.afterAll(() => { for (const k of ["location", "document"] as const) if (was[k] === undefined) delete G[k]; else G[k] = was[k]; });
const wait = () => new Promise((r) => setTimeout(r, 3));
const id = (action: string, body: Body, ws = "a") => JSON.stringify([action, ws, body]), left = () => boxes.filter((b) => !b.gone).length;
const src = (f: string) => readFileSync(`${import.meta.dirname}/../../web/src/${f}`, "utf8");

/** 화면 파일에서 이 말로 시작하는 알림의 글과 대상 칸(of)을 꺼낸다. body = 보낸 내용(창 하나가 저장 여럿을 보내는 반 옮기기만 씀) */
function said(f: string, head: string): { text: string; of: (body: Body) => string[] | undefined } {
  const s = src(f), m = s.match(new RegExp(`saidAs\\("(${head}[^"]*)"(?:, \\{[^}]*?of: (\\[[^\\]]*\\]|moveOf\\(body\\))[^}]*\\})?\\)`));
  if (!m) throw new Error(`${f} 에 saidAs("${head}…") 가 없습니다`);
  const rule = s.match(/moveOf = \(b: [^)]*\): [^=]*=> ([^\n]*);\n/)?.[1];
  return { text: m[1]!, of: (body) => !m[2] ? undefined : m[2].startsWith("[") ? JSON.parse(m[2]) as string[] : new Function("b", `return ${rule}`)(body) as string[] | undefined };
}
/** 서버가 받지 않음(why 가 있으면 오류로 막음, 없으면 200 conflict) → 화면이 제 글로 알림 */
async function bad(action: string, body: Body, s: ReturnType<typeof said>, why?: string): Promise<void> {
  boxes = []; if (why) n.refuseSave(id(action, body), why, false); else n.declineSave(id(action, body));
  boxes.push({ gone: false, dataset: { msg: n.saidAs(s.text, { ...(why ? { why } : {}), of: s.of(body) }), at: String(Date.now()) }, querySelector: () => null }); await wait();
}
/** 그 뒤의 저장을 서버가 받음 → 남은 붉은 알림 수 */
async function ok(action: string, body: Body, ws?: string): Promise<number> {
  if (n.acceptSave(id(action, body, ws), performance.now())) for (const b of n.doneToasts() as unknown as typeof boxes) b.gone = true;
  await wait(); return left();
}

test("새 학기 반(떠난 뒤 알림): 같은 배정을 다시 저장하면 거둠 · 다른 학생이나 다른 반으로 저장한 것으로는 둠", async () => {
  const s = said("areas/class/nextsem.ts", "다른 분이 먼저 저장해"), b = (kid: string, class_id: number, from: string, client_key: string) => ({ term_id: 1, next_term_id: 2, from, rows: [{ student_id: kid, class_id, paused: false, note: "" }], client_key });
  await bad("nextPlace", b("가상1", 5, "옛판", "k1"), s);
  expect(await ok("nextPlace", b("가상2", 5, "새판", "k2")), "다른 학생").toBe(1);
  expect(await ok("nextPlace", b("가상1", 6, "새판", "k3")), "다른 반(무엇을 넣었는지 모르면 둠)").toBe(1);
  expect(await ok("nextPlace", b("가상1", 5, "새판", "k4")), "같은 배정").toBe(0);
  // 다시 읽기(load)를 기다리기 전에 이어 두어야 한다 — 1초가 지나면 잇지 못한다
  const code = src("areas/class/nextsem.ts"); expect(code.indexOf("const said = x.conflict")).toBeLessThan(code.indexOf("await load(app, N.key, next);\n    if (said)"));
});
test("그만둠 · 그만둔 날 고치기 · 다시 수강: 날짜를 고쳐 다시 해도 거둠 · 다른 학생 · 다른 과정 · 그 학생의 다른 칸이면 둠", async () => {
  const s = said("areas/class/quit.ts", "그사이 다른 분이 이 학생의 수강 상태를"), b = (o: Body = {}) => ({ course_id: 1, term_id: 2, student_id: "가상1", field: "status", value: "left", from: "active", status_on: "2097-03-02", client_key: "k1", ...o });
  await bad("rosterSave", b(), s);
  expect(await ok("rosterSave", b({ student_id: "가상2", client_key: "k2" })), "다른 학생").toBe(1);
  expect(await ok("rosterSave", b({ course_id: 9, client_key: "k3" })), "다른 과정").toBe(1);
  expect(await ok("rosterSave", { course_id: 1, term_id: 2, student_id: "가상1", field: "class_id", value: 7, from: 5 }), "같은 학생의 반 칸").toBe(1);
  expect(await ok("rosterSave", b({ from: "paused", status_on: "2097-03-09", client_key: "k4" })), "날짜를 고쳐 다시").toBe(0);
  await bad("rosterSave", b({ from_on: "2097-03-01" }), s); expect(await ok("rosterSave", b({ from: "left", from_on: "2097-03-05", client_key: "k5" })), "그만둔 날 고치기").toBe(0);
});
test("반 옮기기 · 휴회 창: 반 옮기기 · 새 휴회 · 거두기는 그대로 다시 한 것만 · 휴회 고치기와 첫 반은 값을 고쳐 다시 해도 거둠 · 다른 일이면 둠", async () => {
  const s = said("shell/classmove.ts", "그사이 다른 분이 이 학생의 반이나 휴회를"), b = (o: Body, from_ver = 3) => ({ course_id: 1, term_id: 2, student_id: "가상1", from_ver, client_key: `k${from_ver}`, ...o });
  const move = { to_class: 5, on_date: "2097-03-02", kind: "승급", note: "", what: "math" };
  await bad("classMove", b(move), s);
  expect(await ok("classMove", b({ ...move, what: "sci" }, 4)), "과학 반을 옮긴 것").toBe(1);
  expect(await ok("classMove", b({ kind: "바로잡음", on_date: "2097-03-02" }, 4)), "앞 이동을 바로잡은 것").toBe(1);
  expect(await ok("classPauseSet", b({ start: "2097-03-02", end: null, note: "" }, 4)), "휴회를 넣은 것").toBe(1);
  expect(await ok("classMove", b(move, 4)), "그대로 다시").toBe(0);
  const fix = (o: Body = {}) => ({ id: 11, start: "2097-03-02", end: null, note: "", ...o });
  await bad("classPauseSet", b(fix()), s);
  expect(await ok("classPauseSet", b(fix({ id: 12 }), 4)), "다른 휴회").toBe(1);
  expect(await ok("classPauseSet", b({ start: "2097-03-02", end: null, note: "" }, 4)), "새 휴회").toBe(1);
  expect(await ok("classPauseSet", b(fix({ end: "2097-03-20" }), 4)), "같은 휴회를 고쳐 다시").toBe(0);
  await bad("classPauseSet", b({ id: 11, drop: true }), s);
  expect(await ok("classPauseSet", b(fix(), 4)), "거두려던 휴회를 고치기만 함").toBe(1); expect(await ok("classPauseSet", b({ id: 11, drop: true }, 4)), "다시 거둠").toBe(0);
  await bad("classPauseSet", b({ start: "2097-03-02", end: null, note: "" }), s);
  expect(await ok("classPauseSet", b({ start: "2097-04-02", end: null, note: "" }, 4)), "다른 날의 새 휴회").toBe(1); expect(await ok("classPauseSet", b({ start: "2097-03-02", end: null, note: "" }, 4)), "그대로 다시").toBe(0);
  const first = (value: number) => ({ field: "class_id", value, from: null, joined_on: "2097-03-02", note: "" });
  await bad("rosterSave", b(first(5)), s); expect(await ok("rosterSave", b({ ...first(6), student_id: "가상2" }, 4)), "다른 학생").toBe(1); expect(await ok("rosterSave", b(first(6), 4)), "첫 반을 바꿔 다시").toBe(0);
});
test("메뉴 켜기 · 끄기(서버가 오류로 막음): 그 메뉴를 다시 켜거나 끄면 거둠 · 다른 메뉴 · 다른 작업공간이면 둠", async () => {
  const s = said("areas/admin/areas.ts", "다른 창에서 먼저 바꿨습니다"), WHY = "다른 창(또는 다른 분)이 이 영역을 먼저 바꿨습니다. 목록을 다시 불러오세요.", b = (area: string, ready: boolean, workspace_id = "a") => ({ workspace_id, area, ready, from: !ready });
  await bad("areaReadySet", b("class", false), s, WHY);
  expect(await ok("areaReadySet", b("students", false)), "다른 메뉴").toBe(1); expect(await ok("areaReadySet", b("class", false, "b")), "다른 작업공간의 같은 메뉴").toBe(1);
  expect(await ok("areaReadySet", b("class", true)), "그 메뉴를 다시 누름").toBe(0);
});
