// 물어보기(챗봇)의 찾기: 선생님 물음 글 → 사용 안내의 일 · 걸음과 화면. AI 를 쓰지 않고, DB 도 읽지 않는다(권한은 부르는 쪽이 See 로 넘긴다).
//   ① 물음을 낱말로 나눠 조사 · 묻는 말을 떼고 ② 같은 뜻의 말을 한 낱말로 모은 뒤(물음과 안내 글 둘 다) ③ 드문 낱말이 맞을수록 높게 셈한다.
//   답은 늘 안내에 있는 글 그대로다(지어내지 않는다). 맞는 낱말이 모자라면 못 찾았다고 한다.
//   볼 수 없는 일 · 화면은 답에 넣지 않는다. 그런 것이 훨씬 더 맞으면 엉뚱한 답을 대신 내지 않고 못 찾음과 같은 답을 한다(있다는 것도 알리지 않음).
import { ASK_TASKS, type AskTask } from "./ask_data.ts";
import { ASK_MENUS, ASK_SCREENS, type AskScreen } from "./ask_screens.ts";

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

/** 같은 뜻의 말 → 한 낱말. 물음과 안내 글에 똑같이 쓴다. 앞에서부터 차례로 바꾼다 */
const SAME: [RegExp, string][] = [
  [/생활기록부|학생부|생기부/g, "생기부"], [/자기소개서|자소서/g, "자소서"], [/레벨 ?테스트|온라인 ?진단/g, "온라인진단"], [/일일 ?보고서?|(?:오늘|하루|한 ?달|이번 ?달) ?보고(?:서|를)?(?= )|보고서/g, "일일보고"], [/모의 ?고사|모의 ?시험/g, "모의고사"],
  [/중간 ?고사|기말 ?고사|학교 ?시험|내신/g, "내신"], [/주말반|실전 ?특강/g, "실전특강"],
  [/결과지|점수표|성적표/g, "성적표"], [/등수|석차|순위|랭킹/g, "석차"], [/점수|성적(?!표)/g, "점수"], [/집중 ?관리/g, "관리 대상"], [/찾(?:기|아|는|고)|검색/g, "검색"], [/출석|결석|지각|출결/g, "출결"], [/숙제|과제/g, "과제"],
  [/아이들?|애들?(?= |$)|원생|수강생|학생들?/g, "학생"], [/강사|교사|쌤|선생님?/g, "선생님"], [/부모님?|어머님?|학부모님?께?/g, "학부모"], [/핸드폰|휴대폰|전화 ?번호|연락처/g, "연락처"],
  [/프린트|출력|인쇄|뽑(?:기|아|고|는|을)|뽑/g, "인쇄"], [/집어 ?넣|적어 ?넣|써 ?넣|입력|넣(?:기|어|고|는|을|나|습)?|적(?:기|어|고|는|을|습)|기입/g, "입력"],
  [/수정|변경|고(?:치|쳐|친|칠|쳤)(?:기|고|는|려)?|바(?:꾸|꿔|꾼|꿀|뀐|꿨)(?:기|고|는|려)?/g, "고치기"], [/지우(?:기|고|는|려)?|지워|지울|삭제|없애/g, "삭제"],
  [/되돌(?:리기|리|려|릴|아)?|복구|취소|예전 ?값|되살(?:리기|리|려|릴)/g, "되돌리기"], [/다운로드|다운|내려 ?받(?:기|아|는)?|내보내기/g, "내려받기"], [/업로드|올(?:리기|리|려|릴)/g, "올리기"],
  [/만들(?:기|어|고|려)?|만드는|새로 ?추가|개설/g, "만들기"], [/견주(?:기|어)?|비교/g, "비교"], [/흐름|추이|변화|오르내/g, "추이"], [/합불|합격|불합격|붙은/g, "합격"],
  [/반(?:을|으로)? ?옮(?:기|겨|긴|길)(?:기|려|고|는)?|반 ?이동|반 ?편성|반 ?배정/g, "반편성"], [/빠진|안 ?(?:넣은|입력|적은|한)|미입력|아직/g, "미입력"], [/숨기|빼(?:기|고|는)?/g, "빼기"], [/비번|비밀 ?번호|패스워드/g, "비밀번호"],
];
/** 묻는 말 · 뜻이 없는 말(뗀다) */
const STOP = new Set(("어디 어디서 어디에 어디에서 어디로 어디야 어떻게 어떡해 어떤 무엇 뭐 뭘 무슨 언제 왜 어느 하나요 하나 해요 하죠 하지 하면 하는 하려면 하려고 하고 할 한 해 합니까 합니다 싶어요 싶은데 싶습니다 싶어 " +
  "방법 법 좀 저 제 제가 나 내 내가 그 이 거 것 걸 건 게 수 때 데 있나요 있어요 있는 있는지 있습니까 되나요 되요 돼요 됩니까 되는 되는지 안 못 가요 가나요 가야 가면 볼 보기 보는 보려면 보고 봐요 보나요 보여 줘 줘요 주세요 주나요 알려 알려줘 알려주세요 " +
  "화면 메뉴 관련 대해 대한 대해서 그리고 또 다시 지금 이번 사용법 도움 도움말 알고 궁금 궁금해요 가르쳐 부탁 부탁드려요 사이트 여기 여기서 거기 혹시 해야 처리 모든 모두 전부 마다 부터 보다 받은 쓰는 쓰던 그렇게 나왔는지 하는지 어디인지 받을 만한 정하기 원해요 주기 읽기 인가요 은 는 이 가 을 를 의 에 도 로 으로 와 과").split(" "));
