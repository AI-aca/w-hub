// 저장의 답을 한 번 잃음 → 다시 보냄 → 서버가 쓰지 않고 되물음(need_ack) → 확인하고 저장: 자리마다 띠('저장됐는지 알 수 없습니다')와 붉은 알림 — 셈만 브라우저 없이 본다(net_lost_twice · toast_done_adm 과 같은 방식).
//   되묻는 답은 저장이 아니므로 '저장 안 됨' 알림은 남는다. 그러나 서버는 앞 저장이 들어갔는지(판 · 상태 · 앞 값 · 이미 있는 리포트) 본 뒤에 물으므로 앞 저장이 어떻게 됐는지는 그때 안다 → 띠는 걷는다(총괄 2027-01-02).
//   확인하고 보내는 저장은 내용이 달라(이름 · 본 수 · 넘는 점수 목록) 앞 저장을 풀지 못한다 — 되물을 때 걷지 않으면 다 저장된 뒤에도 띠가 남았다. 이름 · 값은 모두 가상.
//   모의고사 두 칸은 못 보낸 값을 보관 목록이 알리고 다시 보내므로(net.ts heldSave) 지금은 띠가 뜨지 않는다 — 셈이 같은지만 본다.
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { expect, test } from "@playwright/test";
import * as n from "../../web/src/shared/ui/net_lost";

interface Box { gone: boolean; dataset: Record<string, string>; querySelector: () => null }
let boxes: Box[] = [];
const G = globalThis as unknown as Record<string, unknown>, before = { document: G.document, location: G.location };
// 가짜 화면 · 주소는 이 파일의 시험 동안만 둔다(뒤에 도는 시험에 남기지 않음)
test.beforeAll(() => { G.document = { querySelectorAll: () => boxes.filter((b) => !b.gone) }; G.location = { hash: "#/a/class" }; });
test.afterAll(() => { for (const [k, v] of Object.entries(before)) if (v === undefined) delete G[k]; else G[k] = v; });

type Body = Record<string, unknown>;
const read = (f: string) => readFileSync(`${import.meta.dirname}/../../${f}`, "utf8");
const key = (action: string, body: Body) => JSON.stringify([action, "a", { ws: "a", ...body }]), wait = (ms = 3) => new Promise((r) => setTimeout(r, ms));
// api.ts 는 빌드 때 넣는 값을 읽어 여기서 그대로 부를 수 없다 — 판정 함수 둘만 떼어 진짜 코드로 본다
const api = read("web/src/shared/core/api.ts"), at = api.indexOf("const WROTE ="), known = api.indexOf("const lookedUp =");
const { notSaved, lookedUp } = new Function(`${stripTypeScriptTypes(api.slice(at, api.indexOf("\n}\n", at) + 2).replace("export function", "function"))}; ${stripTypeScriptTypes(api.slice(known, api.indexOf("\n", known)))}; return { notSaved, lookedUp };`)() as Record<"notSaved" | "lookedUp", (d: unknown) => boolean>;

const NET = "서버에 연결하지 못했습니다.", SAID = "가상 화면이 지은 글입니다.";
const left = () => boxes.filter((b) => !b.gone).map((b) => b.dataset.msg), band = () => n.lostSave()?.id;
const red = (msg: string) => { boxes.push({ gone: false, dataset: { msg, at: String(Date.now()), kind: "bad" }, querySelector: () => null }); };
/** 서버가 답하고 받지 않음 → 화면이 제 글로 붉게 알림(of = 그 자리가 saidAs 에 넘기는 대상 칸) */
async function no(id: string, of?: string[]): Promise<void> {
  await wait(); n.declineSave(id); n.saidAs(SAID, { of });
  red(SAID); await wait();
}
/** 답을 잃음 → 0.3초 뒤 띠(net.ts fail). 까닭만 적힌 알림은 띠가 대신하므로(bandSaid) 세우지 않는다 */
async function lose(id: string): Promise<void> { await wait(); n.refuseSave(id, NET, true); n.missSave(id, NET).band = true; await wait(); }
/** 답을 받음(api.ts send → net.ts done 과 같은 차례) */
async function answer(id: string, r: unknown): Promise<void> {
  await wait(); const start = performance.now();
  if (notSaved(r)) n.declineSave(id); else if (n.acceptSave(id, start)) for (const b of n.doneToasts() as unknown as Box[]) b.gone = true;
  if (lookedUp(r)) n.gotSave(id, start);
  await wait();
}
/** 서버 코드가 되묻는 답을 그대로 읽어 만든다: 그 자리에서 need_ack 이 빠지면 진다 */
function asks(file: string, kind: string): Body {
  const rows = read(`supabase/functions/api/areas/${file}`).split("\n").filter((x) => new RegExp(`return .*[{,] need_ack: true, ([a-z]+: [a-z]+, )?${kind}[:,}\\s]`).test(x));
  expect(rows.length, `${file}: 쓰지 않고 되묻는 답(need_ack · ${kind}) 자리 수`).toBe(1);
  return { ok: true, need_ack: true, [kind]: [{}] };
}
/** 모의고사 설정 칸의 알림이 넘기는 대상 칸(said_other.ts OF) */
const cellOf = (kind: string): string[] => { const m = new RegExp(`\\b${kind}: \\[([^\\]]*)\\]`).exec(read("web/src/areas/scores/said_other.ts")); expect(m, `said_other.ts OF.${kind}`).not.toBeNull(); return m![1]!.split(",").map((x) => x.trim().replaceAll('"', "")); };

