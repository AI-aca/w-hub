// 온라인 진단 · 일일보고 · 실전특강 주간 기록에서 서버가 200 으로 답하며 받지 않아(그사이 다른 분이 고침) 뜬 붉은 알림 — 자리마다 무엇이 같으면 '같은 것을 다시 저장함'인지(브라우저 없이, 화면이 보내는 내용 그대로).
//   같은 것을 새로 받은 판으로 다시 저장해 되면 거두고, 다른 줄 · 다른 학년이 된 것으로는 둔다. 이름 · 값은 모두 가상.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import * as n from "../../web/src/shared/ui/net_lost";

class Box { gone = false; dataset: Record<string, string>; constructor(msg: string) { this.dataset = { msg, at: String(Date.now()), kind: "bad" }; } querySelector(): null { return null; } }
let boxes: Box[] = [];
const G = globalThis as unknown as Record<string, unknown>;
// 가짜 창 값은 이 파일의 시험 동안만 둔다 — 남기면 같은 묶음에서 뒤에 읽히는 시험이 lit 을 읽다 진다(createTreeWalker is not a function)
const FAKE: Record<string, unknown> = { location: { hash: "#/b/diag" }, document: { querySelectorAll: () => boxes.filter((b) => !b.gone) } };
test.beforeAll(() => { Object.assign(G, FAKE); });
test.afterAll(() => { for (const k of Object.keys(FAKE)) delete G[k]; });
type Body = Record<string, unknown>;
type Call = [action: string, body: Body];
const key = ([action, body]: Call) => JSON.stringify([action, "b", body]);
const wait = () => new Promise((r) => setTimeout(r, 3));

/** name = 자리 · no = 받지 않은 저장 · other = 다른 것의 저장들(알림을 둠) · again = 같은 것을 다시 저장함(알림을 거둠)
 *  of = 자리가 적은 대상 칸(saidAs) · whole = 값을 보지 않고 대상만으로 같은 저장이라고 보아도 되는 까닭(총괄 2027-01-01: 그 대상의 것을 한 번에 모두 보내는 자리에서만. 칸 하나씩 보내는 자리는 칸 이름까지 대상) */
