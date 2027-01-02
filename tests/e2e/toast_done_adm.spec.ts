// 리포트 · 입시 화면이 제 글로 알린 붉은 알림 여섯 자리: 같은 것을 다시 저장해 되면 거두는가 — 셈만 브라우저 없이 본다(공용 셈은 toast_done.spec.ts).
//   자리마다 화면 코드에서 saidAs 에 넘긴 칸 이름(of)을 그대로 읽어 쓴다: 그 줄이 빠지거나 칸 이름이 바뀌면 진다. 이름 · 값은 모두 가상.
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { expect, test } from "@playwright/test";
import * as n from "../../web/src/shared/ui/net_lost";

interface Box { gone: boolean; dataset: Record<string, string>; querySelector: () => null }
let boxes: Box[] = [];
const G = globalThis as unknown as Record<string, unknown>;
// 가짜 창 값은 이 파일의 시험 동안만 둔다 — 같은 일꾼(worker)에서 이어 도는 toast_done.spec.ts 도 제 것을 세우고, 남기면 뒤에 읽히는 시험이 가짜를 본다
const FAKE: Record<string, unknown> = { location: { hash: "#/a/record" }, document: { querySelectorAll: () => boxes.filter((b) => !b.gone) } };
test.beforeAll(() => { Object.assign(G, FAKE); });
test.afterAll(() => { for (const k of Object.keys(FAKE)) delete G[k]; });

type Body = Record<string, unknown>;
const key = (action: string, body: Body) => JSON.stringify([action, "a", body]);
const wait = () => new Promise((r) => setTimeout(r, 3));
const left = () => boxes.filter((b) => !b.gone).map((b) => b.dataset.msg);
/** 화면 코드에서 그 글을 알리는 saidAs(…) 한 줄 → 넘긴 칸 이름들(없으면 undefined)과 까닭을 넘기는지 */
function place(file: string, start: string): { of?: string[]; why: boolean } {
  const src = readFileSync(`${import.meta.dirname}/../../web/src/areas/${file}`, "utf8"), i = src.indexOf(`saidAs(${start}`);
  expect(i, `${file}: saidAs(${start}`).toBeGreaterThan(0);
  const line = src.slice(i, src.indexOf("\n", i)), rest = line.slice(0, line.indexOf('"bad"')), m = /of: \[([^\]]*)\]/.exec(rest);
  return { of: m?.[1]!.split(",").map((x) => x.trim().replaceAll('"', "")), why: rest.includes("why: errMsg(e)") };
}
const WHY = "가상 서버가 적은 까닭입니다.", SAID = "가상 화면이 지은 글입니다.";
/** 그 자리에서 저장이 안 됨 → 화면이 제 글로 알림 */
async function no(at: { of?: string[]; why: boolean }, id: string): Promise<void> {
  if (at.why) n.refuseSave(id, WHY, false); else n.declineSave(id);
  n.saidAs(SAID, { of: at.of, ...(at.why ? { why: WHY } : {}) });
  boxes.push({ gone: false, dataset: { msg: SAID, at: String(Date.now()), kind: "bad" }, querySelector: () => null });
  await wait();
}
/** (다시) 보낸 저장을 서버가 받음 */
async function ok(id: string): Promise<void> { await wait(); if (n.acceptSave(id, performance.now())) for (const b of n.doneToasts() as unknown as Box[]) b.gone = true; }
test.beforeEach(() => { boxes = []; });

