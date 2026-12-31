// 물어보기(챗봇)의 찾기: 선생님 물음 글 → 사용 안내의 일 · 걸음과 화면. AI 를 쓰지 않고, DB 도 읽지 않는다(권한은 부르는 쪽이 See 로 넘긴다).
//   ① 물음을 낱말로 나눠 조사 · 묻는 말을 떼고 ② 같은 뜻의 말을 한 낱말로 모은 뒤(물음과 안내 글 둘 다) ③ 드문 낱말이 맞을수록 높게 셈한다.
//   답은 늘 안내에 있는 글 그대로다(지어내지 않는다). 맞는 낱말이 모자라면 못 찾았다고 한다.
//   볼 수 없는 일 · 화면은 답에 넣지 않는다. 그런 것이 훨씬 더 맞으면 엉뚱한 답을 대신 내지 않고 못 찾음과 같은 답을 한다(있다는 것도 알리지 않음).
import { ASK_TASKS, type AskTask } from "./ask_data.ts";
import { ASK_MENUS, ASK_SCREENS, type AskScreen } from "./ask_screens.ts";
import { type Asked, asked, words } from "./ask_words.ts";

/** 이 사람이 이 작업공간에서 볼 수 있는가: can = 켜진 영역에 그 단계 이상 권한 */
export interface See { ws: string; owner: boolean; can: (area: string, need: string) => boolean }
export const seeScreen = (s: AskScreen, v: See): boolean => (!s.ws || s.ws === v.ws) && (!s.owner || v.owner) && (!s.any.length || s.any.some(([a, n]) => v.can(a, n)));
/** 전체 사용법(all…)은 모의고사처럼 예시 한 벌이 있는 메뉴가 보이면 그 한 벌, 아니면 공통 글(화면 shell/guide/guide.ts 와 같은 규칙) */
export function seeTask(t: AskTask, v: See): boolean {
  if ((t.ws && t.ws !== v.ws) || (t.owner && !v.owner) || (t.need && !v.can(t.need[0], t.need[1]))) return false;
  const menuOn = (m: string) => ASK_SCREENS.some((s) => s.menu === m && seeScreen(s, v));
  const own = ASK_TASKS.some((x) => x.menu.startsWith("all:") && menuOn(x.menu.slice(4)));
  return t.menu === "all" ? !own : menuOn(t.menu.replace(/^all:/, ""));
}

interface Doc { menu: string; head: string[]; body: string[]; steps: string[][]; task?: AskTask; screen?: AskScreen }
const menuOf = (t: AskTask) => t.menu.replace(/^all(:.*)?$/, "all");
const nameOf = (m: string) => ASK_MENUS[m] ?? "";
const DOCS: Doc[] = [
  ...ASK_TASKS.map((t): Doc => ({ menu: menuOf(t), task: t, head: words(`${nameOf(menuOf(t))} ${t.title}`), steps: t.steps.map((s) => words(s.text)), body: words(t.steps.map((s) => s.text).join(" ")) })),
  ...ASK_SCREENS.map((s): Doc => ({ menu: s.menu, screen: s, head: words(`${nameOf(s.menu)} ${s.name}`), steps: [], body: words(s.words) })),
];
const VOCAB = new Set(DOCS.flatMap((d) => [...d.head, ...d.body]));
/** 한 낱말이 낱말 묶음에 맞는 정도: 같으면 1, 앞부분이 같으면(세 글자부터 — 띄어쓰기 · 끝말 차이) 0.7, 아니면 0 */
const hit = (w: string, list: string[]): number => list.includes(w) ? 1 : list.some((x) => (w.length >= 3 && x.startsWith(w)) || (x.length >= 3 && w.startsWith(x))) ? 0.7 : 0;
/** 드문 낱말일수록 큰 무게. 안내에 한 번도 없는 낱말도 무게가 있어(가장 큼) 엉뚱한 물음의 맞음이 낮아진다 */
const weigh = (w: string): number => { const n = DOCS.filter((d) => hit(w, d.head) || hit(w, d.body)).length; return Math.log(1 + DOCS.length / (n + 0.5)); };

/** 물음이 찾는 '값'의 이름 */
const VALUES = new Set(["점수", "석차", "등급", "출결", "비용"]);
/** 물음 → 안내에 있는 낱말로 */
export const read = (q: string): Asked[] => asked(q, VOCAB);
/** 물음을 어떻게 읽었는지(시험 · 조정용) */
export const seen = (q: string): string[] => read(q).map((a) => (a.known ? a.x : `?${a.x}`));

