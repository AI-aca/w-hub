// 물어보기 창의 말 주고받기 규칙(web/src/shell/ask/talk.ts) · 창이 서버 답의 꼴을 그대로 읽는지. DB 없음, 가상 자료만.
// CI 는 ask_test.ts 가 이 파일을 불러 함께 돈다(CI 목록은 고치지 않음).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { again, type Answer, ASK_NAME, ASK_SHORT, type Guide, isPick, KEEP, type KidLink, kidRows, MAX_Q, newTalk, openStep, openTo, settle, start, stepHref, waiting, whyNot } from "../../web/src/shell/ask/talk.ts";
import { ASK_TASKS } from "../../supabase/functions/api/lib/ask_data.ts";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
const none: Answer = { kind: "none", answer: "못 찾음", guide: null, screens: [], students: [], more: [], open: "" };
const guide = (clips: (string | undefined)[], best: number): Guide => ({ key: "k", menu: "모의고사", title: "가상 일", best, steps: clips.map((clip, i) => ({ n: i + 1, text: `걸음 ${i + 1}`, ...(clip ? { clip } : {}) })) });

Deno.test("물어보기 창: 보낼 수 없는 물음 — 빈 것 · 한도 넘음(자르지 않고 글자 수를 알림) · 답을 기다리는 중", () => {
  const t = newTalk("weiz");
  eq([whyNot(t, ""), whyNot(t, "  \n")], ["물어볼 말을 적어 주세요.", "물어볼 말을 적어 주세요."]);
  eq([whyNot(t, "가".repeat(MAX_Q)), whyNot(t, ` ${"😀".repeat(MAX_Q)} `)], ["", ""], "그림 글자도 한 글자로 셈");
  ok(whyNot(t, "가".repeat(MAX_Q + 1)).includes(`지금 ${MAX_Q + 1}자`));
  start(t, "출결 입력");
  ok(waiting(t) && whyNot(t, "다음 물음").includes("기다리는 중"));
  eq(read("supabase/functions/api/areas/ask/actions.ts").match(/\bMAX_Q = (\d+)/)?.[1], String(MAX_Q), "서버와 같은 한도");
});

Deno.test("물어보기 창: 답은 그 물음에만, 두 번 오거나 대화가 바뀌면 버림 · 실패하면 다시 묻기", () => {
  const t = newTalk("weiz"), a = start(t, " 출결 입력 ");
  eq([a.q, a.state], ["출결 입력", "wait"]);
  eq([settle(newTalk("yonsei"), a.id, none), settle(t, 99, none), a.state], [false, false, "wait"]);
  eq([settle(t, a.id, none), settle(t, a.id, null, "늦은 실패"), a.state, a.r], [true, false, "ok", none]);
  const b = start(t, "가상 일", "m-undo");
  settle(t, b.id, null, "");
  eq([b.state, b.r, b.err], ["fail", null, "답을 받지 못했습니다. 다시 물어보세요."]);
  eq(again(t, a.id), null, "답이 온 물음은 다시 보내지 않음");
  const c = again(t, b.id)!;
  eq([c.q, c.key, c.state, t.turns.map((x) => x.id)], ["가상 일", "m-undo", "wait", [a.id, c.id]], "고른 안내였다는 것도 이어짐");
  eq(again(t, b.id), null);
});

Deno.test("물어보기 창: 오래된 물음부터 빠지고, 적던 글은 남음", () => {
  const t = newTalk("weiz");
  t.draft = "적던 글";
  for (let i = 0; i < KEEP + 5; i++) settle(t, start(t, `물음 ${i}`).id, none);
  eq([t.turns.length, t.turns[0].q, t.turns.at(-1)!.q, t.draft], [KEEP, "물음 5", `물음 ${KEEP + 4}`, "적던 글"]);
});

Deno.test("물어보기 창: 펼칠 그림 · 갈 주소(열 수 있는지는 서버가 정함)", () => {
  eq([openStep(guide(["a", "b"], 2), undefined), openStep(guide(["a", undefined], 2), undefined), openStep(guide([undefined, undefined], 1), undefined), openStep(guide(["a", "b"], 2), 0)], [1, 0, -1, 0]);
  const s = { n: 1, text: "", href: "#/weiz/mock/0/input" };
  eq(stepHref(s, "#/weiz/mock/7/input", "weiz"), "#/weiz/mock/7/input", "지금 보던 시험을 이음");
  eq([stepHref(s, "", "weiz"), stepHref(s, "#/yonsei/mock/7/input", "weiz")], [s.href, s.href], "다른 작업공간 주소는 쓰지 않음");
  eq(stepHref({ n: 1, text: "" }, "#/weiz/admin/users", "weiz"), "", "서버가 주소를 주지 않으면 단추 없음");
  eq([isPick({ key: "k", menu: "", title: "" }), isPick({ menu: "", name: "", href: "" })], [true, false]);
});

Deno.test("물어보기 창: 바로 넘어갈 주소는 이 작업공간 것만 · 학생은 한 사람에 한 줄", () => {
  const go = (open: string) => openTo({ ...none, open }, "weiz");
  eq([go("#/weiz/record/가상"), go(""), go("#/yonsei/record/가상"), go("https://example.com/#/weiz/"), openTo(null, "weiz")], ["#/weiz/record/가상", "", "", "", ""]);
  const k = (name: string, at: string, more: Partial<KidLink> = {}): KidLink => ({ name, school: "가상중", center: "센터 1", entry_year: 2025, archived: false, at, href: `#/weiz/${at}`, ...more });
  const rows = kidRows([k("가상민준", "내신"), k("가상민준", "모의고사"), k("가상민준", "내신"), k("가상서연", "내신"), k("가상서연", "내신", { archived: true })]);
  eq(rows.map((r) => r.map((x) => x.at)), [["내신", "모의고사"], ["내신"], ["내신"], ["내신"]], "글이 다 같아도 같은 갈 곳이 또 나오면 다른 학생이라 줄을 가름");
  eq(kidRows([]), []);
  // 창이 읽는 칸은 서버 답의 빈 꼴에 다 있다(없으면 창이 그리다 멈춤)
  const blank = read("supabase/functions/api/areas/ask/actions.ts").match(/const BLANK = \{(.*)\};/)![1];
  for (const c of Object.keys(none)) ok(new RegExp(`\\b${c}:`).test(blank), `서버 답에 ${c} 칸이 있음`);
});

Deno.test("물어보기 창: 서버가 말하는 그림은 모두 파일이 있고, 이름은 한 곳에만 적음", () => {
  const clips = new Set([...Deno.readDirSync(new URL("../../web/src/shell/guide/clips/", import.meta.url))].map((f) => f.name));
  for (const t of ASK_TASKS) for (const s of t.steps) if (s.clip) ok(clips.has(`${s.clip}.webm`), `${t.id}: ${s.clip}`);
  const code = read("web/src/shell/ask/ask.ts").replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "") + read("web/src/shell/layout.ts").replace(/^\s*\/\/.*$/gm, "");
  ok(ASK_SHORT.length <= 2 && !code.includes(ASK_NAME), "창 이름은 talk.ts 의 상수로만");
});
