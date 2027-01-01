// 저장이 안 되어 뜬 붉은 알림(오른쪽 아래)을, 같은 저장이 다시 되면 거두는가 — 셈만 브라우저 없이 본다(shared/ui/net_lost.ts refuseSave · acceptSave · doneToasts).
//   다른 저장의 알림 · 들어갔는지 모르는 값이 남은 알림 · 단추가 달린 알림 · 꼭 볼 알림은 두어야 한다. 화면에서 정말 그런지는 toast_done_screens.spec.ts. 이름 · 값은 모두 가상.
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { saidOther } from "../../web/src/areas/scores/said_other";
import * as n from "../../web/src/shared/ui/net_lost";

/** 알림 하나(가짜): 고르는 셈이 쓰는 것만 */
class Box {
  gone = false; dataset: Record<string, string>;
  constructor(msg: string, at: number, readonly has: { act?: boolean; keep?: boolean; focus?: boolean } = {}) { this.dataset = { msg, at: String(at), kind: "bad" }; }
  /** 화면 코드가 적은 :not(…) 조건에 걸리는가 — 조건이 코드에서 빠지면 그대로 골라져 시험이 진다 */
  out(not: string): boolean { return not === ".out" ? this.gone : not === "[data-keep]" ? !!this.has.keep : not === ":focus-within" ? !!this.has.focus : false; }
  querySelector(s: string): object | null { return s === ".toast-act" && this.has.act ? {} : null; }
}
let boxes: Box[] = [];
const G = globalThis as unknown as Record<string, unknown>;
// 가짜 창 값은 이 파일의 시험 동안만 둔다 — 남기면 같은 묶음에서 뒤에 도는 시험이 lit 을 읽다 진다(createTreeWalker is not a function)
const FAKE: Record<string, unknown> = { location: { hash: "#/a/scores" },
  document: { querySelectorAll: (sel: string) => { const nots = [...sel.matchAll(/:not\(([^)]*)\)/g)].map((x) => x[1]!); return boxes.filter((b) => !b.gone && !nots.some((n) => b.out(n))); } } };
test.beforeAll(() => { Object.assign(G, FAKE); });
test.afterAll(() => { for (const k of Object.keys(FAKE)) delete G[k]; });

type Body = Record<string, unknown>;
const key = (action: string, body: Body, ws = "a") => JSON.stringify([action, ws, body]);
const wait = (ms = 3) => new Promise((r) => setTimeout(r, ms));
function kit() {
  const left = () => boxes.filter((b) => !b.gone).map((b) => b.dataset.msg);
  return {
    left,
    /** 저장이 안 됨(unsure = 답을 못 받아 들어갔는지 모름) → 화면이 알림을 띄움(say = 알림 글, null = 알리지 않음) */
    async bad(id: string, msg: string, o: { unsure?: boolean; say?: string | null; has?: Box["has"] } = {}): Promise<void> {
      n.refuseSave(id, msg, !!o.unsure);
      const t = o.say === undefined ? msg : o.say, last = boxes.filter((b) => !b.gone).at(-1);
      if (t !== null) { if (last?.dataset.msg === t && !o.has) last.dataset.at = String(Date.now()); else boxes.push(new Box(t, Date.now(), o.has)); } // 잇달아 난 같은 글은 한 알림으로 합쳐진다(ui.ts toast)
      await wait();
    },
    /** 그 저장을 (다시) 보내 서버가 받음 */
    async ok(id: string, at = performance.now()): Promise<void> { await wait(); if (n.acceptSave(id, at)) for (const b of n.doneToasts() as unknown as Box[]) b.gone = true; },
  };
}
const NO = "가상 까닭으로 저장하지 못했습니다.", NET = "서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.";
test.beforeEach(() => { boxes = []; });

