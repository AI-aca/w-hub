// 저장이 안 되어 뜬 붉은 알림(오른쪽 아래)을, 같은 저장이 다시 되면 거두는가 — 셈만 브라우저 없이 본다(shared/ui/net_lost.ts refuseSave · acceptSave · doneToasts).
//   다른 저장의 알림 · 들어갔는지 모르는 값이 남은 알림 · 단추가 달린 알림 · 꼭 볼 알림은 두어야 한다. 화면에서 정말 그런지는 toast_done_screens.spec.ts. 이름 · 값은 모두 가상.
import { expect, test } from "@playwright/test";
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
G.location ??= { hash: "#/a/scores" };
G.document ??= { querySelectorAll: (sel: string) => { const nots = [...sel.matchAll(/:not\(([^)]*)\)/g)].map((x) => x[1]!); return boxes.filter((b) => !b.gone && !nots.some((n) => b.out(n))); } };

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
  const tell = async (id: string, text: string, unsure = false) => { n.refuseSave(id, NO, unsure); expect(n.saidAs(NO, text), "글은 그대로").toBe(text); boxes.push(new Box(text, Date.now())); await wait(); };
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
  await k.ok(move(7, "up", 6)); expect(k.left()).toEqual([MOVED]);
  await k.ok(move(8, "up", 7)); expect(k.left()).toEqual([]);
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