const JOSA = /(?:하려면|하는|하기|하고|한|할|했|씩|에서는|에서|에게서|에게|께서|께|까지|부터|마다|처럼|보다|으로|이나|이랑|하고|랑|은|는|이|가|을|를|의|에|도|로|와|과|만)$/;
const clean = (s: string): string => {
  let t = ` ${s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  for (const [re, to] of SAME) t = t.replace(re, ` ${to} `);
  return t.replace(/\s+/g, " ").trim();
};
/** 글 → 낱말들(겹침 없음). 한 글자 낱말은 뗀다(반 · 주 같은 말은 어디에나 있어 가르지 못한다) */
export function words(s: string): string[] {
  const out = new Set<string>();
  for (const w0 of clean(s).split(" ")) {
    if (STOP.has(w0)) continue;
    const cut = w0.length > 2 ? w0.replace(JOSA, "") : w0, w = cut.length >= 2 ? cut : w0;
    if (w.length >= 2 && !STOP.has(w)) out.add(w);
  }
  return [...out];
}

interface Doc { menu: string; head: string[]; body: string[]; steps: string[][]; task?: AskTask; screen?: AskScreen }
const menuOf = (t: AskTask) => t.menu.replace(/^all(:.*)?$/, "all");
const nameOf = (m: string) => ASK_MENUS[m] ?? "";
const DOCS: Doc[] = [
  ...ASK_TASKS.map((t): Doc => ({ menu: menuOf(t), task: t, head: words(`${nameOf(menuOf(t))} ${t.title}`), steps: t.steps.map((s) => words(s.text)), body: words(t.steps.map((s) => s.text).join(" ")) })),
  ...ASK_SCREENS.map((s): Doc => ({ menu: s.menu, screen: s, head: words(`${nameOf(s.menu)} ${s.name}`), steps: [], body: words(s.words) })),
];
/** 한 낱말이 낱말 묶음에 맞는 정도: 같으면 1, 앞부분이 같으면(세 글자부터 — 띄어쓰기 · 끝말 차이) 0.7, 아니면 0 */
const hit = (w: string, list: string[]): number => list.includes(w) ? 1 : list.some((x) => (w.length >= 3 && x.startsWith(w)) || (x.length >= 3 && w.startsWith(x))) ? 0.7 : 0;
/** 드문 낱말일수록 큰 무게. 안내에 한 번도 없는 낱말도 무게가 있어(가장 큼) 엉뚱한 물음의 맞음이 낮아진다 */
const weigh = (w: string): number => { const n = DOCS.filter((d) => hit(w, d.head) || hit(w, d.body)).length; return Math.log(1 + DOCS.length / (n + 0.5)); };

export interface Hit { task?: AskTask; screen?: AskScreen; score: number; cover: number; step: number; /** 답이라고 할 만함: 물음이 부른 메뉴와 같고, 제목 · 화면 이름의 낱말이 맞았거나 낱말이 둘 넘게 맞음 */ sure: boolean; /** 물음이 부른 메뉴가 아님 */ other: boolean }
/** 물음 → 맞는 차례(점수 높은 것부터). cover = 물음의 낱말 무게 가운데 맞은 몫(0~1). here = 지금 보고 있는 메뉴(조금 높게) */
export function rank(q: string, here = ""): Hit[] {
  const ws = words(q);
  if (!ws.length) return [];
  const w = ws.map((x) => ({ x, v: weigh(x) })), all = w.reduce((n, y) => n + y.v, 0);
  const said = Object.keys(ASK_MENUS).filter((m) => !["home", "students", "admin"].includes(m) && ws.includes(words(ASK_MENUS[m])[0])); // 물음에 메뉴 이름이 있으면 그 메뉴를 먼저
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
    return { task: d.task, screen: d.screen, score, cover: got / all, step: per.length ? per.indexOf(Math.max(...per)) : 0, sure: !other && (named || n >= 2), other };
  }).filter((h) => h.score > 0).sort((a, b) => b.score - a.score);
}

/** 이만큼 맞아야 답으로 낸다(시험 ask_test.ts 의 물음 묶음으로 정함) */
export const ENOUGH = 0.55;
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
  const good = veiled ? [] : mine.filter((h) => h.sure && h.cover >= ENOUGH && h.score >= best * 0.6);
  return { tasks: good.filter((h) => h.task).slice(0, 3), screens: good.filter((h) => h.screen).slice(0, 3), near: good.length || veiled ? [] : mine.filter((h) => !h.other && h.cover >= NEAR).slice(0, 3), veiled };
}