test("막힌 저장을 그대로 다시 눌러 되면 거둠 · 보낼 때마다 바뀌는 열쇠와 화면이 본 판은 달라도 같은 저장", async () => {
  const k = kit();
  await k.bad(key("가상1", { id: 1, on: true }), NO); await k.ok(key("가상1", { id: 1, on: true }));
  expect(k.left()).toEqual([]);
  await k.bad(key("가상2", { track_id: 1, kind: "ps", req: "r1" }), NO, { say: `질문을 만들지 못했습니다: ${NO}` }); await k.ok(key("가상2", { track_id: 1, kind: "ps", req: "r2" }));
  expect(k.left(), "까닭을 앞말과 함께 적은 알림").toEqual([]);
  await k.bad(key("가상3", { items: [{ id: 1, ver: 2 }] }), NO); await k.ok(key("가상3", { items: [{ id: 1, ver: 3 }] }));
  expect(k.left()).toEqual([]);
});
test("값을 고쳐 다시 저장한 것: 같은 칸 · 같은 줄이면 거두고, 다른 칸 · 다른 학생이면 둠", async () => {
  const k = kit(), cell = (attempt: number, field: string, value: string) => key("가상칸", { id: 7, attempt_id: attempt, field, value, from: "" });
  await k.bad(cell(1, "kor", "900"), NO);
  await k.ok(cell(2, "kor", "90")); expect(k.left(), "다른 학생").toEqual([NO]);
  await k.ok(cell(1, "eng", "90")); expect(k.left(), "다른 칸").toEqual([NO]);
  await k.ok(cell(1, "kor", "90")); expect(k.left(), "같은 칸").toEqual([]);
  await k.bad(key("가상줄", { id: 3, ver: 1, name: "가상" }), NO);
  await k.ok(key("가상줄", { id: 4, ver: 1, name: "가상둘" })); expect(k.left(), "다른 줄").toEqual([NO]);
  await k.ok(key("가상줄", { id: 3, ver: 1, name: "가상둘" })); expect(k.left(), "같은 줄").toEqual([]);
});
test("같은 글로 안 된 저장이 둘이면 둘 다 되어야 거둠(알림이 하나로 합쳐져도) · 다른 작업공간은 다른 저장", async () => {
  const k = kit(), a = key("가상4", { id: 1 }), b = key("가상4", { id: 2 });
  await k.bad(a, NO); await k.bad(b, NO); expect(boxes.length, "하나로 합쳐짐").toBe(1);
  await k.ok(a); expect(k.left()).toEqual([NO]);
  await k.ok(key("가상4", { id: 2 }, "b")); expect(k.left(), "다른 작업공간").toEqual([NO]);
  await k.ok(b); expect(k.left()).toEqual([]);
});
test("저장과 제출이 같은 글로 안 됨: 저장만 되면 두고, 제출까지 되어야 거둠", async () => {
  const k = kit(), it = { label: "가상 문항", content: "가상 글", ver: 1 };
  const save = key("stuEssaySave", { token: "가상", items: [it] }), submit = key("stuEssaySubmit", { token: "가상", school: "가상고", items: [it] });
  await k.bad(save, NET, { unsure: true }); await k.bad(submit, NET, { unsure: true });
  await k.ok(save); expect(k.left(), "제출됐는지는 모름").toEqual([NET]);
  await k.ok(submit); expect(k.left()).toEqual([]);
});
test("들어갔는지 모르는 저장: 새 열쇠로 하나 더 넣은 것으로는 두고, 바로 그 저장 · 앞 열쇠를 들고 고친 저장이 되면 거둠", async () => {
  const k = kit(), make = (note: string, client_key: string, was_keys?: string[]) => key("가상글", { student_id: 1, note, client_key, ...(was_keys ? { was_keys } : {}) });
  await k.bad(make("가", "k1"), NET, { unsure: true });
  await k.ok(make("나", "k2")); expect(k.left(), "다른 글").toEqual([NET]);
  await k.ok(make("가", "k3")); expect(k.left(), "같은 글이라도 새 열쇠면 앞 것이 들어갔는지 여전히 모름").toEqual([NET]);
  await k.ok(make("다", "k4", ["k1"])); expect(k.left(), "앞 열쇠를 들고 고침").toEqual([]);
  await k.bad(make("라", "k5"), NET, { unsure: true }); await k.ok(make("라", "k5")); expect(k.left()).toEqual([]);
  await k.bad(make("마", "k6"), NO); await k.ok(make("마", "k7")); expect(k.left(), "서버가 막은 것은 안 들어간 것이 확실함").toEqual([]);
});
test("화면이 까닭 대신 제 글로 알린 것(saidAs): 그 저장이 되면 거두고, 다른 저장이 되면 둠", async () => {
  const k = kit(), MOVED = "다른 분이 과목 순서를 먼저 바꿨습니다. 최신 목록을 불러옵니다.";
  const move = (id: number, dir: string, over: number) => key("naesinSubjectMove", { center_id: 1, id, dir, over }), note = (name: string, text: string) => key("anaUnitNoteSave", { subject: "가상과목", level: "중", name, note: text });
  const tell = async (id: string, text: string, unsure = false) => { n.refuseSave(id, NO, unsure); expect(n.saidAs(text, { why: NO }), "글은 그대로").toBe(text); boxes.push(new Box(text, Date.now())); await wait(); };
  await tell(move(3, "up", 2), MOVED);
  await k.ok(move(4, "up", 3)); expect(k.left(), "다른 과목").toEqual([MOVED]);
  await k.ok(move(3, "down", 4)); expect(k.left(), "다른 쪽으로").toEqual([MOVED]);
  await k.ok(move(3, "up", 5)); expect(k.left(), "새 차례에서 같은 과목을 같은 쪽으로(옆 과목은 달라짐)").toEqual([]);
  const said = "가상 단원 설명을 저장하지 못했습니다.";
  await tell(note("가상 단원", "가"), said, true);
  await k.ok(note("가상 단원 둘", "가")); expect(k.left(), "다른 단원").toEqual([said]);
  await k.ok(note("가상 단원", "가")); expect(k.left(), "[다시 저장]").toEqual([]);
  const up = (dup: boolean) => key("anaAiStart", { exam: "가상", files: [{ seq: 1, size: 9 }], dup_ok: dup });
  await tell(up(false), "이미 등록된 시험입니다."); await k.ok(up(true)); expect(k.left(), "확인하고 다시 올림").toEqual([]);
  // 같은 까닭으로 둘이 함께 안 됐으면 어느 것의 글인지 모른다: 둘 다 되어야 거둔다
  n.refuseSave(move(7, "up", 6), NO, false); await tell(move(8, "up", 7), MOVED);
  await k.ok(move(8, "up", 7)); expect(k.left()).toEqual([MOVED]);
  await k.ok(move(7, "up", 6)); expect(k.left()).toEqual([]);
});
/** 서버가 200 으로 답하며 받지 않음(net.ts done 이 적어 둠) → 화면이 제 글로 알림 */
const declined = async (id: string, text: string, of?: string[]) => { n.declineSave(id); boxes.push(new Box(n.saidAs(text, { of }), Date.now())); await wait(); };
test("서버가 받지 않았다고 답한 것(까닭 글 없음): 화면이 글을 이어 주면 같은 저장이 될 때 거두고, 이어 주지 않은 글은 둠", async () => {
  const k = kit(), SAID = "그사이 다른 분이 고쳤습니다. 다시 확인해 주세요.", row = (id: number, ver: number, name: string) => key("가상줄", { id, ver, name });
  await declined(row(1, 1, "가"), SAID);
  await k.ok(row(2, 1, "가")); expect(k.left(), "다른 줄").toEqual([SAID]);
  await k.ok(row(1, 2, "나")); expect(k.left(), "새 판을 받아 고쳐 저장").toEqual([]);
  await declined(key("anaDelete", { exam: "가상", base: 1, base_id: 5 }), SAID); await k.ok(key("anaDelete", { exam: "가상", base: 2, base_id: 5 })); expect(k.left(), "새로 본 판으로 다시").toEqual([]);
  const name = (from: string) => key("가상이름", { center_id: 1, display_name: "가상관", from });
  await declined(name("옛"), SAID); await k.ok(name("새")); expect(k.left(), "화면이 본 앞 값만 달라짐").toEqual([]);
  n.declineSave(row(3, 1, "가")); boxes.push(new Box(SAID, Date.now())); await wait(); await k.ok(row(3, 1, "가")); expect(k.left(), "이어 주지 않은 글").toEqual([SAID]);
  boxes = []; await wait(1050); // 이어 주지 않은 것이 아래 글에 걸리지 않게(1초 안의 것을 잇는다)
  await declined(row(4, 1, "가"), "가상 글 하나"); await declined(row(5, 1, "가"), "가상 글 둘"); // 잇달아 난 둘은 저마다 제 글로
  await k.ok(row(5, 2, "가")); expect(k.left()).toEqual(["가상 글 하나"]); await k.ok(row(4, 2, "가")); expect(k.left()).toEqual([]);
});
test("AI 검수 [확정 저장]에 확인할 것이 남았다는 답(need_ack): 저장됨으로 세지 않고, 확인한 뒤 다시 확정해 되면 거둠", async () => {
  // api.ts 는 빌드 때 넣는 값을 읽어 여기서 그대로 부를 수 없다 — 판정 함수만 떼어 진짜 코드로 본다
  const src = readFileSync(`${import.meta.dirname}/../../web/src/shared/core/api.ts`, "utf8"), from = src.indexOf("const WROTE ="), to = src.indexOf("\n}\n", from) + 2;
  const notSaved = new Function(`${stripTypeScriptTypes(src.slice(from, to).replace("export function", "function"))}; return notSaved;`)() as (d: unknown) => boolean;
  const k = kit(), confirm = (draft_ver: number, acks: string[], run_id = 9) => key("anaAiConfirm", { ws: "a", run_id, draft_ver, force: false, acks }), SAID = "확인할 것이 1개 남았습니다. 확인한 뒤 다시 [확정 저장]을 눌러 주세요.";
  expect([{ ok: true, need_ack: true, todo: ["가상"] }, { ok: true, conflict: true }, { ok: true, need_ack: false, n: 3 }, { ok: true, n: 3 }].map(notSaved)).toEqual([true, true, false, false]);
  /** net.ts done 과 같은 갈래: 저장 안 함이면 적어 두고, 저장됨이면 거둔다 */
  const answer = async (id: string, r: unknown) => { if (notSaved(r)) await declined(id, SAID); else await k.ok(id); };
  await answer(confirm(3, []), { ok: true, need_ack: true, todo: ["가상"] }); expect(k.left()).toEqual([SAID]);
  await answer(confirm(3, [], 10), { ok: true, n: 3 }); expect(k.left(), "다른 시험의 확정").toEqual([SAID]);
  await answer(confirm(4, ["가상"]), { ok: true, n: 3 }); expect(k.left(), "새 판에서 확인하고 다시 확정").toEqual([]);
});
test("대상 칸(of)을 적은 자리: 값이 달라도 대상이 같으면 거두고, 대상이 다르거나 들어갔는지 모르는 저장이면 둠", async () => {
  const k = kit(), SAID = "그사이 다른 분이 이 학년의 학급 평균을 고쳤습니다.", avg = (grade: string, rows: unknown[], stamp: string) => key("diagClassAvgSave", { grade, stamp, rows });
  const A = [{ class_name: "가상1반", v: 70 }], B = [...A, { class_name: "가상2반", v: 80 }];
  await declined(avg("중1", A, "1"), SAID, ["grade"]);
  await k.ok(avg("중2", A, "1")); expect(k.left(), "다른 학년").toEqual([SAID]);
  await k.ok(key("diagClassAvgSave", { grade: "중1", stamp: "2", rows: B }, "b")); expect(k.left(), "다른 작업공간").toEqual([SAID]);
  await k.ok(avg("중1", B, "2")); expect(k.left()).toEqual([]);
  await declined(avg("중1", A, "1"), SAID); await k.ok(avg("중1", B, "2")); expect(k.left(), "대상을 적지 않으면 값이 다른 것은 모름").toEqual([SAID]);
  boxes = []; n.refuseSave(avg("중1", A, "1"), NET, true); boxes.push(new Box(n.saidAs("가상 답 끊김 글", { why: NET, of: ["grade"] }), Date.now())); await wait();
  await k.ok(avg("중1", B, "2")); expect(k.left(), "들어갔는지 모르는 저장은 대상만으로 거두지 않음").toEqual(["가상 답 끊김 글"]);
  await k.ok(avg("중1", A, "1")); expect(k.left()).toEqual([]);
  await declined(key("가상대상", { rows: [1] }), SAID, ["grade"]); await k.ok(key("가상대상", { rows: [2] })); expect(k.left(), "그 칸이 없으면 대상을 모름").toEqual([SAID]);
});
test("대상 칸(of)의 조건: 칸 하나씩 보내는 자리에서는 칸 이름까지 적어야 다른 칸의 저장이 안 들어간 칸의 알림을 거두지 않음", async () => {
  const k = kit(), SAID = "그사이 다른 분이 이 칸을 바꿨습니다.", cell = (attempt_id: number, field: string, value: string) => key("가상칸하나", { attempt_id, field, value });
  await declined(cell(1, "kor", "90"), SAID, ["attempt_id", "field"]);
  await k.ok(cell(1, "eng", "80")); expect(k.left(), "같은 학생의 다른 칸").toEqual([SAID]);
  await k.ok(cell(2, "kor", "80")); expect(k.left(), "다른 학생의 같은 칸").toEqual([SAID]);
  await k.ok(cell(1, "kor", "95")); expect(k.left(), "그 칸").toEqual([]);
});
test("모의고사(다른 시험으로 옮긴 뒤 안 된 칸): 점수 · 학년 · 설정 칸을 돌아와 다시 저장해 되면 거두고, 옆 칸이 되면 둠", async () => {
  const k = kit(), red = async (id: string, what: Parameters<typeof saidOther>[1]) => { boxes = []; n.declineSave(id); boxes.push(new Box(saidOther("가상 칸", what), Date.now())); await wait(); };
  // 보내는 글은 input_save.ts · setup_save.ts 의 put 과 같은 꼴(cap · regrade = 물어 본 뒤 함께 보내는 것이라 처음과 다르다)
  const score = (attempt_id: number, item_id: number, value: string, from: number | null) => key("mockCell", { ws: "a", id: 7, attempt_id, item_id, value, from, soft: true });
  await red(score(1, 11, "9", null), "score"); const SAID = k.left();
  expect(SAID).toEqual(["가상 칸: 그사이 다른 분이 이 칸을 바꿔 저장하지 않았습니다."]);
  await k.ok(score(1, 12, "9", null)); await k.ok(score(2, 11, "9", null)); expect(k.left(), "다른 문항 · 다른 학생").toEqual(SAID);
  await k.ok(score(1, 11, "8", 5)); expect(k.left(), "그 칸").toEqual([]);
  const exam = (id: number, field: string, value: unknown, more = {}) => key("mockExamCell", { ws: "a", id, field, value, from: "가", ...more });
  await red(exam(7, "date", "2047-03-01", { regrade: 0 }), "exam");
  await k.ok(exam(7, "title", "가상")); await k.ok(exam(8, "date", "2047-03-01", { regrade: 0 })); expect(k.left(), "같은 시험의 다른 칸 · 다른 시험의 같은 칸").toEqual(SAID);
  await k.ok(exam(7, "date", "2047-03-02", { regrade: 3 })); expect(k.left(), "학년을 물어 보고 저장").toEqual([]);
  for (const [what, action, no] of [["item", "mockItemCell", "item_id"], ["cutoff", "mockCutoffCell", "cutoff_id"]] as const) {
    const cell = (row: number, field: string, more = {}) => key(action, { ws: "a", id: 7, field, value: 5, from: 10, [no]: row, ...more });
    await red(cell(3, "max", { cap: [] }), what);
    await k.ok(cell(4, "max", { cap: [] })); await k.ok(cell(3, "area")); expect(k.left(), `${what}: 다른 줄 · 다른 칸`).toEqual(SAID);
    await k.ok(cell(3, "max", { cap: [{ a: 1, who: "가상", score: 9 }] })); expect(k.left(), `${what}: 그 칸`).toEqual([]);
  }
  // 배점을 줄일 때 서버가 쓰지 않고 먼저 묻는 답(need_ack + over): 옮긴 뒤라 알림으로 알린 것도, 맞추고 저장하면 거둠
  const max = (cap: unknown[]) => key("mockItemCell", { ws: "a", id: 7, field: "max", value: 5, from: 10, item_id: 3, cap }), OV = "줄인 배점보다 큰 점수가 있어 저장하지 않았습니다.";
  boxes = []; n.declineSave(max([])); boxes.push(new Box(saidOther("가상 칸", "item", undefined, OV), Date.now())); await wait();
  expect(k.left()).toEqual([`가상 칸: ${OV}`]); await k.ok(max([{ a: 1, who: "가상", score: 9 }])); expect(k.left()).toEqual([]);
  // 학년: 서버가 판이 다르다고 오류로 막음 → 까닭으로 잇는다. 지금 값을 다시 받느라 1초가 넘게 걸려도(글은 먼저 이어 둠) 그 학생의 학년이 저장되면 거둠
  const grade = (attempt_id: number, ver: number, g: string) => key("mockTakerSave", { ws: "a", id: 7, attempt_id, ver, grade: g }), WHY = "가상 판 다름";
  boxes = []; n.refuseSave(grade(1, 1, "중1"), WHY, false); const said = saidOther("가상 칸", "grade", WHY); await wait(1050); boxes.push(new Box(said, Date.now())); await wait();
  await k.ok(grade(2, 1, "중1")); await k.ok(score(1, 11, "7", 8)); expect(k.left(), "다른 학생의 학년 · 그 학생의 점수").toEqual(SAID);
  await k.ok(grade(1, 2, "중2")); expect(k.left()).toEqual([]);
});
test("단추가 달린 알림 · 꼭 볼 알림 · 커서가 든 알림은 저장이 되어도 둠", async () => {
  const k = kit();
  for (const [i, has] of [{ act: true }, { keep: true }, { focus: true }].entries()) {
    boxes = []; const id = key("가상5", { id: 10 + i });
    await k.bad(id, NO, { has }); await k.ok(id);
    expect(k.left(), JSON.stringify(has)).toEqual([NO]);
  }
});
test("어느 저장의 것인지 모르는 알림은 둠: 까닭이 없는 글 · 저장이 안 되기 전에 난 같은 글 · 같은 글로 못 받은 읽기가 남음 · 이름뿐인 요청", async () => {
  const k = kit();
  await k.bad(key("가상6", { id: 1 }), NO, { say: "가상 화면이 지은 글" }); await k.ok(key("가상6", { id: 1 })); expect(k.left()).toEqual(["가상 화면이 지은 글"]);
  boxes = [new Box(NO, Date.now())]; await wait(); await k.bad(key("가상7", { id: 1 }), NO, { say: null }); await k.ok(key("가상7", { id: 1 })); expect(k.left(), "먼저 난 알림").toEqual([NO]);
  boxes = []; await k.bad(key("가상8", { id: 1 }), NET); n.missRead(key("가상읽기", {}), NET, "read"); await k.ok(key("가상8", { id: 1 })); expect(k.left(), "못 받은 읽기").toEqual([NET]);
  n.gotRead(key("가상읽기", {}), performance.now() + 1);
  boxes = []; await k.bad("가상UploadUrl", NO); await k.ok("가상UploadUrl"); expect(k.left(), "내용을 가르지 못하는 요청").toEqual([NO]);
});
test("이미 닫은 알림의 저장은 뒤에 난 같은 글 알림을 막지 않음 · 안 되기 전에 시작한 저장의 답으로는 거두지 않음", async () => {
  const k = kit();
  await k.bad(key("가상9", { id: 1 }), NO); boxes[0]!.gone = true; await wait(1050); // 1초 안의 것은 알림이 아직 안 떴을 수 있어 남겨 둔다
  const early = performance.now(); await wait();
  await k.bad(key("가상9", { id: 2 }), NO);
  await k.ok(key("가상9", { id: 2 }), early); expect(k.left(), "앞서 시작한 요청").toEqual([NO]);
  await k.ok(key("가상9", { id: 2 })); expect(k.left()).toEqual([]);
});