export interface Hit { menu: string; task?: AskTask; screen?: AskScreen; score: number; cover: number; step: number; /** 답이라고 할 만함: 물음이 부른 메뉴와 같고, 제목 · 화면 이름의 낱말이 맞았거나 낱말이 둘 넘게 맞음 */ sure: boolean; /** 물음이 부른 메뉴가 아님 */ other: boolean; /** 물음이 부른 바로 그 메뉴(모자라도 비슷한 것에는 보임) */ said: boolean; /** 안내에 없는 이름을 물었고 맞은 것은 흔한 낱말 하나뿐(로또 번호) */ thin: boolean }
/** 물음 → 맞는 차례(점수 높은 것부터). cover = 물음의 낱말 무게 가운데 맞은 몫(0~1). here = 지금 보고 있는 메뉴(조금 높게) */
export function rank(q: string, here = ""): Hit[] {
  const as = read(q), ws = as.map((a) => a.x);
  if (!ws.length) return [];
  const w = as.map((a) => ({ x: a.x, v: weigh(a.x) * a.k })), all = w.reduce((n, y) => n + y.v, 0);
  const said = Object.keys(ASK_MENUS).filter((m) => !["home", "students", "admin"].includes(m) && ws.includes(words(ASK_MENUS[m])[0])); // 물음에 메뉴 이름이 있으면 그 메뉴를 먼저
  const odd = as.some((a) => !a.known && a.k === 1);
  const asks = ws.filter((x) => VALUES.has(x)); // 값을 물었는데 그 값 이야기가 없는 화면은 답이 아니다(모의면접 점수 — 점수 칸이 없음)
  return DOCS.map((d): Hit => {
    let got = 0, score = 0, named = false, n = 0;
    for (const { x, v } of w) {
      const h = hit(x, d.head), b = hit(x, d.body);
      got += v * Math.max(h, b);
      if (h || b) n++;
      if (h) named = true;
      score += v * Math.max(h * (d.task ? 1.6 : 1.4), b * (d.task ? 0.8 : 1.2));
    }
    const other = said.length > 0 && d.menu !== "all" && !said.includes(d.menu);
    score = (score / all) * (other ? 0.5 : 1) * (here && d.menu === here ? 1.1 : 1) * (d.menu === "all" ? 0.9 : 1);
    const per = d.steps.map((s) => w.reduce((n, y) => n + y.v * hit(y.x, s), 0));
    return { menu: d.menu, task: d.task, screen: d.screen, score, cover: got / all, step: per.length ? per.indexOf(Math.max(...per)) : 0, sure: !other && (named || n >= 2) && asks.every((x) => hit(x, d.head) || hit(x, d.body)), other, said: said.includes(d.menu), thin: odd && !named && n < 2 };
  }).filter((h) => h.score > 0).sort((a, b) => b.score - a.score);
}

/** 이만큼 맞아야 답으로 낸다(시험 ask_test.ts 의 물음 묶음으로 정함) */
export const ENOUGH = 0.55;
/** 가장 잘 맞은 것의 점수(제목 · 화면 이름에 맞을수록 높음)도 이만큼은 되어야 답으로 낸다. 흔한 낱말 몇 개만 맞은 것을 거른다 */
const STRONG = 0.85;
/** 점수가 이만큼 비슷한 것끼리 메뉴가 서로 다르면 어느 쪽인지 모르는 것이므로 답이라고 하지 않는다 */
const CLOSE = 0.75;
/** 화면이 이상하다는 말(안 보여요 · 안 눌려요 · 오류). 안내는 쓰는 법이라 고장의 답이 아니다 */
export const TROUBLE = /안\s*(보|되|돼|눌|열|나와|떠|됨)|잘려|갑자기|오류|에러|먹통/;
/** 그런 일이 되는지를 묻는 말(알아서 입력돼? · 다시 계산되나요). 안내에 없으면 된다고도 안 된다고도 할 수 없다 */
const ABLE = /[가-힣]{2}(?:돼|되|됨|되나|되나요|돼요|되요|되는지|되는거)\s*\??\s*$/;
/** 이만큼이면 '비슷한 것'으로만 보인다(답이라고 하지 않음) */
export const NEAR = 0.25;
/** 볼 수 없는 것이 이 배수보다 더 맞으면 보이는 것으로 대신 답하지 않는다 */
const HIDDEN_BETTER = 1.35;
/** 다만 보이는 것이 물음에 이만큼 맞으면 그대로 답한다(성적표처럼 여러 메뉴에 있는 말) */
const SURE = 0.8;
export interface Found { tasks: Hit[]; screens: Hit[]; near: Hit[]; /** 볼 수 없는 것이 훨씬 더 맞음(답에는 드러내지 않고, AI 에게도 묻지 않는다) */ veiled: boolean }
/** 볼 수 있는 것만으로 답할 거리: tasks · screens = 충분히 맞은 것(많아야 셋), near = 모자라지만 비슷한 것(못 찾았을 때 보기로) */
export function find(q: string, v: See, here = ""): Found {
  const ok = (h: Hit) => (h.task ? seeTask(h.task, v) : seeScreen(h.screen!, v));
  const all = rank(q, here).filter((h) => !(h.task?.ws ?? h.screen?.ws) || (h.task?.ws ?? h.screen?.ws) === v.ws);
  const mine = all.filter(ok), best = mine[0]?.score ?? 0, hidden = (mine[0]?.cover ?? 0) >= SURE ? 0 : all.find((h) => !ok(h))?.score ?? 0;
  const veiled = hidden > best * HIDDEN_BETTER;
  const fit = veiled || best < STRONG || TROUBLE.test(q) || ABLE.test(q) ? [] : mine.filter((h) => h.sure && h.cover >= ENOUGH && h.score >= best * 0.6);
  const good = new Set(fit.filter((h) => h.score >= fit[0].score * CLOSE).map((h) => h.menu)).size > 1 ? [] : fit;
  // 비슷한 것은 같은 곳을 두 번 보이지 않는다(셋이 서로 다른 곳이 되게)
  const place = (h: Hit) => h.screen?.to ?? h.task!.steps[h.step].to ?? h.task!.id;
  const near = good.length || veiled ? [] : mine.filter((h) => !h.other && (h.said || (h.cover >= NEAR && !h.thin))).filter((h, i, a) => a.findIndex((x) => place(x) === place(h)) === i).slice(0, 3);
  return { tasks: good.filter((h) => h.task).slice(0, 3), screens: good.filter((h) => h.screen).slice(0, 3), near, veiled };
}
