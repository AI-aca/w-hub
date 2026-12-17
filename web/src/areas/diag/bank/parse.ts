// 붙여 넣은 시험지 글 → 문항·보기·정답·묶음 지문으로 나누기(대조서 B-24 — 원본 옛 온라인 진단 parseAndPopulateBuilder L13883 · parseChoicesSmart L13981).
//   원본 규칙: 줄 맨 앞 "1." "Q1)" "문항 1." = 새 문항 · 그 뒤 줄은 질문에 잇다가 질문이 80자를 넘거나 '?'·':' 로 끝나면 문항 안 지문 ·
//   보기 표시(① (1) [A] 1))가 나오면 보기 · 첫 문항 앞의 글은 묶음 지문 · 보기가 둘 이상이면 객관형, 아니면 주관형 · 보기는 다섯까지.
//   W-HUB 가 더한 것(일부러 다름): "정답: ③" 줄을 정답으로 읽음(줄 전체 꼴이 맞을 때만 — 아래 answerLine. 읽은 줄은 미리 보기에 원문째 보이고 [정답 줄 아님]으로 되돌림) · "[1~3] 다음 글을 읽고…" 머리는 그 번호 문항의 묶음 · 보기 열 개까지 ·
//   '…시오.'·'…세요.' 로 끝난 질문 뒤 줄도 지문 · 보기 줄 "1)" 은 보기 차례 번호가 맞을 때만 보기(아니면 새 문항).
//   화면에 그리기 전 미리 보기만 만든다(저장은 선생님이 보고 [더하기]를 눌러야 — 서버 bankQuestionBulk).

/** answerLine = 정답으로 읽은 원문 줄(없으면 "") · answerAt = 그 줄 번호(0부터, 붙여 넣은 글 기준 — [정답 줄 아님]에서 씀) */
export interface ParsedQ { no: string; title: string; passage: string; choices: string[]; answer: string; bundle: number | null; answerLine: string; answerAt: number }
export interface ParsedBundle { title: string; body: string; from: number | null; to: number | null }
export interface Parsed { bundles: ParsedBundle[]; questions: ParsedQ[] }

const QSTART = /^(?:Q|Question|문항)?\s*(\d{1,3})\s*[.)]\s*(.*)$/i;
const RANGE = /^\[\s*(\d{1,3})\s*[-~∼～]\s*(\d{1,3})\s*\]\s*(.*)$/;
/** 정답 표시 + 꼭 있는 구분 글자(: ： )) + 답 */
const ANSWER = /^(?:정답|답|answers?|ans)\s*[:：)]\s*(.+)$/i;
/** 구분 글자가 빈칸·마침표뿐이면 뒤가 보기 표시·번호·글자 하나씩만일 때만 정답("답 ③" "Ans. 2, 4" "답 A, C") */
const ANSWER_SOFT = /^(?:정답|답|answers?|ans)(?:\s*\.\s*|\s+)(.+)$/i;
const ANS_TOK = String.raw`(?:[①-⑩ⓐ-ⓔ]|\(\s*(?:\d{1,2}|[A-Ja-j])\s*\)|\d{1,2}번?(?!\d)|[A-Ja-j](?![A-Za-z]))`;
const ONLY_TOKENS = new RegExp(`^${ANS_TOK}(?:\\s*[,·/]?\\s*${ANS_TOK})*\\s*\\.?$`);
/** 줄이 정답 줄이면 답 글(아니면 null). 영어 지문의 "Another …" "Answer the …" · "답하시오" 같은 줄은 정답이 아니다 */
export function answerLine(line: string): string | null {
  const m = ANSWER.exec(line);
  if (m) return m[1].trim();
  const w = ANSWER_SOFT.exec(line);
  return w && ONLY_TOKENS.test(w[1].trim()) ? w[1].trim() : null;
}
const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩";
const ALPHA_CIRCLED = "ⓐⓑⓒⓓⓔ";
/** 보기 표시(줄 맨 앞) */
const CHOICE_HEAD = new RegExp(`^(?:[${CIRCLED}${ALPHA_CIRCLED}]|\\(\\s*(?:\\d{1,2}|[A-Ea-e])\\s*\\)|\\[\\s*[A-Ea-e]\\s*\\]|[A-E][.)])\\s*`);
/** 한 줄 안의 보기 표시 — 여기서 나눈다 */
const CHOICE_SPLIT = new RegExp(`(?=[${CIRCLED}${ALPHA_CIRCLED}])|(?=\\(\\s*(?:\\d{1,2}|[A-E])\\s*\\)\\s)|(?<=\\s)(?=[A-E][.)]\\s)`);
const ASKS = /(?:\?|:|시오\.?|세요\.?|하라\.?)$/;

