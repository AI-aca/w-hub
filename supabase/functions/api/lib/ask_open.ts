// 물어보기(챗봇)로 말로 여는 것(보기만): ① 화면 열기 "모의고사 성적표 열어 줘" ② 학생 찾기 "가상학생 찾아 줘" ③ 그 학생의 그 화면 "가상학생 생기부 결과표 보여 줘".
//   AI 를 쓰지 않는다. 이 파일은 글만 다룬다 — 명단은 ask_kids.ts 가 볼 수 있는 학생만 읽어 넘긴다.
//   바로 여는 것(open)은 갈 곳이 하나로 분명할 때뿐이다. 조금이라도 갈리면(같은 이름 · 같은 화면 이름 · 모르는 말이 섞임) 고르게 한다 — 다른 학생을 여는 것이 못 여는 것보다 나쁘다.
import { read, type See, seeScreen, TROUBLE } from "./ask_find.ts";
import { ASK_MENUS, ASK_SCREENS, type AskScreen } from "./ask_screens.ts";
import { words } from "./ask_words.ts";
import { squash } from "./name_find.ts";

/** 열어 달라는 말(글 끝). '보여 줄 성적표'처럼 가운데 있는 것은 아니다 */
const OPEN = /(?:^|\s|[가-힣])(?:열어|열기|열자|보여|보기|보자|볼래|볼게|띄워|띄우기|켜|켜기|찾아|찾기|이동|넘어가|들어가|가자|가기|펼쳐)\s*(?:해)?\s*(?:줘|줘요|줘봐|주세요|주새요|주라|줄래|줄래요|주시겠어요|줄\s*수\s*있[가-힣]+|봐|봐요|보세요|요|죠|줘바)?\s*[.!?~]*\s*$/;
/** 하는 법을 묻는 말이면 여는 대신 안내로 답한다 */
const HOW = /어떻게|어떡|방법|(?:는|하는)\s*법|어디|언제|무슨|(?<![가-힣])왜(?![가-힣])|나요|까요|인가|되나|돼\s*\??$|되요/;
/** 자료를 바꾸는 말. 명령은 만들지 않으므로 여는 대신 안내(하는 법)로 답한다 */
const DOES = new Set(["입력", "고치기", "삭제", "되돌리기", "올리기", "내려받기", "만들기", "인쇄", "차단", "빼기", "첨삭", "잠금", "등록", "저장", "보내기", "옮기기", "신청", "추가"]);
export const wantsOpen = (q: string): boolean => OPEN.test(q) && !HOW.test(q) && !TROUBLE.test(q);
/** 여는 말을 뗀 나머지 */
const plain = (q: string): string => q.replace(OPEN, " ").replace(/화면(?:으로|을|은|에)?(?=\s|$)|으로\s*$|(?:좀|빨리|바로|그냥)(?=\s|$)/g, " ");

const COUNT = 6;
/** ① 이름이 글에 다 든 화면. 하나면 only, 갈리면 many(고르게). 맞는 화면이 없거나 다른 말이 섞였으면 null(찾기로 답함) */
export function screenAsk(q: string, v: See, here = ""): { only: AskScreen | null; menu: string; many: AskScreen[] } | null {
  if (!wantsOpen(q)) return null;
  if (/^(?:홈|첫|메인)$/.test(plain(q).trim())) return { only: null, menu: "home", many: [] }; // 한 글자 낱말은 낱말 나누기에서 빠진다
  const as = read(plain(q)), xs = as.map((a) => a.x);
  if (!xs.length || as.some((a) => !a.known)) return null;
  const said = Object.keys(ASK_MENUS).filter((m) => xs.includes(words(ASK_MENUS[m])[0]));
  const seen = ASK_SCREENS.filter((s) => seeScreen(s, v));
  // 메뉴 이름만 말함 → 위 띠에서 그 메뉴를 누른 것과 같은 곳
  if (xs.length === 1 && said.length === 1 && seen.some((s) => s.menu === said[0])) return { only: null, menu: said[0], many: [] };
  const fit = seen.map((s) => ({ s, name: words(s.name), all: new Set([...words(s.name), ...words(ASK_MENUS[s.menu])]) }))
    .filter(({ name, all }) => name.length > 0 && name.every((w) => xs.includes(w)) && xs.every((w) => all.has(w)));
  if (!fit.length) return null;
  const most = Math.max(...fit.map((f) => f.name.length)), best = fit.filter((f) => f.name.length === most).map((f) => f.s);
  const near = best.filter((s) => s.menu === here), only = best.length === 1 ? best[0] : near.length === 1 ? near[0] : null;
  return { only, menu: "", many: only ? [] : best.slice(0, COUNT) };
}

