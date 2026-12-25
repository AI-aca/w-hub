// 시험지 AI 분석(항목 150) — 확정 전에 선생님이 시험지와 견주어 볼 곳. AI 가 옮긴 원문만 보고 앱이 찾는다(고치지 않고 알리기만).
//   실제 시험지 세 부를 원본과 견줘 나온 틀린 종류 가운데 원문만으로 의심할 수 있는 것:
//   밑줄(부정 낱말 발문인데 밑줄 표시 없음 · '밑줄 친'인데 밑줄 수가 모자람) · 선지(①~⑤ 가 선지로 안 들어옴 · 같은 선지 둘 · 번호 차례 · 수 크기 차례 · ㉠-㉡ 같은 기호 차례) · 그림 자리.
//   종류마다 한 줄(문항 번호를 모두 적음) — lib/exam_ai_run.ts todoOf 가 확정 전 확인 거리에 붙인다.
import type { Blk, TItem } from "./exam_ai_qs.ts";

export interface Look { kind: "underline" | "choices" | "order" | "figure"; numbers: string[]; text: string }

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
/** 묻는 말의 부정 낱말('옳지 않은 것은' · '될 수 없는 것은' · '나머지 넷과 다른 하나는') — '서로 다른 성운' 같은 설명 글은 아님 */
const NEG = /(않은|않는|없는|아닌|틀린|잘못된|다른)(<\/u>)?\s*(것|하나|말|설명|사람|학생|내용|문장|경우)/;
/** 기호 한 개: ㉠ · (가) · ㄱ · A */
const SYM = /㉠|㉡|㉢|㉣|㉤|㉥|㉦|\([가-힣]\)|[ㄱ-ㅎ]|[A-Z]/g;
const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩";
/** 서답형·서술형처럼 고르는 문항이 아닌 번호 */
const WRITTEN = /[서논단주]/;

const textOf = (b: Blk): string => b.type === "text" ? s(b.text) : b.type === "box" ? [s(b.title), ...arr(b.lines).map(s)].join("\n") : b.type === "table" ? arr(b.rows).flatMap((r) => arr(r).map(s)).join("\n") : "";
const underlines = (t: string) => (t.match(/<u>/g) ?? []).length;

/** '밑줄 친 ㉠~㉢' 이면 3, '밑줄 친 부분' 이면 1, 없으면 0 */
function wantUnderlines(t: string): number {
  if (!/밑줄\s*친/.test(t)) return 0;
  const m = t.match(/밑줄\s*친\s*(?:부분\s*)?([㉠-㉭])\s*[~∼～]\s*([㉠-㉭])/);
  return m ? Math.max(1, m[2].charCodeAt(0) - m[1].charCodeAt(0) + 1) : 1;
}
/** 순서를 고르는 선지('㉡-㉠-㉢' · '(가)→(다)→(나)'): 기호 셋 이상이 줄표·화살표로 이어짐 */
function isOrder(t: string): boolean {
  return (t.match(SYM) ?? []).length >= 3 && t.replace(/\\(?:rightarrow|to)\b/g, "→").replace(SYM, "").replace(/[\s$\-–—→>⇒]/g, "") === "" && /[-–—→>⇒]|\\(?:rightarrow|to)\b/.test(t);
}
/** 선지가 모두 수(단위가 있으면 같은 단위)이면 그 수들, 아니면 null. 한국 시험지는 작은 수부터(또는 큰 수부터) 놓는다 */
function numbersOf(items: string[]): number[] | null {
  const ms = items.map((x) => x.replace(/[\s$,]/g, "").replace(/−/g, "-").match(/^(-?\d+(?:\.\d+)?)([가-힣a-zA-Z%℃]*)$/));
  return ms.length >= 3 && ms.every((m) => !!m && m[2] === ms[0]![2]) ? ms.map((m) => Number(m![1])) : null;
}
const sorted = (ns: number[]) => ns.every((n, i) => !i || n > ns[i - 1]) || ns.every((n, i) => !i || n < ns[i - 1]);

/** 문항 목록(exam_ai_qs.ts transcriptItems) → 확인할 곳. 문항이 없으면 [] */
export function lookChecks(items: TItem[]): Look[] {
  const underline: string[] = [], choices: string[] = [], order: string[] = [], figure: string[] = [];
  const hasChoices = (q: TItem) => q.blocks.some((b) => b.type === "choices" || (b.type === "figure" && s(b.choice_label).trim()));
  // 고르는 문항이 많은 시험지에서만 '선지 없음'을 본다(서답형만 있는 시험지에서 문항마다 뜨지 않게)
  const mostly = items.filter(hasChoices).length * 2 > items.length;
  items.forEach((q, i) => {
    const no = q.number ? (/^\d+$/.test(q.number) ? `${q.number}번` : q.number) : `${i + 1}번째 문항(번호 없음)`;
    const body = q.blocks.map(textOf).join("\n"), all = [...q.shared.flatMap((x) => x.blocks.map(textOf)), body].join("\n");
    const stem = q.blocks.filter((b) => b.type === "text").map(textOf).join("\n");
    if ((NEG.test(stem) && !underlines(stem)) || underlines(all) < wantUnderlines(all)) underline.push(no);
    const lists = q.blocks.filter((b) => b.type === "choices").map((b) => ({ labels: arr(b.labels).map((x) => s(x).trim()), items: arr(b.items).map((x) => s(x).trim()) }));
    const same = lists.some((c) => new Set(c.items.filter(Boolean)).size < c.items.filter(Boolean).length);
    const seq = lists.some((c) => { const at = c.labels.map((l) => CIRCLED.indexOf(l)); return at.length > 1 && at.every((n) => n >= 0) && at.some((n, k) => n !== k); });
    const ns = lists.some((c) => { const v = numbersOf(c.items); return !!v && !sorted(v); });
    if ((mostly && !hasChoices(q) && !WRITTEN.test(q.number)) || same || seq || ns) choices.push(no);
    if (lists.some((c) => c.items.filter(isOrder).length >= 2)) order.push(no);
    // 그림 자리: 본문 그림이 선지 뒤에 있거나, <보기> 가 아닌 상자(실험 보고서 등) 뒤에 있어 상자 글 사이 어디인지 섞이기 쉬운 문항
    const figs = q.blocks.flatMap((b, k) => (b.type === "figure" && !s(b.choice_label).trim() ? [k] : []));
    const firstChoice = q.blocks.findIndex((b) => b.type === "choices");
    const report = q.blocks.findIndex((b) => b.type === "box" && !/보\s*기/.test(s(b.title)));
    if (figs.some((k) => (report >= 0 && k > report) || (firstChoice >= 0 && k > firstChoice))) figure.push(no);
  });
  const out: Look[] = [], add = (kind: Look["kind"], numbers: string[], text: (n: string) => string) => { if (numbers.length) out.push({ kind, numbers, text: text(numbers.join(", ")) }); };
  add("underline", underline, (n) => `밑줄: ${n} — 시험지에 밑줄 친 낱말이 있는데 빠졌는지 확인해 주세요`);
  add("choices", choices, (n) => `선지: ${n} — 선지가 빠지거나 숫자·부호·차례가 다르게 읽혔는지 확인해 주세요`);
  add("order", order, (n) => `기호 차례: ${n} — ㉠·(가) 같은 기호를 늘어놓은 선지입니다. 차례가 시험지와 같은지 확인해 주세요`);
  add("figure", figure, (n) => `그림 자리: ${n} — 그림이 글 사이 제자리에 들어갔는지 확인해 주세요`);
  return out;
}