/** 보기 한 칸에서 앞 표시 떼기 */
const stripMark = (s: string) => s.replace(CHOICE_HEAD, "").replace(/^\d{1,2}\)\s*/, "").trim();
/** 보기 줄들 → 보기 글 목록(한 줄에 여럿이면 나눔) */
function splitChoices(lines: string[]): string[] {
  const out: string[] = [];
  for (const l of lines) {
    const parts = l.split(CHOICE_SPLIT).map((x) => x.trim()).filter(Boolean);
    for (const p of parts) {
      if (CHOICE_HEAD.test(p) || /^\d{1,2}\)\s/.test(p) || !out.length) out.push(stripMark(p));
      else out[out.length - 1] += " " + p; // 보기가 다음 줄로 이어짐
    }
  }
  return out.filter(Boolean).slice(0, 10);
}
/** 정답 글 → 보기 번호("2,4") 또는 글 그대로(주관형) */
export function answerOf(raw: string, nChoices: number): string {
  const t = raw.trim();
  if (!nChoices) return t;
  const nums: number[] = [];
  for (const tok of t.split(/[\s,·/]+|(?=[①-⑩ⓐ-ⓔ])/).filter(Boolean)) {
    const c = tok.replace(/[()[\]번.]/g, "");
    let n = NaN;
    if (CIRCLED.includes(c)) n = CIRCLED.indexOf(c) + 1;
    else if (ALPHA_CIRCLED.includes(c)) n = ALPHA_CIRCLED.indexOf(c) + 1;
    else if (/^\d{1,2}$/.test(c)) n = Number(c);
    else if (/^[A-Ja-j]$/.test(c)) n = c.toUpperCase().charCodeAt(0) - 64;
    if (n >= 1 && n <= nChoices && !nums.includes(n)) nums.push(n);
  }
  return nums.sort((a, b) => a - b).join(",");
}

/** notAnswer = 정답으로 읽지 않을 줄 번호(선생님이 [정답 줄 아님]을 누른 줄) */
export function parsePaste(text: string, notAnswer: ReadonlySet<number> = new Set()): Parsed {
  const lines = text.replace(/[\uFEFF\u0000]/g, "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim());
  const bundles: ParsedBundle[] = [], questions: ParsedQ[] = [];
  type Q = { no: string; title: string; inner: string[]; raw: string[]; answer: string; answerLine: string; answerAt: number; state: 1 | 2 | 3 };
  let q: Q | null = null;
  let pass: { title: string; lines: string[]; from: number | null; to: number | null } | null = null;
  const flushPass = () => {
    if (pass && (pass.lines.length || pass.title)) bundles.push({ title: pass.title, body: pass.lines.join("\n"), from: pass.from, to: pass.to });
    pass = null;
  };
  const flushQ = () => {
    if (!q) return;
    const choices = splitChoices(q.raw);
    const objective = choices.length >= 2;
    const no = Number(q.no);
    // 묶음: 번호 범위가 맞는 묶음 → 없으면 범위 없는 마지막 묶음
    let bundle: number | null = null;
    for (let i = bundles.length - 1; i >= 0; i--) {
      const b = bundles[i];
      if (b.from != null && b.to != null ? no >= b.from && no <= b.to : bundle == null) { bundle = i; if (b.from != null) break; }
    }
    questions.push({ no: q.no, title: q.title.trim(), passage: q.inner.join("\n"), choices: objective ? choices : [], answer: answerOf(q.answer, objective ? choices.length : 0), bundle,
      answerLine: q.answerLine, answerAt: q.answerAt });
    q = null;
  };
  for (const [at, line] of lines.entries()) {
    if (!line) continue;
    const rg = RANGE.exec(line);
    if (rg) { flushQ(); flushPass(); pass = { title: rg[3], lines: [], from: Number(rg[1]), to: Number(rg[2]) }; continue; }
    const an = q && !notAnswer.has(at) ? answerLine(line) : null;
    // 보기가 둘 이상인 문항에서 보기 번호로 읽히지 않는 "정답: …" 줄은 정답이 아니다(지문·보기의 대화 줄 "Answer: I think …")
    if (an != null && q && !(q.state === 3 && splitChoices(q.raw).length >= 2 && !answerOf(an, splitChoices(q.raw).length))) {
      q.answer = an; q.answerLine = line; q.answerAt = at; continue;
    }
    const qm = QSTART.exec(line);
    // "1)" 로 시작해도 지금 문항의 다음 보기 번호면 보기(보기가 아직 없으면 1) 만)
    const nextChoice = !!q && /^\d{1,2}\)/.test(line) && Number(qm?.[1]) === (q.state === 3 ? splitChoices(q.raw).length : 0) + 1;
    const choiceLine = CHOICE_HEAD.test(line) || nextChoice;
    if (qm && !nextChoice) {
      flushQ();
      if (pass) flushPass();
      q = { no: qm[1], title: qm[2], inner: [], raw: [], answer: "", answerLine: "", answerAt: -1, state: 1 };
      continue;
    }
    if (q && (choiceLine || q.state === 3)) { q.state = 3; q.raw.push(line); continue; }
    if (q && q.state === 1) {
      if (q.title.length > 80 || ASKS.test(q.title)) { q.state = 2; q.inner.push(line); } else q.title += (q.title ? " " : "") + line;
      continue;
    }
    if (q) { q.inner.push(line); continue; }
    if (!pass) pass = { title: "", lines: [], from: null, to: null };
    pass.lines.push(line);
  }
  flushQ();
  flushPass();
  // 문항 뒤에만 남은 지문(마지막 글)은 이어지는 문항이 없어 버리지 않고 묶음으로 남긴다(선생님이 미리 보기에서 뺄 수 있음)
  return { bundles, questions };
}