/** 글에서 찾은 이름 하나 */
export interface Spot { name: string; /** 이름에 붙은 구별 글('이름 (2)' · '이름2')까지 — name_find 가 읽는 꼴 */ full: string; from: number; to: number; /** 이 이름이 틀림없음. 아니면 바로 열지 않고 단추로만 */ firm: boolean }
const FIRM = /^(?:(?:학생|원생)(?:이|을|의|은|도|만|한테|에게)?|님|의|한테|에게)?$/;
/** 이름 끝 글자일 수도 있는 조사. 세 글자 이름부터 믿는다('가상' + '은' 과 '가상은') */
const SOFT = /^(?:이|가|을|를|은|는|도|만|아|야|랑|이랑|하고|과|와|이의|이가|이는|이를|이도|이한테|이꺼|이거|군|양|꺼|거|것)$/;
const NO = /^\s*\(([^()]{1,40})\)|^\d{1,2}(?![\d월회차학년번등급점반주일시])/;
/** 물음 글에 든 이름들(긴 이름 먼저, 겹치는 짧은 이름은 버림). common = 이름이면서 흔한 말(하나 · 이슬)인가 — 뒤에 '학생'이 있거나 그 이름뿐일 때만 이름으로 본다 */
export function spots(q: string, names: string[]): Spot[] {
  const s = q.normalize("NFC"), cs = [...s.matchAll(/\S/g)].map((m) => ({ c: m[0], i: m.index })), sq = cs.map((x) => x.c).join("");
  const out: Spot[] = [], bare = squash(plain(s));
  for (const name of [...new Set(names.map((n) => squash(n.normalize("NFC"))))].filter((n) => n.length >= 2).sort((a, b) => b.length - a.length || (a < b ? -1 : 1))) {
    for (let p = sq.indexOf(name); p >= 0; p = sq.indexOf(name, p + 1)) {
      const from = cs[p].i, end = cs[p + name.length - 1].i + 1;
      if (from > 0 && /[\p{L}\p{N}]/u.test(s[from - 1])) continue; // 낱말 가운데에서 시작
      if (out.some((o) => from < o.to && end > o.from)) continue;
      const tag = NO.exec(s.slice(end))?.[0] ?? "", after = s.slice(end + tag.length), tail = after.match(/^[\p{L}\p{N}]*/u)![0], kid = /^\s*(?:학생|원생)/.test(after);
      if (s.slice(from, end).includes(" ") && !kid && !tag) continue; // '이 하나 더'와 '이하나'
      if ((words(name).length === 0 || read(name).every((a) => a.known)) && !kid && !tag && bare !== name) continue; // 흔한 말과 같은 이름
      const sure = FIRM.test(tail) || SOFT.test(tail), glued = !sure && read(tail).length > 0 && read(tail).every((a) => a.known);
      if (!sure && !glued) continue; // 다른(더 긴) 이름의 앞부분
      out.push({ name, full: name + squash(tag), from, to: end + tag.length + (sure ? tail.length : 0), firm: FIRM.test(tail) || (sure && name.length >= 3) });
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

/** 학생 한 명의 화면: 탭(#/<작업공간>/<메뉴>/<학생>)과 거기서 더 들어가는 셋 */
export type Spotlight = "students" | "naesin" | "mock" | "diag" | "class" | "record" | "essay" | "interview" | "apply" | "record:report" | "record:basis" | "mock:report";
const TAB: Record<string, Spotlight> = {
  생기부: "record", 자소서: "essay", 면접: "interview", 모의면접: "interview", 예상질문: "interview", 예상: "interview", 지원: "apply", 합격: "apply", 내신: "naesin", 모의고사: "mock", 온라인진단: "diag",
  실전특강: "class", 반편성: "class", 출결: "class", 과제: "class", 연락처: "students", 메모: "students", 정보: "students", 학부모: "students", 학년: "students",
};
/** 어느 화면인지 가르지 않는 말 */
const PLAIN = new Set(["학생", "점수", "석차", "등급", "추이", "결과", "기록", "상세", "내용", "자료", "현황", "목록", "학교", "질문", "답", "리포트", "진단", "최근"]);
const PAPER = ["결과표", "리포트", "진단"];
export interface Aim { /** 갈 곳(첫째가 가장 맞음). 빈 줄이면 화면 말이 없음 */ to: Spotlight[]; /** 이름 말고 남은 뜻 있는 말이 없음 = 학생 찾기 */ bare: boolean; /** 하는 법 · 바꾸는 일을 물음 → 안내로 답함 */ guide: boolean; /** 모르는 말 · 어울리지 않는 말이 섞이지 않음 */ clean: boolean; teacher: boolean }
/** ② · ③ 이름을 뺀 나머지 글이 어느 화면을 말하는가 */
export function aim(rest: string): Aim {
  const as = read(plain(rest)).filter((a) => a.x !== "학생"), xs = as.map((a) => a.x), has = (w: string) => xs.includes(w);
  const guide = xs.some((x) => DOES.has(x)) || (HOW.test(rest) && as.length > 0) || TROUBLE.test(rest);
  let to = [...new Set(xs.flatMap((x) => TAB[x] ?? []))];
  let used = (x: string) => !!TAB[x] || PLAIN.has(x);
  if (has("생기부") && to.length === 1) {
    if (has("근거")) { to = ["record:basis"]; used = (x) => TAB[x] === "record" || PLAIN.has(x) || x === "근거"; }
    else if (PAPER.some(has)) { to = ["record:report"]; used = (x) => TAB[x] === "record" || PLAIN.has(x) || PAPER.includes(x) || ["선생님", "학부모"].includes(x); }
  } else if (has("성적표") && to.length === 1 && to[0] === "mock") { to = ["mock:report"]; used = (x) => x === "모의고사" || x === "성적표" || PLAIN.has(x); }
  else if (!to.length && ["점수", "석차", "등급"].some(has)) to = ["naesin", "mock", "diag"];
  else if (!to.length && has("리포트")) to = ["class"];
  return { to, bare: !as.length, guide, clean: as.every((a) => used(a.x)), teacher: has("선생님") };
}
