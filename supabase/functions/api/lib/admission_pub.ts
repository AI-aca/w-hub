// 영재학교·과학고 입시 — AI 문장 보기 규칙(원본 생기부분석 화면 viewResult 의 pub). 순수 계산(DB 없음).
// 보기 규칙(52번 4-2, 카드 P-1·D-12): 학부모용 = '(+N점)'·'(연결 항목 N번)' 지움 · 선생님용 = '(+N점)'만 지움 · 관리 = 그대로([점수 근거]가 씀 — 관리자용 진단지는 없앰, 원장님 12-29).
// 진단지(6-4)와 학생 화면 결과 요약(6-3 admDiagGet)이 같이 쓴다. 정규식은 원본 화면 코드를 글자 그대로 옮겼다(tests/server/admission_report_test.ts 가 원본과 비교).

export type Mode = "parent" | "teacher" | "admin";

/** 성적이 없는 학기를 이르는 말(원장님 12-31). 셈은 그대로다 — 그 학기는 감점 없이 만점으로 셈 */
export const NO_TERM = "성적 없음 (감점 없음)";
/** 저장된 글 · AI 가 쓴 글에 든 옛 말 '미산출 (만점 반영)'을 보일 때만 바꾼다(저장된 글과 AI 지시문은 그대로) */
export const noTermWord = (t: string): string => t.replace(/미산출((?:\*\*)?)\s*[(（]\s*만점\s*반영\s*[)）]/g, (_, b) => `성적 없음${b} (감점 없음)`);

/** AI 문장 거르기(원본 pub): 관리자 = 그대로, 교사 = '(+N점)'·'(최대 +N점)' 지움, 학부모 = 거기에 '(연결 항목 N·M번)'·'항목 N' 도 지움 */
export function pub(t: unknown, mode: Mode): string {
  const adm = mode === "admin", par = mode === "parent", said = noTermWord(String(t ?? ""));
  const x = adm ? said : said.replace(/\s*[(（\[]?\s*(?:최대\s*)?[+＋]\s*\d+(?:\.\d+)?\s*점\s*[)）\]]?/g, "").trim();
  return par ? x.replace(/\s*[(（\[]?\s*(?:연결\s*)?항목\s*\d+(?:\s*[·,~、및과와]\s*\d+)*\s*번?\s*[)）\]]?/g, "").trim() : x;
}