test("리포트 삭제: 새로 본 판으로 다시 삭제해 되면 거두고, 다른 리포트면 둠", async () => {
  const at = place("class/report_make.ts", '"그사이 다른 분이 이 리포트를 고쳐 삭제하지'), del = (no: number, ver: number) => key("reportSetDelete", { term_id: 7, no, ver });
  await no(at, del(1, 3));
  await ok(del(2, 1)); expect(left(), "다른 리포트").toEqual([SAID]);
  await ok(key("reportSetSave", { term_id: 7, no: 1, ver: 4, name: "가상" })); expect(left(), "범위 고치기").toEqual([SAID]);
  await ok(del(1, 4)); expect(left()).toEqual([]);
});
test("리포트 범위 고치기: 같은 리포트를 다시(값을 바꿔서라도) 저장해 되면 거두고, 다른 리포트 · 새로 만들기면 둠", async () => {
  const at = place("class/report_make.ts", '"그사이 다른 분이 이 리포트를 고쳐 저장하지'), save = (no: number | undefined, ver: number, name: string) => key("reportSetSave", { term_id: 7, ...(no ? { no, ver } : {}), name, mock_ids: [1], student_ids: [], client_key: `k${ver}${name}` });
  await no(at, save(1, 3, "가상 하나"));
  await ok(save(2, 1, "가상 하나")); expect(left(), "다른 리포트").toEqual([SAID]);
  await ok(save(undefined, 0, "가상 하나")); expect(left(), "새로 만든 리포트").toEqual([SAID]);
  await ok(save(1, 4, "가상 둘")); expect(left()).toEqual([]);
});
test("삭제한 리포트 되살리기 · 정말 삭제: 같은 리포트에 같은 일을 다시 해 되면 거두고, 다른 일이면 둠", async () => {
  const at = place("class/report_trash.ts", '"그사이 다른 분이 이 리포트를 바꿨습니다'), send = (act: string, no: number, ver: number, more: Body = {}) => key(act, { term_id: 7, no, ver, ...more });
  await no(at, send("reportSetRestore", 1, 3, { name: "가상(2)" }));
  await ok(send("reportSetRestore", 2, 3)); expect(left(), "다른 리포트").toEqual([SAID]);
  await ok(send("reportSetPurge", 1, 4, { seen: "0|0|0" })); expect(left(), "되살리지 않고 정말 삭제함").toEqual([SAID]);
  await ok(send("reportSetRestore", 1, 4)); expect(left(), "이름을 바꾸지 않고 되살림").toEqual([]);
  await no(at, send("reportSetPurge", 1, 3, { seen: "1|1|0" })); await ok(send("reportSetPurge", 1, 4, { seen: "2|1|1" })); expect(left(), "물은 수가 달라짐").toEqual([]);
});
test("삭제한 리포트 되살리기: 서버가 오류로 막음 → 다시 눌러 되묻고 이름을 바꿔 되살리면 거두고, 다른 리포트 · 정말 삭제면 둠", async () => {
  const at = place("class/report_trash.ts", "errMsg(e)"), send = (act: string, no: number, ver: number, more: Body = {}) => key(act, { term_id: 7, no, ver, ...more });
  expect(at.why, "까닭을 넘김").toBe(true);
  await no(at, send("reportSetRestore", 1, 3));
  await ok(send("reportSetRestore", 2, 3, { name: "가상(2)" })); expect(left(), "다른 리포트").toEqual([SAID]);
  await ok(send("reportSetPurge", 1, 3, { seen: "0|0|0" })); expect(left(), "되살리지 않고 정말 삭제함").toEqual([SAID]);
  await ok(send("reportSetRestore", 1, 3, { name: "가상(2)" })); expect(left(), "이름을 바꿔 되살림").toEqual([]);
  await no(at, send("reportSetPurge", 1, 3, { seen: "1|1|0" })); await ok(send("reportSetPurge", 1, 3, { seen: "2|1|1" })); expect(left(), "정말 삭제도 같음").toEqual([]);
});
test("리포트 서버가 저장하지 않고 되묻는 답(need_ack) 세 자리: 되물은 뒤에도 붉은 알림이 남고, 확인해서 정말 되면 거둠", async () => {
  // api.ts 는 빌드 때 넣는 값을 읽어 여기서 그대로 부를 수 없다 — 판정 함수만 떼어 진짜 코드로 본다(toast_done.spec.ts 와 같은 방식)
  const read = (f: string) => readFileSync(`${import.meta.dirname}/../../${f}`, "utf8"), src = read("web/src/shared/core/api.ts"), from = src.indexOf("const WROTE =");
  const notSaved = new Function(`${stripTypeScriptTypes(src.slice(from, src.indexOf("\n}\n", from) + 2).replace("export function", "function"))}; return notSaved;`)() as (d: unknown) => boolean;
  /** 서버 코드가 되묻는 답에 적은 칸(dup · ask 앞까지)을 그대로 읽어 답을 만든다: 서버에서 need_ack 이 빠지면 진다 */
  const asks = (f: string, kind: string) => [...read(`supabase/functions/api/areas/weekly/${f}`).matchAll(new RegExp(`return \\{ ok: true, ([^{}]*)${kind}: \\{`, "g"))].map((m) => ({ ok: true, ...(m[1]!.includes("need_ack: true") ? { need_ack: true } : {}), [kind]: {} }));
  const answer = async (id: string, r: unknown) => { await wait(); if (notSaved(r)) n.declineSave(id); else await ok(id); };
  const make = '"그사이 다른 분이 이 리포트를 고쳐 저장하지', trash = '"그사이 다른 분이 이 리포트를 바꿨습니다';
  for (const [what, file, start, act, f, kind] of [
    ["범위 고치기", "class/report_make.ts", make, "reportSetSave", "report_set.ts", "dup"],
    ["되살리기", "class/report_trash.ts", trash, "reportSetRestore", "report_trash.ts", "dup"],
    ["정말 삭제", "class/report_trash.ts", trash, "reportSetPurge", "report_trash.ts", "ask"],
  ] as const) {
    const id = (ver: number, more: Body = {}) => key(act, { term_id: 7, no: 1, ver, ...more }), r = asks(f, kind);
    expect(r.length, `${what}: 되묻는 답 자리 수`).toBe(1);
    boxes = []; await no(place(file, start), id(3));
    await answer(id(4), r[0]); expect(left(), `${what}: 되물음`).toEqual([SAID]);
    await answer(id(4, { sure: 1 }), { ok: true, n: 1 }); expect(left(), `${what}: 확인하고 됨`).toEqual([]);
    await new Promise((r) => setTimeout(r, 1050)); // 되물은 것에는 이어 준 글이 없다 — 다음 자리의 글에 걸리지 않게(1초 안의 것을 잇는다)
  }
});
for (const [what, start] of [["생기부 설정의 숨긴 학생", '"그사이 다른 분이 이 학생의 입시 정보를 고쳤습니다'], ["학생 한 명 화면", '"그사이 다른 분이 이 학생의 입시 정보나 등록을']]) {
  test(`생기부 목록에서 숨기기 · 다시 보이기(${what}): 같은 학생을 다시 눌러 되면 거두고, 다른 학생 · 반대로 누른 것이면 둠`, async () => {
    const at = place("admission/diaghidden.ts", start!), hide = (hidden: boolean, track_id: number, ver: number) => key("admRecordListHide", { hidden, tracks: [{ track_id, ver }] });
    expect(at.why, "까닭을 넘김").toBe(true);
    await no(at, hide(false, 11, 2));
    await ok(hide(false, 12, 2)); expect(left(), "다른 학생").toEqual([SAID]);
    await ok(hide(true, 11, 3)); expect(left(), "숨기기").toEqual([SAID]);
    await ok(hide(false, 11, 3)); expect(left()).toEqual([]);
  });
}
test("지원 결과 고르기: 같은 학생의 같은 칸을 다시(다른 값이라도) 골라 되면 거두고, 다른 칸 · 다른 학생이면 둠", async () => {
  const at = place("admission/scilist.ts", "PS.err"), pick = (track_id: number, k: string, value: string, ver: number) => key("admPassSave", { track_id, key: k, value, ver });
  expect(at.why, "까닭을 넘김").toBe(true);
  await no(at, pick(11, "sci_pass1", "합", 2));
  await ok(pick(11, "sci_pass2", "합", 3)); expect(left(), "같은 학생의 다른 칸").toEqual([SAID]);
  await ok(pick(12, "sci_pass1", "합", 1)); expect(left(), "다른 학생").toEqual([SAID]);
  await ok(pick(11, "sci_pass1", "불", 4)); expect(left()).toEqual([]);
});