interface Site { name: string; no: Call; other: Call[]; again: Call; of?: string[]; whole?: string }
const score = { listening: "1", reading: null, total: "1" };
const SITES: Site[] = [
  { name: "응시 기록 하나 되살리기(attempts 123)", no: ["diagAttemptDelete", { id: 1, ver: 2, restore: true }], other: [["diagAttemptDelete", { id: 2, ver: 2, restore: true }], ["diagAttemptDelete", { id: 1, ver: 3 }]], again: ["diagAttemptDelete", { id: 1, ver: 3, restore: true }] },
  { name: "응시 기록 여럿 삭제(168)", no: ["diagAttemptDelete", { items: [{ id: 1, ver: 2 }, { id: 2, ver: 1 }], restore: false }], other: [["diagAttemptDelete", { items: [{ id: 1, ver: 3 }], restore: false }]], again: ["diagAttemptDelete", { items: [{ id: 1, ver: 3 }, { id: 2, ver: 1 }], restore: false }] },
  { name: "응시 기록 고치기(199)", no: ["diagAttemptSave", { id: 1, ver: 2, values: { taker_name: "가상", grade: "중2", class_name: "", test_date: null } }], other: [["diagAttemptSave", { id: 2, ver: 2, values: { taker_name: "가상", grade: "중2", class_name: "", test_date: null } }]], again: ["diagAttemptSave", { id: 1, ver: 3, values: { taker_name: "가상둘", grade: "중2", class_name: "가상반", test_date: null } }] },
  { name: "묶음 삭제(bundle 42)", no: ["bankBundleDelete", { id: 1, ver: 2, taking: 0 }], other: [["bankBundleDelete", { id: 2, ver: 2, taking: 0 }]], again: ["bankBundleDelete", { id: 1, ver: 3, taking: 2 }] },
  { name: "시험지 삭제(papers 36)", no: ["bankPaperDelete", { id: 1, ver: 2, taking: 0 }], other: [["bankPaperDelete", { id: 2, ver: 2, taking: 0 }]], again: ["bankPaperDelete", { id: 1, ver: 3, taking: 1 }] },
  { name: "문항 옮기기(questions 38)", no: ["bankQuestionMove", { id: 1, ver: 2, over: 5, dir: "down", to: 3, taking: 0 }], other: [["bankQuestionMove", { id: 2, ver: 2, over: 5, dir: "down", to: 3, taking: 0 }]], again: ["bankQuestionMove", { id: 1, ver: 3, over: 4, dir: "up", to: 2, taking: 0 }] },
  { name: "채점(grading 116): 그분이 고친 문항은 빠지고 점수를 고침", of: ["attempt_id"],
    whole: "대상 = 응시. 고친 문항만 보내지만 [저장] · [확정]은 그 응시에서 아직 저장하지 않은 점수를 늘 모두 보낸다. AI 채점 뒤 바로 확정하는 저장만 점수를 싣지 않는데, 그때 친 점수가 남았으면 화면이 '아직 저장 전입니다'를 새로 알린다(grading.ts more)", no: ["diagGradeSave", { attempt_id: 1, ver: 2, scores: { 11: 1, 12: 3 }, confirm: false }], other: [["diagGradeSave", { attempt_id: 2, ver: 2, scores: { 11: 1, 12: 3 }, confirm: false }], ["diagGradeAi", { attempt_id: 1 }]], again: ["diagGradeSave", { attempt_id: 1, ver: 3, scores: { 12: 2 }, confirm: false }] },
  { name: "점수 직접 넣은 기록 고치기(manual 181)", of: ["id"], whole: "대상 = 기록(id). 이름 · 학급 · 점수를 모두 보낸다", no: ["diagManualSave", { id: 1, ver: 2, values: { taker_name: "가상", mode: "items", items: { 11: 1 }, sections: {} } }], other: [["diagManualSave", { id: 2, ver: 2, values: { taker_name: "가상", mode: "items", items: { 11: 1 }, sections: {} } }]], again: ["diagManualSave", { id: 1, ver: 3, values: { taker_name: "가상", mode: "sections", items: {}, sections: { reading: 1 } } }] },
  { name: "이름 등만 고치기(manual 202)", no: ["diagAttemptSave", { id: 1, ver: 2, values: { taker_name: "가상", grade: "중2", class_name: "", test_date: null } }], other: [["diagAttemptSave", { id: 3, ver: 2, values: { taker_name: "가상", grade: "중2", class_name: "", test_date: null } }]], again: ["diagAttemptSave", { id: 1, ver: 3, link: "keep", values: { taker_name: "가상", grade: "중3", class_name: "", test_date: null } }] },
  { name: "성적표의 [학급 저장](report_below 60)", no: ["diagAttemptSave", { id: 1, ver: 2, values: { class_name: "가상A반" } }], other: [["diagAttemptSave", { id: 2, ver: 2, values: { class_name: "가상A반" } }]], again: ["diagAttemptSave", { id: 1, ver: 3, values: { class_name: "가상B반" } }] },
  { name: "학급 평균(settings_avg 155 · 160)", of: ["grade"], whole: "대상 = 학년. 그 학년 학급 모두의 평균을 보낸다", no: ["diagClassAvgSave", { grade: "중2", stamp: "s1", rows: [{ class_name: "가상A반", ...score }] }], other: [["diagClassAvgSave", { grade: "중3", stamp: "s1", rows: [{ class_name: "가상A반", ...score }] }]], again: ["diagClassAvgSave", { grade: "중2", stamp: "s2", rows: [{ class_name: "가상A반", ...score, total: "2" }] }] },
  { name: "학급 목록(settings_classes 98 · 106)", of: ["grade"], whole: "대상 = 학년. 그 학년 학급 목록을 모두 보낸다", no: ["diagClassesSave", { grade: "중2", stamp: "s1", rows: [{ id: 1, name: "가상A반" }], avg_seen: "" }], other: [["diagClassesSave", { grade: "중3", stamp: "s1", rows: [{ id: 1, name: "가상A반" }], avg_seen: "" }]], again: ["diagClassesSave", { grade: "중2", stamp: "s2", rows: [{ id: 1, name: "가상B반" }], avg_seen: "x" }] },
  { name: "일일보고 [오지 않음](save 231)", no: ["dailyPreClose", { id: 1, ver: 2 }], other: [["dailyPreClose", { id: 2, ver: 2 }], ["dailyEntryDelete", { id: 1, ver: 3 }]], again: ["dailyPreClose", { id: 1, ver: 3 }] },
  { name: "일일보고 기준값 고치기(setup 232)", no: ["dailyBaselineSave", { ws: "b", id: 1, ver: 2, day: "2026-03-01", regular: 1, special: 0, separate: 0, memo: "" }], other: [["dailyBaselineSave", { ws: "b", id: 2, ver: 2, day: "2026-03-01", regular: 1, special: 0, separate: 0, memo: "" }]], again: ["dailyBaselineSave", { ws: "b", id: 1, ver: 3, day: "2026-03-01", regular: 2, special: 0, separate: 0, memo: "" }] },
  { name: "일일보고 기준값 삭제(setup 248)", no: ["dailyBaselineDelete", { ws: "b", id: 1, ver: 2 }], other: [["dailyBaselineDelete", { ws: "b", id: 2, ver: 2 }]], again: ["dailyBaselineDelete", { ws: "b", id: 1, ver: 3 }] },
  { name: "주간 기록의 점수 칸(week_state 231)", of: ["term_id", "subject_id", "student_id", "no"], whole: "대상 = 칸 하나(학기 · 과목 · 학생 · 회). 그 칸의 점수를 보낸다", no: ["reviewSave", { term_id: 1, subject_id: 2, student_id: "s1", no: 1, from: { score: null }, score: 80 }],
    other: [["reviewSave", { term_id: 1, subject_id: 2, student_id: "s1", no: 2, from: { score: null }, score: 80 }], ["reviewSave", { term_id: 1, subject_id: 2, student_id: "s2", no: 1, from: { score: null }, score: 80 }], ["reviewSave", { term_id: 1, subject_id: 3, student_id: "s1", no: 1, from: { score: null }, score: 80 }]],
    again: ["reviewSave", { term_id: 1, subject_id: 2, student_id: "s1", no: 1, from: { score: 70 }, score: 90, session_id: 5 }] },
];
/** 끊겨서 들어갔는지 모르는 저장(setup 138): 제 글로 알린 뒤 머리의 '저장 안 됨'을 눌러 바로 그것을 다시 보냄 */
test("일일보고 설정이 끊겨 못 저장됨(setup 138): 다시 보내 되면 거두고, 다른 설정이 된 것으로는 둠", async () => {
  const NET = "서버에 연결하지 못했습니다.", one: Call = ["dailySettingsSave", { ws: "b", ver: 3, goal: "10" }];
  n.refuseSave(key(one), NET, true); boxes.push(new Box(n.saidAs("목표를 저장하지 못했습니다.", { why: NET }))); await wait();
  const ok = async (c: Call) => { await wait(); if (n.acceptSave(key(c), performance.now())) for (const b of n.doneToasts() as unknown as Box[]) b.gone = true; };
  await ok(["dailySettingsSave", { ws: "b", ver: 3, memo: "가상" }]); expect(boxes.filter((b) => !b.gone).length).toBe(1);
  await ok(one); expect(boxes.filter((b) => !b.gone).length).toBe(0);
});
const SAID = "그사이 다른 분이 고쳤습니다. 가상 알림";
test.beforeEach(() => { boxes = []; });
for (const s of SITES) test(s.name, async () => {
  n.declineSave(key(s.no)); boxes.push(new Box(n.saidAs(SAID, { of: s.of }))); await wait();
  const ok = async (c: Call) => { await wait(); if (n.acceptSave(key(c), performance.now())) for (const b of n.doneToasts() as unknown as Box[]) b.gone = true; };
  for (const c of s.other) { await ok(c); expect(boxes.filter((b) => !b.gone).length, `다른 것: ${JSON.stringify(c)}`).toBe(1); }
  await ok(s.again); expect(boxes.filter((b) => !b.gone).length, "같은 것을 다시 저장함").toBe(0);
});
/** 나머지 칸(출결 · 지각 …)은 서버가 오류로 막는다 — 까닭으로 잇고, 칸 이름까지 같아야 같은 저장 */
test("주간 기록의 기록 칸(week_state 231): 같은 칸이 저장되면 거두고, 같은 학생의 다른 칸으로는 둠", async () => {
  const WHY = "이 칸을 그사이 다른 분이 바꿨습니다.", cell = (student_id: string, field: string, value: string): Call => ["recordSave", { session_id: 1, class_id: 2, student_id, field, value, from: null }];
  n.refuseSave(key(cell("s1", "nt", "1")), WHY, false); boxes.push(new Box(n.saidAs(SAID, { why: WHY }))); await wait();
  const ok = async (c: Call) => { await wait(); if (n.acceptSave(key(c), performance.now())) for (const b of n.doneToasts() as unknown as Box[]) b.gone = true; };
  for (const c of [cell("s1", "beh", "1"), cell("s2", "nt", "1")]) { await ok(c); expect(boxes.filter((b) => !b.gone).length).toBe(1); }
  await ok(cell("s1", "nt", "2")); expect(boxes.filter((b) => !b.gone).length).toBe(0);
});
/** 화면 코드가 적은 대상 칸이 위 표와 같은지 — 한쪽만 고치면 여기서 짐 */
test("자리마다 적은 대상 칸 = 위 표", () => {
  const src = (f: string) => readFileSync(`${import.meta.dirname}/../../web/src/areas/${f}`, "utf8"), of = (f: string) => [...src(f).matchAll(/\bof: (\[[^\]]+\])/g)].map((m) => m[1]!.replaceAll(" ", ""));
  const want: Record<string, string[]> = { "diag/grading.ts": ['["attempt_id"]'], "diag/manual.ts": ['["id"]'], "diag/settings_avg.ts": ['["grade"]', '["grade"]'], "diag/settings_classes.ts": ['["grade"]', '["grade"]'], "class/week_state.ts": ['["term_id","subject_id","student_id","no"]'] };
  for (const [f, w] of Object.entries(want)) expect(of(f), f).toEqual(w);
});