const set = { term_id: 7, no: 1, ver: 3 }, trash = ["term_id", "no"];
const make = { term_id: 7, name: "가상 리포트", mocks_only: false, from: { term_id: 7, on: "2026-03-02", week: "1주" }, to: { term_id: 7, on: "2026-03-29", week: "4주" }, mock_ids: [1, 2], target: "all", class_ids: [], student_ids: [] };
const run = { run_id: 5, draft_ver: 2, force: false }, date = { id: 7, field: "date", value: "2026-03-25", from: "2026-02-25" }, max = { id: 7, field: "max", value: 5, from: 10, item_id: 3 };
const cls = { grade: "중1", stamp: "1", rows: [{ id: 1, name: "가상 B" }] }, nil = { avg_seen: "", took: "ask", took_seen: "" };
const att = { id: 5, ver: 2, values: { taker_name: "가상 나", grade: "중1", class_name: "가상 A", test_date: "2026-03-25" } };
const put = (client_key: string, class_name: string, was?: string[]) => ({ paper_id: 1, client_key, ...(was ? { was_keys: was } : {}), values: { taker_name: "가상", grade: "중1", class_name, test_date: null, mode: "sections", items: {}, sections: { a: 1 } } });
interface Place { what: string; act: string; file: string; kind: string; first: Body; again?: Body; sure: Body; of?: () => string[]; quiet?: true }
/** first = 처음 보낸 내용 · again = 다시 보낸 내용(없으면 처음과 같음) · sure = 물음에 답하고 보내는 내용(모두 화면 코드가 보내는 꼴) · quiet = 안 된 까닭을 창 · 칸 안에 적고 붉은 알림을 띄우지 않는 자리(되물을 때 남는지만 본다) */
const PLACES: Place[] = [
  { what: "AI 검수 확정", act: "anaAiConfirm", file: "analysis/ai_review.ts", kind: "todo", first: { ...run, acks: [], memo_ok: false }, sure: { ...run, acks: ["가상"], memo_ok: false } },
  { what: "리포트 저장(같은 범위의 리포트가 이미 있음)", act: "reportSetSave", file: "weekly/report_set.ts", kind: "dup", first: make, sure: { ...make, how: "merge", seen: [{ no: 2, ver: 1 }], sum: "가상" }, quiet: true },
  { what: "리포트 되살리기", act: "reportSetRestore", file: "weekly/report_trash.ts", kind: "dup", first: set, sure: { ...set, name: "가상 리포트(2)" }, of: () => trash },
  { what: "리포트 정말 삭제", act: "reportSetPurge", file: "weekly/report_trash.ts", kind: "ask", first: set, sure: { ...set, seen: "1|1|0" }, of: () => trash },
  { what: "진단 학생 기록 비우기(창을 연 사이 바뀜)", act: "bankRecordsClear", file: "bank/trash.ts", kind: "ask_now", first: { id: 5, name: "가상 시험지", seen: "가" }, sure: { id: 5, name: "가상 시험지", seen: "나" } },
  { what: "모의고사 시행일", act: "mockExamCell", file: "mock/setup.ts", kind: "regrade", first: { ...date, regrade: 0 }, sure: { ...date, regrade: 3 }, of: () => cellOf("exam") },
  { what: "모의고사 배점 줄이기", act: "mockItemCell", file: "mock/setup.ts", kind: "over", first: { ...max, cap: [] }, sure: { ...max, cap: [{ a: 1, who: "가상", score: 9 }] }, of: () => cellOf("item") },
  { what: "응시 기록 고치기(이은 응시의 이름)", act: "diagAttemptSave", file: "diag/attempts.ts", kind: "ask_link", first: { ...att, link: "ask" }, sure: { ...att, link: "cut" } },
  { what: "진단 점수 직접 넣기 고치기(이은 응시의 이름)", act: "diagManualSave", file: "diag/manual.ts", kind: "ask_link", first: { ...att, link: "ask" }, sure: { ...att, link: "keep" }, of: () => ["id"] },
  // 학급을 고쳐 다시 넣음: 답을 못 받은 앞 기록과 이름만 같으면 같은 학생인지 묻는다
  { what: "진단 점수 직접 넣기(같은 학생)", act: "diagManualSave", file: "diag/manual.ts", kind: "ask_same", first: put("k1", "가상 A"), again: put("k2", "가상 B", ["k1"]), sure: { ...put("k2", "가상 B", ["k1"]), same_student: true }, quiet: true },
  { what: "진단 점수 직접 넣기(다른 학생)", act: "diagManualSave", file: "diag/manual.ts", kind: "ask_same", first: put("k1", "가상 A"), again: put("k2", "가상 B", ["k1"]), sure: put("k3", "가상 B"), quiet: true },
  // 앞 저장이 들어가지 않은 것을 서버가 열쇠로 본 뒤에, 같은 이름 · 응시일 · 총점의 다른 기록이 있는지 묻는다
  { what: "진단 점수 직접 넣기(같은 기록이 이미 있음)", act: "diagManualSave", file: "diag/manual.ts", kind: "ask_dup", first: { ...put("k1", "가상 A"), dup_ok: false }, sure: { ...put("k1", "가상 A"), dup_ok: true }, quiet: true },
  // 점수를 치는 사이 다른 분이 시험지의 문항을 바꿈: 새 문항을 보이고 다시 누르게 한다
  { what: "진단 점수 직접 넣기(그사이 문항이 바뀜)", act: "diagManualSave", file: "diag/manual.ts", kind: "ask_items", first: { ...put("k1", "가상 A"), seen: { a: 1 }, dup_ok: false }, sure: { ...put("k1", "가상 A"), seen: { a: 1, b: 5 }, dup_ok: false }, quiet: true },
  // 목록을 받은 뒤 학생이 시작했거나 다른 분이 코드를 줌: 지금 상태를 알리고 다시 묻는다
  { what: "진단 코드 못 쓰게 하기(그사이 바뀜)", act: "diagSessionRevoke", file: "diag/sessions.ts", kind: "ask_now", first: { id: 5, ver: 1, want: 500 }, sure: { id: 5, ver: 2, want: 500 } },
  { what: "진단 이어하기 코드(그사이 바뀜)", act: "diagSessionResume", file: "diag/sessions.ts", kind: "ask_now", first: { id: 5, ver: 2, want: 500 }, sure: { id: 5, ver: 3, want: 500 } },
  { what: "진단 학급 목록(평균이 이미 있음)", act: "diagClassesSave", file: "bank/classes.ts", kind: "avg_ask", first: { ...cls, ...nil }, sure: { ...cls, ...nil, avg_seen: "가상" }, of: () => ["grade"] },
  { what: "진단 학급 목록(옛 이름으로 적힌 응시 — 함께 바꾸기)", act: "diagClassesSave", file: "bank/classes.ts", kind: "took_ask", first: { ...cls, ...nil }, sure: { ...cls, avg_seen: "", took: "move", took_seen: "가상" }, of: () => ["grade"] },
  { what: "진단 학급 목록(옛 이름으로 적힌 응시 — 그대로 두기)", act: "diagClassesSave", file: "bank/classes.ts", kind: "took_ask", first: { ...cls, ...nil }, sure: { ...cls, avg_seen: "", took: "keep", took_seen: "가상" }, of: () => ["grade"] },
];
test.beforeEach(() => { boxes = []; });
test.afterEach(async () => { for (let id = band(); id; id = band()) await answer(id, { ok: true }); await wait(1050); }); // 모르는 저장을 남기지 않음 · 1초 안의 것은 뒤 시험의 글에 이어진다(saidAs)
for (const { what, act, file, kind, first, again = first, sure, of, quiet } of PLACES) {
  test(`${what}: 답을 잃음 → 다시 보내 되물음 → 확인하고 저장`, async () => {
    const one = key(act, first), re = key(act, again), two = key(act, sure), ask = asks(file, kind);
    await no(one, of?.()); await lose(one);
    expect([band(), left()], "잃음: 띠와 앞 알림").toEqual([one, [SAID]]);
    await answer(re, { ok: true, conflict: true }); expect(band(), "되물은 것이 아니라 '다른 분이 고쳤다'는 답으로는 모름").toBe(one);
    await answer(re, ask); expect([band(), left()], "되물음: 띠는 걷히고 저장 안 됨 알림은 남음").toEqual([undefined, [SAID]]);
    await answer(two, { ok: true, ver: 4 }); expect(band(), "확인하고 저장").toBeUndefined();
    if (!quiet) expect(left(), "확인하고 저장되면 알림도 걷힘").toEqual([]);
  });
}
test("다른 대상을 되물은 답으로는 걷지 않음 · 되물은 뒤 확인한 저장의 답을 또 잃으면 다시 띠", async () => {
  const one = key("reportSetRestore", set), ask = asks("weekly/report_trash.ts", "dup"), sure = key("reportSetRestore", { ...set, name: "가상 리포트(2)" });
  await lose(one); await answer(key("reportSetRestore", { ...set, no: 2 }), ask); expect(band(), "다른 리포트").toBe(one);
  await answer(one, ask); expect(band()).toBeUndefined();
  await lose(sure); expect(band()).toBe(sure);
  await answer(one, ask); expect(band(), "처음 내용으로 되물은 것으로는 확인한 저장이 됐는지 모름").toBe(sure);
  await answer(sure, { ok: true, ver: 4 }); expect(band()).toBeUndefined();
});
// 확인 칸(무엇을 보고 눌렀는지 알리는 칸)만 다른 저장은 같은 저장이다(net_lost.ts SEND_KEYS). 서버가 오류로 막은 알림은 까닭 글 그대로 뜨고 대상 칸(saidAs of)이 없어, 내용이 같아야 걷힌다
const row = { id: 7, school_id: 1, grade_at: "중2", student_id: "가상", score: 90 }, kid = { record_file_id: 3, diagnose: true };
for (const [what, act, first, sure, more] of [
  ["리포트 정말 삭제(seen)", "reportSetPurge", set, { ...set, seen: "1|1|0" }, { ...set, no: 2, seen: "1|1|0" }],
  ["진단 학급 목록(avg_seen)", "diagClassesSave", { ...cls, ...nil }, { ...cls, ...nil, avg_seen: "가상" }, { ...cls, ...nil, rows: [{ id: 1, name: "가상 C" }], avg_seen: "가상" }],
  ["진단 학급 목록(took · took_seen)", "diagClassesSave", { ...cls, ...nil }, { ...cls, avg_seen: "", took: "move", took_seen: "가상" }, { ...cls, rows: [{ id: 1, name: "가상 C" }], avg_seen: "", took: "move", took_seen: "가상" }],
  ["내신 줄 더하기(ask_grade)", "naesinRowAdd", { ...row, ask_grade: true }, row, { ...row, student_id: "가상 둘" }],
  ["생기부 진단 시작(check)", "admDiagStart", { ...kid, check: true }, kid, { ...kid, record_file_id: 4 }],
] as [string, string, Body, Body, Body][]) {
  test(`서버가 오류로 막은 저장의 붉은 알림 — ${what}: 되물을 때 남고, 확인하고 저장되면 걷힘 · 다른 내용이 저장된 것으로는 남음`, async () => {
    n.refuseSave(key(act, first), SAID, false); red(SAID); await wait();
    await answer(key(act, first), { ok: true, need_ack: true }); expect(left(), "되물음").toEqual([SAID]);
    await answer(key(act, more), { ok: true, ver: 4 }); expect(left(), "다른 내용").toEqual([SAID]);
    await answer(key(act, sure), { ok: true, ver: 4 }); expect(left(), "확인하고 저장").toEqual([]);
  });
}
test("api.ts 는 두 판정을 따로 넘김: 되묻는 답 = 저장 안 됨 · 그러나 앞 저장은 아는 답", () => {
  expect(api).toContain("done(net, notSaved(r as Record<string, unknown>), lookedUp(r as Record<string, unknown>)");
  const see = (r: Body) => [notSaved(r), lookedUp(r)];
  expect(see({ ok: true, need_ack: true })).toEqual([true, true]);
  expect(see({ ok: true, conflict: true })).toEqual([true, false]);
  expect(see({ ok: true, ver: 2 })).toEqual([false, true]);
});
