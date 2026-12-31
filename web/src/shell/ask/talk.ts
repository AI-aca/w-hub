// 물어보기 창의 말 주고받기(화면 없는 규칙만 — 시험 tests/server/ask_talk_test.ts 가 그대로 부른다. 그래서 다른 파일을 가져오지 않는다).
//   이름은 여기 한 곳에만 적는다(원장님이 정하시면 이 줄만 바꾼다). 좁은 폭의 짧은 글자도 같다.
export const ASK_NAME = "물어보기";
export const ASK_SHORT = "묻기";
/** 서버(areas/ask/actions.ts)와 같은 한도 */
export const MAX_Q = 300;
/** 창에 남겨 두는 물음 수(이 창을 열어 둔 동안만 — 서버에는 남기지 않는다) */
export const KEEP = 20;

export interface Step { n: number; text: string; clip?: string; href?: string }
export interface Guide { key: string; menu: string; title: string; best: number; steps: Step[] }
export interface Screen { menu: string; name: string; href: string }
export interface Pick { key: string; menu: string; title: string }
/** 찾은 학생 한 줄 = 갈 곳 하나(at = 열리는 곳 이름) */
export interface KidLink { name: string; school: string; center: string; entry_year: number | null; archived: boolean; at: string; href: string }
/** open = 바로 열 주소(서버가 갈 곳이 하나로 분명하다고 본 때만, 아니면 "") */
export interface Answer { kind: "guide" | "screen" | "student" | "near" | "none"; answer: string; guide: Guide | null; screens: Screen[]; students: KidLink[]; more: (Pick | Screen)[]; open: string }
export interface Turn { id: number; q: string; key: string; state: "wait" | "ok" | "fail"; r: Answer | null; err: string }
export interface Talk { ws: string; turns: Turn[]; draft: string; seq: number }

export const newTalk = (ws: string): Talk => ({ ws, turns: [], draft: "", seq: 0 });
export const isPick = (x: Pick | Screen): x is Pick => "key" in x;
/** 답을 기다리는 물음이 있는가(겹쳐 묻지 않는다) */
export const waiting = (t: Talk): boolean => t.turns.some((x) => x.state === "wait");
/** 보낼 수 없는 까닭("" = 보낼 수 있음). 넘친 글은 자르지 않고 남긴다 */
export function whyNot(t: Talk, q: string): string {
  const s = q.trim(), n = [...s].length;
  if (!s) return "물어볼 말을 적어 주세요.";
  if (n > MAX_Q) return `물음은 ${MAX_Q}자까지입니다(지금 ${n}자). 줄여서 다시 물어보세요.`;
  return waiting(t) ? "앞 물음의 답을 기다리는 중입니다." : "";
}
/** 물음 한 줄을 넣는다(key = 답의 '다른 안내'에서 고른 것). 오래된 것부터 뺀다 */
export function start(t: Talk, q: string, key = ""): Turn {
  const x: Turn = { id: ++t.seq, q: q.trim(), key, state: "wait", r: null, err: "" };
  t.turns = [...t.turns, x].slice(-KEEP);
  return x;
}
/** 답이 왔을 때. 그사이 대화가 바뀌었으면(작업공간을 옮김) 버린다 */
export function settle(t: Talk, id: number, r: Answer | null, err = ""): boolean {
  const x = t.turns.find((y) => y.id === id && y.state === "wait");
  if (!x) return false;
  x.state = r ? "ok" : "fail"; x.r = r; x.err = r ? "" : err || "답을 받지 못했습니다. 다시 물어보세요.";
  return true;
}
/** 실패한 물음을 다시 보낼 때: 그 줄을 빼고 새로 넣는다 */
export function again(t: Talk, id: number): Turn | null {
  const x = t.turns.find((y) => y.id === id && y.state === "fail");
  if (!x || waiting(t)) return null;
  t.turns = t.turns.filter((y) => y !== x);
  return start(t, x.q, x.key);
}
/** 답이 왔을 때 바로 넘어갈 주소("" = 넘어가지 않고 답만 보임). 이 작업공간의 주소일 때만 */
export const openTo = (r: Answer | null, ws: string): string => (r?.open?.startsWith(`#/${ws}/`) ? r.open : "");
/** 학생마다 한 묶음(같은 학생의 갈 곳 여럿은 단추로 나란히). 같은 갈 곳이 또 나오면 다른 학생이다 */
export function kidRows(xs: KidLink[]): KidLink[][] {
  const out: KidLink[][] = [], who = (k: KidLink) => JSON.stringify([k.name, k.school, k.center, k.entry_year, k.archived]);
  for (const x of xs) {
    const last = out.at(-1);
    if (last && who(last[0]) === who(x) && !last.some((y) => y.at === x.at)) last.push(x);
    else out.push([x]);
  }
  return out;
}
/** 걸음의 갈 곳: 열 수 있는지는 서버가 정한다(href 가 없으면 단추도 없음). 열 수 있으면 지금 보던 시험 · 학기를 잇는 화면 쪽 주소를 먼저 쓴다 */
export const stepHref = (s: Step, local: string, ws: string): string => (!s.href ? "" : local.startsWith(`#/${ws}/`) ? local : s.href);
/** 그림을 펼쳐 둘 걸음(0부터): 고른 것이 있으면 그것, 없으면 가장 맞는 걸음, 그 걸음에 그림이 없으면 그림이 있는 첫 걸음(없으면 -1) */
export function openStep(g: Guide, picked: number | undefined): number {
  if (picked !== undefined) return picked;
  if (g.steps[g.best - 1]?.clip) return g.best - 1;
  return g.steps.findIndex((s) => !!s.clip);
}
