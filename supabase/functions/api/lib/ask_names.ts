// 물어보기(챗봇) 물음 글에서 학생 이름 찾기: 온 이름('가상민준') · 성을 뺀 이름('민준이'). 글만 다룬다 — 명단은 부르는 쪽이 넘긴다.
//   이름은 낱말의 앞에서만 시작하고, 뒤에는 조사만 올 수 있다('가상민'은 '가상민서'가 아니다). 애매하면 firm = false — 그 학생을 바로 열지 않고 단추로만 보인다.
import { read } from "./ask_find.ts";
import { squash } from "./name_find.ts";

const TWO = /^(?:남궁|황보|제갈|사공|선우|서문|독고|동방)/;
/** 성을 뺀 이름. 한 글자로는 찾지 않는다(글 어디에나 있어 가르지 못한다) */
export function givenOf(name: string): string {
  const s = squash(name.normalize("NFC")), g = s.slice(s.length >= 4 && TWO.test(s) ? 2 : 1);
  return /^[가-힣]{2,3}$/.test(g) ? g : "";
}
/** 이름으로도 쓰는 보통 말. 성을 뺀 이름으로는 뒤에 '학생'이 붙을 때만 본다 */
const PLAIN = new Set("하나 나라 보람 이슬 한결 아름 가람 은하 새롬 다운 사랑 소리 하늘 바다 슬기 지혜 은혜 미래 가을 여름 겨울 진실 새벽 나무 노을 다정 고은 정리 가능 주연 전체 어제 오늘 내일 이제 아침 저녁 하루 시간 이상 정상 유지 주의 이유 이용 인지 의사 기준 선정 신경 도서 자연 사이 이미 아예 여기 저기".split(" "));
/** 이름으로 보지 않는 말('우리 학생 명단') */
const NEVER = new Set(["우리", "모두", "다른", "어느"]);
/** 안내에 있는 말이거나 뜻 없는 말인가 */
const known = (w: string): boolean => read(w).every((a) => a.known);

/** 글에서 찾은 이름 하나 */
export interface Spot { /** 이름(빈칸 없이). given 이면 성을 뺀 이름 */ name: string; given: boolean; /** 이름에 붙은 구별 글('(2)' · '2'), 없으면 "" */ tag: string; from: number; to: number; /** 이 이름이 틀림없음 */ firm: boolean }
const FIRM = /^(?:(?:학생|원생)(?:이|을|의|은|도|만|한테|에게)?|님|의|한테|에게)?$/;
/** 이름 끝 글자일 수도 있는 조사. 온 이름은 세 글자부터 믿는다('김하' + '은' 과 '김하은') */
const SOFT = /^(?:이|가|을|를|은|는|도|만|아|야|랑|이랑|하고|과|와|이의|이가|이는|이를|이도|이만|이한테|이에게|이꺼|이거|이것|군|양|꺼|거|것)$/;
const TAG = /^\s*\(([^()]{1,40})\)|^\d{1,2}(?![\d월회차학년번등급점반주일시])/;
/** 물음 글에 든 이름들(긴 것 먼저, 겹치는 짧은 것은 버림). alone = 여는 말을 뗀 글이 이 이름뿐인가를 보는 글 */
export function spots(q: string, names: string[], alone = q): Spot[] {
  const s = q.normalize("NFC"), cs = [...s.matchAll(/\S/g)].map((m) => ({ c: m[0], i: m.index })), sq = cs.map((x) => x.c).join(""), only = squash(alone.normalize("NFC"));
  const full = new Set(names.map((n) => squash(n.normalize("NFC"))).filter((n) => n.length >= 2)), keys = new Set([...full, ...names.map(givenOf).filter(Boolean)]);
  const out: Spot[] = [];
  for (const name of [...keys].sort((a, b) => b.length - a.length || (a < b ? -1 : 1))) {
    const given = !full.has(name), common = known(name) || (given && PLAIN.has(name));
    if (given && NEVER.has(name)) continue;
    for (let p = sq.indexOf(name); p >= 0; p = sq.indexOf(name, p + 1)) {
      const from = cs[p].i, end = cs[p + name.length - 1].i + 1;
      if (from > 0 && /[\p{L}\p{N}]/u.test(s[from - 1])) continue; // 낱말 가운데에서 시작
      if (out.some((o) => from < o.to && end > o.from)) continue;
      const tag = TAG.exec(s.slice(end))?.[0] ?? "", after = s.slice(end + tag.length), tail = after.match(/^[\p{L}\p{N}]*/u)![0], kid = /^\s*(?:학생|원생)(?!들)/.test(after);
      if (/\s/.test(s.slice(from, end)) && !kid && !tag) continue; // '이 하나 더'와 '이하나'
      if (common && !kid && !tag && (given || only !== name)) continue; // 흔한 말과 같은 이름
      const sure = FIRM.test(tail) || SOFT.test(tail), glued = !sure && !given && read(tail).length > 0 && known(tail);
      if (!sure && !glued) continue; // 다른(더 긴) 이름의 앞부분
      out.push({ name, given, tag: squash(tag), from, to: end + tag.length + (sure ? tail.length : 0), firm: !(given && common) && (FIRM.test(tail) || (sure && (given || name.length >= 3))) });
    }
  }
  return out.sort((a, b) => a.from - b.from);
}
/** 글에 든 이름을 [이름] 으로(기록 · AI 에 보내기 전). 온 이름은 어디에 있든, 성을 뺀 이름은 낱말 앞에 있고 흔한 말이 아닐 때 */
export function hideNames(q: string, names: string[]): string {
  let s = q.normalize("NFC");
  const re = (n: string) => [...n].map((c) => c.replace(/[.*+?^${}()|[\]\\/]/, (x) => `\\${x}`)).join("\\s*"), long = (a: string, b: string) => b.length - a.length;
  for (const n of [...new Set(names.map((x) => squash(x.normalize("NFC"))))].filter((x) => x.length >= 2).sort(long)) s = s.replace(new RegExp(re(n), "gu"), "[이름]"); // 띄어 적은 이름도
  for (const n of [...new Set(names.map(givenOf))].filter((x) => x && !known(x) && !NEVER.has(x)).sort(long)) s = s.replace(new RegExp(`(?<![\\p{L}\\p{N}])${re(n)}`, "gu"), "[이름]");
  return s;
}