// ── 점수 글자 지우기(원장님 12-29: 항목 점수 · 배점은 입시 관리 권한만) ─────────────────────────────────
//   저장된 글(옛 채점 보고서 · 총평 · 조언 · 찾은 문장)에는 '(성실성: +3점, 태도: -2점) / 5점' 같은 점수가 섞여 있다. 꼴을 하나씩 막지 않고
//   '숫자 + 점'이면 모두 지운다. 점수가 든 줄만 고치고(그 밖의 줄은 글자 그대로), 지운 뒤 남는 빈 괄호 · 쉼표 · 빗금 · '소계' 도 치운다.
//   나갈 때만 지운다(저장된 글은 그대로). 남겨도 되는 영역 점수 · 총점은 부르는 쪽이 숫자 칸에서 만들어 넣는다(admission_scicards.ts sciReport).
const NUM = "(?:[-−–+＋±]\\s*)?\\d[\\d,]*(?:\\.\\d+)?";
/** 점수 한 덩어리: '25/40점' · '3~5점' · '-15점' · '3 점'(띄어 쓴 '항목 3 점검' · '항목 3 점수'는 점수가 아님) */
const POINT = new RegExp("(?:" + NUM + "\\s*[/~∼–-]\\s*)?" + NUM + "(?:점|\\s+점(?![가-힣]*(?:검|수|차|심|진)))", "g");
/** '점' 없이 적은 점수: '소계: 3' · '배점 40' · '점수 25/40'(뒤가 개 · 번 · 학기 같은 단위면 아님) */
const BARE = new RegExp("((?:소계|배점|점수|득점|총점|감점|가점)\\s*[:：]?\\s*)" + NUM + "(?:\\s*/\\s*\\d+(?:\\.\\d+)?)?(?![\\d.,]*\\s*(?:\\d|개|번|회|학|명|건|년|월|일|시|차|등|%|가지|과목|단계|위|권|점))", "g");
const M = "\uE010"; // 지운 자리(글에 없는 글자)
/** 꾸밈 표시(굵게 · 기울임 · 취소선 · 코드 · 태그)와 안 보이는 글자를 벗기고 전각 숫자를 보통 숫자로 — 점수 꼴을 찾는 곳은 모두 이것을 거친다('**25**점' · '25_점_') */
const plain = (t: string): string => t.replace(/<\/?[a-zA-Z][^<>]*>|[*_`~\u200B-\u200D\u2060\uFEFF]+/g, "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
const finds = (re: RegExp, t: string): boolean => { const x = plain(t); re.lastIndex = 0; return re.test(x); };
/** 점수 글자가 있는 글인가(시험 · 점검에서도 씀) */
export const hasPoint = (t: string): boolean => finds(POINT, t);

/** 줄 하나에서 점수 글자를 지운다. 꾸밈 표시가 점수 사이에 끼어 있으면(숫자마다 따로 굵게 쓴 25 / 40점) 꾸밈을 벗기고 지운다(목록 기호는 둠) */
function cleanLine(line: string): string {
  const found = (t: string) => (t.match(POINT) ?? []).join("|").replace(/\s/g, "");
  if (found(line) === found(plain(line))) return cleanRaw(line);
  const head = line.match(/^\s*(?:[-*•>]\s+)*/)![0];
  return cleanRaw(head + plain(line.slice(head.length)));
}
function cleanRaw(line: string): string {
  let s = line.replace(POINT, M).replace(BARE, "$1" + M);
  if (!s.includes(M)) return line;
  const each = (re: RegExp, to: string) => { for (let was = ""; was !== s;) { was = s; s = s.replace(re, to); } };
  each(/\uE010\s*만점\s*(?:에서|에|의|중|기준)?\s*(?=\uE010)/g, "");
  each(/\uE010\s*만점(?:에서|에|의|중|기준)?/g, M);
  each(/\uE010\s*[×xX*]\s*\d+\s*(?:회|번|개|건|학기|학년|과목)?/g, M);
  each(/\d+\s*(?:회|번|개|건|학기|학년|과목)?\s*[×xX]\s*\uE010/g, M);
  each(/\uE010\s*(?:[/~∼=→+]|중(?:에서)?|에서)?\s*\uE010/g, M);
  // '점수는 25점입니다.' 처럼 점수를 말하는 마디는 통째로(남기면 말이 되지 않는다)
  s = s.replace(/[^,.;!?:：()（）[\]|*\uE010]*\uE010\s*(?:입니다|이었습니다|였습니다|이다|이며|이고|이지만|이나|인데|이므로|이라서|이라|임)(?![가-힣])\s*[,.]?/g, M);
  // 숫자만 빼면 되는 자리는 말을 살린다: '15점을 잃었다' → '점수를 잃었다', '310점 이상이면' → '일정 점수 이상이면'
  s = s.replace(/(?:(?:소계|합계|배점|점수|득점|총점)\s*[:：]?\s*|(?:최대|최소|최고|총|약)\s*)*\uE010\s*(?:씩|정도|가량)?[을를](?=\s)/g, "점수를")
    .replace(/(?:(?:점수|총점)\s*[:：]?\s*)?\uE010\s*(?=이상|이하|미만|초과)/g, "일정 점수 ");
  // 점수를 부르던 말 · 뒤에 붙은 토씨
  s = s.replace(/(?:(?:항목|영역|남은|현재|최대|최고|최저|평균|예상)\s*)*(?:소계|합계|배점|점수|득점|총점|만점)\s*[:：]?\s*\uE010/g, M)
    .replace(/(?:최대|최소|최고|총|약|각각|각|합계)\s*[:：]?\s*\uE010/g, M)
    .replace(/\uE010\s*(?:씩|대|짜리|가량|정도)?(?:으로|에서|까지|부터|만큼|을|를|이|가|은|는|의|로|만|도|과|와|에)?(?=[\s,.;:!?)）\]*|·/]|$)/g, M);
  each(/\uE010\s*[/~=→]?\s*\uE010/g, M);
  // 남은 찌꺼기: 빈 괄호 · 갈 곳 없는 쌍점 · 겹친 쉼표
  s = s.replace(/\s*[/=→]\s*(?=\uE010)/g, "").replace(/(\uE010)\s*[/=→]\s*(?=[,)）\]]|$)/g, "$1").replace(/[ \t]+\uE010(?=\*\*)/g, M).replaceAll(M, "");
  each(/[(（[]\s*[,·/:：=×→~\s]*[)）\]]/g, "");
  each(/([(（[])\s*[,·/:：=→]\s*/g, "$1");
  each(/\s*[,·/:：=→]+\s*([)）\]])/g, "$1");
  each(/\*\*\*\*/g, "");
  each(/["“”'‘’][\s,·:：]*["“”'‘’](?![\p{L}\p{N}])/gu, ""); // 점수만 든 따옴표
  each(/\s*[:：]\s*(\*\*)?\s*(?=[,;|)）\]"”’]|$)/g, "$1");
  each(/\s*[:：]\s*(?=[—–])/g, " ");
  each(/([,·/])\s*(?=[,·/])/g, "");
  each(/\s*[:：]\s*(?=[(（[])/g, " ");
  each(/\|\s*\|/g, "| - |"); // 표의 빈칸은 칸을 남긴다
  each(/^(\s*(?:[-*•]\s+|\d+\.\s+)?)[,;/:：=→]\s*/g, "$1");
  s = s.replace(/\s*[,/=→:：]\s*$/g, "").replace(/(\S)[ \t]{2,}/g, "$1 ").replace(/([(（[])\s+/g, "$1").replace(/\s+([,.)）\]])/g, "$1").replace(/(\S)[ \t]+(["”’])(?=[\s,.]|$)/g, "$1$2").replace(/([,.])\s*\.(?=\s|$)/g, ".").trimEnd();
  return /^\s/.test(line) ? s : s.trimStart();
}
/** 글에서 '숫자 + 점'을 모두 지운다. 지우고 나니 빈 줄(목록 기호 · 문장부호만)이 된 줄은 뺀다 */
export function noPoints(t: unknown): string {
  return String(t ?? "").split("\n").flatMap((l) => { const x = cleanLine(l); return x !== l && !/[\p{L}\p{N}]/u.test(x) ? [] : [x]; }).join("\n");
}
/** 저장된 글을 내보내는 단 하나의 길: 입시 관리 권한(admin) = 원본 거르기(pub)만, 그 밖 = 점수 글자를 모두 지우고 pub */
export const sayTo = (t: unknown, mode: Mode, admin: boolean): string => pub(admin ? t : noPoints(t), mode);

// AI 가 쓴 글(총평 · 조언 · 실행 계획 · 왜)은 글자만 지우면 말이 깨진다('목표 320점에 10점이 모자랍니다' → '목표 모자랍니다') → 점수가 든 문장을 통째로 뺀다.
//   여기서는 '점' 없이 적은 점수(25/40 · (+3) · (-15) · 15 감점 · 3 가점 · 15 포인트 · 배점 40)가 든 문장도 뺀다.
//   숫자는 뒤에 붙은 말로 가른다(총괄 12-29): 뒤가 끝 · 빈칸 · 문장부호 · 토씨 · 이다 꼴이면 '맨 숫자', 다른 한글이 바로 붙으면(3권 · 2회 · 1등급 · 50자) 세는 숫자.
const JOSA = "(?:이었습니다|이지만|입니다|이라서|이므로|이고|이며|이다|이나|이라|인데|에서|부터|까지|보다|으로|이|가|은|는|을|를|에|의|로|과|와|도|만|점)+(?![가-힣])";
const PLAIN_NUM = new RegExp("(?<![\\d.])\\d+(?:\\.\\d+)?(?!\\.?\\d)(?:(?![가-힣])|(?=" + JOSA + "))");
/** 점수 낱말. 맨 숫자와 한 문장에 있으면 점수를 말하는 문장('점수가 25이고' · '40 만점에 25' · '최대 40') */
const WORD = /점수|배점|만점|총점|소계|가점|감점|가산|득점|최대/;
/** 숫자/숫자가 점수가 아닌 꼴: 날짜 + 까지 · 부터 · 일 · 에 · 자('3/15 까지') · 뒤 숫자가 9 이하이고 토씨 아닌 낱말이 이어짐('3/4분기' · '1/2 크기로'). 뒤에 '점'이 오면 언제나 점수 */
const notScore = (a: number, d: number, rest: string): boolean => !/^\s?점/.test(rest)
  && ((a >= 1 && a <= 12 && d >= 1 && d <= 31 && /^\s?(?:까지|부터|일|에|자)/.test(rest)) || (d <= 9 && /^\s?[가-힣]/.test(rest) && !new RegExp("^\\s?" + JOSA).test(rest)));
const LOOSE = /\d\s*\/\s*\d|[(（[]\s*[-−–+＋]\s*\d+(?:\.\d+)?\s*[)）\]]|\d\s*(?:감점|가점|포인트)/;
/** '점' 없이 적은 점수가 든 문장인가. 점수가 아닌 숫자/숫자 · 학기(2-1) · 이어 적은 숫자의 앞쪽(2~3권의 2)은 먼저 뺀다 */
function loose(s: string): boolean {
  const x = plain(s).replace(/(?<![\d.])(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/g, (m, a, d, at: number, all: string) => (notScore(+a, +d, all.slice(at + m.length)) ? "" : m));
  if (LOOSE.test(x)) return true;
  return WORD.test(x) && PLAIN_NUM.test(x.replace(/(?<![\d.])[1-3]-[12](?!\d|\.\d)(?:학기)?/g, "").replace(/(?:\d+\s*[~∼·]\s*)+(?=\d)/g, ""));
}
/** 괄호로 덧붙인 점수 하나 */
const PLUS = /^\s*[(（[]\s*(?:(?:최대\s*)?[+＋]\s*\d+(?:\.\d+)?\s*점|최대\s*[+＋]\s*\d+(?:\.\d+)?)\s*[)）\]]$/;
const scored = (s: string): boolean => finds(POINT, s) || loose(s);
/** 괄호로 덧붙인 '(최대 +3점)'은 그것만 떼고(떼도 말이 이어진다), 그래도 점수가 든 문장(마침표 · 물음표 · 느낌표 · 줄바꿈까지)을 뺀 글. 목록 기호와 '[종합 총평]' 같은 머리말은 뒤에 남은 글이 있을 때만 둔다 */
export function dropPoints(t: unknown): string {
  return String(t ?? "").split("\n").flatMap((line0) => {
    if (!scored(line0)) return [line0];
    const line = [/\s*(\*\*|__|~~|\*|_|`)[(（[][^()（）[\]]*[)）\]]\1/g, /\s*[(（[][^()（）[\]]*[)）\]]/g].reduce((x, re) => x.replace(re, (y) => (PLUS.test(plain(y)) ? "" : y)), line0);
    if (!scored(line)) return /[\p{L}\p{N}]/u.test(line) ? [line] : [];
    const head = line.match(/^\s*(?:(?:[-*•>]|\d+[.)])\s+)?/)![0];
    const parts = line.slice(head.length).split(/(?<=[.?!][)"”’]?[*_`~]*)\s+|(?=\[[^\]\d]+\])|(?<=\[[^\]\d]+\])\s*/).filter(Boolean);
    const label = (s: string | undefined) => s === undefined || /^\[[^\]\d]+\]$/.test(s);
    const keep = parts.filter((s) => !scored(s)).filter((s, i, a) => !(label(s) && label(a[i + 1])));
    let out = keep.join(" ");
    for (const m of ["**", "__", "~~", "`"]) if (out.split(m).length % 2 === 0) out = out.replaceAll(m, ""); // 여닫는 짝이 빠진 문장에 있었으면 꾸밈만 벗김
    return out ? [head + out] : [];
  }).join("\n");
}
/** AI 가 쓴 글이 나가는 길: 입시 관리 권한(admin) = 원본 거르기만, 그 밖 = 점수가 든 문장을 빼고 pub */
export const sayAi = (t: unknown, mode: Mode, admin: boolean): string => pub(admin ? t : dropPoints(t), mode);
/** 할 일 이름처럼 문장이 아닌 짧은 글: 통째로 빼면 이름 없는 할 일이 남으므로, 다 빠지면 점수 글자만 지운 이름을 쓴다 */
const aiName = (t: unknown): string => dropPoints(t) || dropPoints(noPoints(t));
/** 할 일 이름이 나가는 길(입시 관리가 아닌 계정 · 학부모용). 걸러서 빈 글이 되면 그 목록의 차례로 '할 일 n' */
export const aiTask = (t: unknown, mode: Mode, n: number): string => pub(aiName(t), mode) || (String(t ?? "").trim() ? `할 일 ${n}` : "");
