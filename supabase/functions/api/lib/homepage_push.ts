// [홈페이지로 보내기] 공용 부품(항목 99): 설정 읽기 · 센터 코드 맞추기 · 개인정보 막기 · 보낼 글 조립 · 서명 · 보내기 · 기록.
//   보내는 유형은 기출 분석(exam_analysis)과 우수자 명단(exam_honors_list) 둘. 우수자 그림(exam_honors)은 그만둠(원장님 결정 2026-12-14 —
//   W-HUB 는 그림을 만들지 않고 가린 명단만 보낸다. 글·표는 홈페이지가 만든다). 지난 그림 발신 기록의 이름(PUSH_ACTION)만 남긴다.
//   받는 쪽 규격: POST whub-ingest, 머리 x-whub-timestamp / x-whub-signature(HMAC-SHA256 hex, "시각.본문") / x-idempotency-key.
//   주소·비밀값·센터 짝은 배포 변수로만 받는다(코드에 주소·센터 실명을 적지 않는다). 오류 글·기록에 주소·비밀값을 넣지 않는다.
//   보낼 글은 허용한 칸만 새로 조립한다(메모·작성자·문항 비고·학생 자료는 넣지 않는다).
import { db, type Tx } from "./db.ts";
import { log } from "./audit.ts";
import { errLog } from "./errlog.ts";
import { Fail, fail, numMsg, sha256, strIn } from "./util.ts";
import { cleanUnit, countBy, diffRank, type CodeKind, type Question, reportView } from "./paper_calc.ts";
import { type HonorListRow, honorListOrder, honorListScore, round2 } from "./naesin_calc.ts";
import { josa } from "./josa.ts";

export const CENTER_CODES = ["songdo", "cheongna", "baegot", "gimpo", "sanbon"] as const;
export type CenterCode = typeof CENTER_CODES[number];
export const PUSH_TIMEOUT_MS = 15_000;
const SUBJECTS: Record<string, string> = { 수학: "math", 과학: "science" };
const PERIODS: Record<string, string> = { 중간: "mid", 기말: "final" };

/** detail = 기출 분석에 유형 분포 · 문항별 표(type_dist · questions)도 보냄. 받는 쪽이 받을 준비가 됐다고 알리기 전에는 켜지 않는다 — 꺼져 있으면 보내는 글자가 예전과 같다 */
export interface HomepageConfig { url: string; secret: string; centerMap: Record<string, CenterCode>; timeoutMs?: number; detail?: boolean }
const NOT_SET = "홈페이지 전송 설정이 되어 있지 않습니다. 관리자에게 설정을 요청하세요.";

/** 배포 변수 셋(+ 켜고 끄는 WHUB_HOMEPAGE_QUESTION_DETAIL — 글자 on 일 때만 켜짐, 없으면 꺼짐)을 읽는다. 하나라도 비었거나 모양이 틀리면 503 not_configured(값은 글에 넣지 않음) */
export function loadHomepageConfig(env: (k: string) => string | undefined = (k) => Deno.env.get(k)): HomepageConfig {
  const url = (env("WHUB_HOMEPAGE_INGEST_URL") ?? "").trim(), secret = env("WHUB_HOMEPAGE_INGEST_SECRET") ?? "", raw = env("WHUB_HOMEPAGE_CENTER_MAP") ?? "";
  if (!url || !secret.trim() || !raw.trim()) fail(NOT_SET, 503, "not_configured");
  let ok = false;
  try { ok = /^https?:$/.test(new URL(url).protocol); } catch { ok = false; }
  if (!ok) fail(NOT_SET, 503, "not_configured");
  let parsed: unknown = null;
  try { parsed = JSON.parse(raw); } catch { parsed = null; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) fail(NOT_SET, 503, "not_configured");
  const centerMap: Record<string, CenterCode> = {};
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    if (!(CENTER_CODES as readonly unknown[]).includes(v)) fail(NOT_SET, 503, "not_configured");
    centerMap[k.replace(/\s+/g, "")] = v as CenterCode;
  }
  return { url, secret, centerMap, ...((env("WHUB_HOMEPAGE_QUESTION_DETAIL") ?? "").trim() === "on" ? { detail: true } : {}) };
}

/** 보내기 설정이 갖춰졌는지만(값은 주지 않음) — 화면이 누르기 전에 단추를 잠그고 까닭을 보인다 */
export function homepageReady(): boolean {
  try { loadHomepageConfig(); return true; } catch (e) { if (e instanceof Fail) return false; throw e; }
}

/** 센터 이름 하나에서 맞춰 볼 꼴들: 원문 · 띄어쓰기 뺀 꼴 · 'A(B)' 면 A · B · AB · BA */
function nameForms(s: string): string[] {
  const t = String(s ?? "").trim().replace(/\s+/g, "");
  if (!t) return [];
  const m = /^(.+?)\((.+)\)$/.exec(t);
  return m ? [t, m[1], m[2], m[1] + m[2], m[2] + m[1]] : [t];
}
/** 센터 → 홈페이지 센터 코드. 1순위 센터 번호, 2순위 이름·옛 이름의 꼴. 못 찾거나 5종 밖이면 400(추측하지 않음) */
export function resolveCenterCode(center: { id: number; name: string; aliases?: string[] | null }, map: Record<string, string>): CenterCode {
  const m = new Map(Object.entries(map).map(([k, v]) => [k.replace(/\s+/g, ""), v]));
  const forms = [String(center.id), ...[center.name, ...(center.aliases ?? [])].flatMap(nameForms)];
  const hit = forms.map((f) => m.get(f)).find((v) => v != null);
  if (!hit || !(CENTER_CODES as readonly string[]).includes(hit)) fail("홈페이지 연동 센터 코드가 설정되지 않은 센터입니다.", 400, "center_unmapped");
  return hit as CenterCode;
}

// 개인정보 꼴: 휴대전화(국내 01X·국제 +82) · 이메일 · 주민등록번호
const PII: [string, RegExp][] = [
  ["전화번호", /(?<!\d)(?:\+82[-. ]?(?:\(0\)[-. ]?)?1|01)[016789][-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/],
  ["이메일", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
  ["주민등록번호", /(?<!\d)\d{6}-[1-4]\d{6}(?!\d)/],
];
/** 보낼 글의 모든 글자 칸을 훑어 개인정보 꼴이 있으면 400 pii_detected. 찾은 값은 글에 넣지 않는다.
 *  빼는 칸: 맨 위 멱등 키(idempotency_key — 서버가 만든 16진 해시라 우연히 전화번호 꼴이 될 수 있음, 검수 M-3) */
export function assertNoPii(payload: unknown): void {
  const skip = (path: string, k: string) => k === "idempotency_key" && path === "";
  const walk = (v: unknown, path: string): void => {
    if (typeof v === "string") {
      for (const [what, re] of PII) if (re.test(v)) fail(`보낼 내용(${path})에 ${what}로 보이는 글자가 있어 보내지 않았습니다. 그 글자를 빼고 다시 보내 주세요.`, 400, "pii_detected");
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) if (!skip(path, k)) walk(x, path ? `${path}.${k}` : k);
    }
  };
  walk(payload, "");
}

// ---- 보낼 글 조립 ----
type Common = { center_id: CenterCode; school_name: string; grade: string; year: number; semester: string; exam_name: string; subject: string };
/** 문항 리포트의 문항별 표 한 줄: 번호 · 난이도 · 형태 · 유형 · 단원 · 세부 내용(빈 값은 빈 글, 세부 내용이 없으면 note 칸을 뺌) */
export interface QuestionRow { no: string; difficulty: string; form: string; type: string; unit: string; note?: string }
export interface AnalysisPayload extends Common {
  kind: "exam_analysis"; idempotency_key: string; title: string; summary: string;
  analysis: {
    total_questions: number; overview: string; difficulty: string; trend: string;
    unit_weights: { unit: string; weight: number; note: string }[]; // 받는 쪽 규격: weight 필수(0~100 숫자)
    form_dist: { form: string; count: number; ratio: number }[];
    difficulty_dist: { level: string; count: number; ratio: number }[];
    type_dist?: { label: string; count: number; ratio: number }[]; questions?: QuestionRow[]; // detail 을 켰을 때만
  };
}
export const LIST_LABELS = ["중1", "중2", "중3", "고등"] as const;
export type ListLabel = typeof LIST_LABELS[number];
export type HonorsListRow = HonorListRow;
export interface HonorsListPayload extends Common {
  kind: "exam_honors_list"; idempotency_key: string; title: string; consent_checked: true; criteria: string;
  groups: { label: ListLabel; rows: HonorsListRow[] }[]; caption: string;
}
export type HomepagePayload = AnalysisPayload | HonorsListPayload;

const r1 = (x: number) => Math.round(x * 10) / 10;
/** 소수 둘째 자리 반올림(받는 쪽은 점수를 소수 둘째 자리까지만 받는다). x*100 의 부동소수 꼬리(1.005*100 = 100.49999…)를
 *  유효 숫자 15자리로 먼저 다듬어 사람 셈과 같게 한다(1.005 → 1.01, 95.125 → 95.13, 95.1 → 95.1, 100 → 100). 0 이상 점수용.
 *  식은 화면 미리 보기와 같이 쓰는 lib/naesin_calc.ts 한 곳에 둔다 */
export { round2 };
function examFields(year: unknown, semester: unknown, period: unknown, subject: unknown) {
  // 숫자 또는 숫자만 있는 글자만(참·거짓·배열이 Number() 로 1·5 처럼 읽히지 않게), 이름은 표 자신의 키만(toString 같은 물려받은 키 막기) — 검수 M-1
  const y = numMsg(year, "학년도가 올바르지 않습니다.", 2000), s = numMsg(semester, "학기가 올바르지 않습니다.");
  if (y > 2100) fail("학년도가 올바르지 않습니다.");
  if (s !== 1 && s !== 2) fail("학기가 올바르지 않습니다.");
  if (typeof period !== "string" || !Object.hasOwn(PERIODS, period)) fail("시험(중간·기말)이 올바르지 않습니다.");
  if (typeof subject !== "string" || !Object.hasOwn(SUBJECTS, subject)) fail("홈페이지에는 수학·과학만 보낼 수 있습니다.", 400, "subject_unsupported");
  return { year: y, sem: s, period: period as string, subject: subject as string };
}
const asciiKey = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "_");

export interface AnalysisInput {
  ws: string; centerCode: CenterCode;
  paper: { id: number; ver: number; school_year: number; subject: string; grade: number; semester: number; period: string; comment: string | null };
  school: { name: string; level: string }; layout: string; questions: Question[]; codes: (kind: CodeKind) => string[];
  /** 있으면 유형 분포 · 문항별 표도 보냄(설정이 켜졌을 때만). names = 그 센터 학생 이름 — 세부 내용에 있으면 보내지 않음 */
  detail?: { names: string[] };
}
/** 홈페이지로 나갈 세부 내용: 비고(내부 메모)는 나가지 않는다. 비고를 세부 내용 뒤에 붙인 줄은 붙은 글을 떼고 옛 세부 내용만 */
export function publicNote(q: Pick<Question, "content" | "note">): string {
  const c = String(q.content ?? "").trim(), n = String(q.note ?? "").trim();
  if (!n) return c;
  return c === n ? "" : c.endsWith(`\n${n}`) ? c.slice(0, -n.length).trim() : c;
}
/** 세부 내용에 학생 이름이 들어 있는 문항 번호. 두 글자 이름은 낱말 첫머리일 때만(다른 낱말 속 두 글자까지 걸리지 않게) */
export function namedRows(rows: QuestionRow[], names: string[]): string[] {
  const list = [...new Set(names.map((x) => x.replace(/\s+/g, "")).filter((x) => [...x].length >= 2))];
  const hit = (t: string) => list.some((x) => [...x].length > 2 ? t.replace(/\s+/g, "").includes(x) : t.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(x)));
  return rows.flatMap((r, i) => (r.note && hit(r.note) ? [r.no || `${i + 1}번째 줄`] : []));
}
function detailOf(qs: Question[], names: string[]): { type_dist: { label: string; count: number; ratio: number }[]; questions: QuestionRow[] } {
  const questions = qs.map((q) => {
    const note = publicNote(q);
    return { no: q.no, difficulty: q.difficulty, form: q.form, type: q.qtype, unit: cleanUnit(q.unit), ...(note ? { note } : {}) };
  });
  const bad = namedRows(questions, names);
  if (bad.length) fail(`세부 내용에 학생 이름과 같은 글자가 있어 보내지 않았습니다(문항 ${bad.slice(0, 10).join(", ")}${bad.length > 10 ? ` 밖 ${bad.length - 10}개` : ""}). 그 글자를 고친 뒤 다시 보내 주세요.`, 400, "student_name");
  return { type_dist: countBy(qs, "qtype").filter(([k]) => k !== "(미입력)").sort((x, y) => y[1] - x[1]).map(([label, count]) => ({ label, count, ratio: r1(count * 100 / qs.length) })), questions };
}
/** 기출 분석 → 보낼 글. 허용 칸만 새로 조립(메모·작성자·문항 비고·문항 원문은 넣지 않음) */
export async function buildAnalysisPayload(a: AnalysisInput): Promise<AnalysisPayload> {
  const e = examFields(a.paper.school_year, a.paper.semester, a.paper.period, a.paper.subject);
  const qs = a.questions, n = qs.length;
  if (!n) fail("입력된 문항이 없습니다.");
  const grade = `${a.school.level}${a.paper.grade}`, semester = `${e.sem}학기`, exam_name = `${e.period}고사`;
  const title = `${a.school.name} ${grade} ${e.year}학년도 ${semester} ${exam_name} ${e.subject} 기출 분석`;
  const rv = reportView(qs, a.layout, a.school.level, e.year, a.paper.grade, a.codes);
  const comment = String(a.paper.comment ?? "").trim();
  const units = new Map<string, number>();
  for (const [u, c] of countBy(qs, "unit")) if (u !== "(미입력)") { const k = cleanUnit(u); units.set(k, (units.get(k) ?? 0) + c); }
  const body = {
    kind: "exam_analysis" as const, center_id: a.centerCode, school_name: a.school.name, grade, year: e.year, semester, exam_name, subject: e.subject, title,
    summary: [...(comment.split(/\r?\n/)[0] ?? "")].slice(0, 140).join("") || `총 ${n}문항, 상위 난이도 ${rv.pct}%`,
    analysis: {
      total_questions: n,
      overview: comment || `${title} 결과입니다. 총 ${n}문항 중 ${rv.formTxt} 구성이며 상위 난이도 비율은 ${rv.pct}%입니다.`,
      difficulty: `상위 난이도 ${rv.pct}% (${rv.hard}문항 / 총 ${rv.n}문항)`,
      trend: `${rv.curTxt ? rv.curTxt + " · " : ""}출제 단원 ${rv.kinds}개, 문항 형태 ${rv.formTxt}`,
      unit_weights: [...units].sort((x, y) => y[1] - x[1]).map(([unit, c]) => ({ unit, weight: r1(c * 100 / n), note: `${c}문항` })),
      form_dist: countBy(qs, "form").filter(([k]) => k !== "(미입력)").sort((x, y) => y[1] - x[1]).map(([form, count]) => ({ form, count, ratio: r1(count * 100 / n) })),
      difficulty_dist: countBy(qs, "difficulty").filter(([k]) => k !== "(미입력)").sort((x, y) => diffRank(x[0], rv.dOrder) - diffRank(y[0], rv.dOrder))
        .map(([level, count]) => ({ level, count, ratio: r1(count * 100 / n) })),
      ...(a.detail ? detailOf(qs, a.detail.names) : {}),
    },
  };
  assertNoPii(body); // 멱등 키를 붙이기 전에(검수 M-3)
  const h = (await sha256(JSON.stringify(body))).slice(0, 16);
  return { ...body, idempotency_key: `whub:analysis:${asciiKey(a.ws)}:${a.centerCode}:${a.paper.id}:v${a.paper.ver}:${h}` };
}

// ---- 우수자 명단(exam_honors_list, 2026-12-14 받는 쪽 확정 규격) ----
export const LIST_GROUP_MAX = 200, LIST_TOTAL_MAX = 500, LIST_SCORE_MIN = 90;
const LIST_GRADES = ["중1", "중2", "중3", "고1", "고2", "고3"];
const listFail = (m: string) => fail(m, 400, "bad_list");
/** 명단 줄 순서(받는 쪽 규격): 점수 내림차순 → 학교 → 이름. 점수는 listRow 가 반올림한 보내는 값(95.125 와 95.13 은 같은 점수로 보고 학교 → 이름 순).
 *  화면 미리 보기(naesin_calc honorListPreview)와 같은 규칙 하나(naesin_calc honorListOrder) */
export const listOrder = honorListOrder;
/** 학교·학년 표기(받는 쪽 합의, 그림 방식과 같음): 하나면 그 값, 여럿이면 "센터 전체" / 중학생만이면 "중등 전체", 그 밖 "전체" */
export function listLabels(rows: HonorsListRow[]): { school_name: string; grade: string } {
  const one = (xs: string[]) => (new Set(xs).size === 1 ? xs[0] : null);
  return { school_name: one(rows.map((r) => r.school)) ?? "센터 전체", grade: one(rows.map((r) => r.grade)) ?? (rows.every((r) => r.grade.startsWith("중")) ? "중등 전체" : "전체") };
}
export interface HonorsListInput {
  ws: string; centerCode: CenterCode; year: unknown; semester: unknown; period: unknown; subject: unknown;
  criteria: unknown; groups: unknown; caption: unknown; consent_checked: unknown;
}
/** 우수자 명단 → 보낼 글. 묶음 1~4(중1·중2·중3·고등, 겹침 없음) · 묶음당 1~200줄 · 모두 500줄까지 · 점수 90~100 ·
 *  이름은 가린 꼴(대문자 O 가 있어야 — 실명 차단) · 개인정보 꼴 없음. 학교·학년 표기는 줄에서 정하고, 줄 순서는 여기서 맞춘다.
 *  멱등 키 = 내용(키 뺀 본문) 해시 16자리 — 같은 명단·설명이면 같은 키 */
export async function buildHonorsListPayload(h: HonorsListInput): Promise<HonorsListPayload> {
  if (h.consent_checked !== true) fail("본인·학부모 동의 확인이 필요합니다.", 400, "consent_required");
  const e = examFields(h.year, h.semester, h.period, h.subject);
  const criteria = typeof h.criteria === "string" ? h.criteria.trim() : "";
  if (!criteria || [...criteria].length > 40) listFail("명단 기준이 올바르지 않습니다(1~40자).");
  const caption = strIn(h.caption ?? "", 300, "설명은").trim();
  const gs = Array.isArray(h.groups) ? h.groups as unknown[] : [];
  if (!gs.length || gs.length > LIST_LABELS.length) listFail("명단 묶음은 1~4개여야 합니다.");
  const seen = new Set<string>();
  let total = 0;
  const groups = gs.map((g) => {
    const o = (g && typeof g === "object" ? g : {}) as Record<string, unknown>;
    if (typeof o.label !== "string" || !(LIST_LABELS as readonly string[]).includes(o.label)) listFail("명단 묶음 이름은 중1·중2·중3·고등만 됩니다.");
    if (seen.has(o.label as string)) listFail(`명단 묶음 ${josa(o.label as string, "이")} 두 번 들어 있습니다.`);
    seen.add(o.label as string);
    const rs = Array.isArray(o.rows) ? o.rows as unknown[] : [];
    if (!rs.length || rs.length > LIST_GROUP_MAX) listFail(`${o.label} 명단은 1~${LIST_GROUP_MAX}명이어야 합니다(지금 ${rs.length}명).`);
    total += rs.length;
    return { label: o.label as ListLabel, rows: rs.map((x) => listRow(x)).sort(listOrder) };
  });
  if (total > LIST_TOTAL_MAX) listFail(`명단은 모두 ${LIST_TOTAL_MAX}명까지 보낼 수 있습니다(지금 ${total}명). 묶음을 줄여 주세요.`);
  const all = groups.flatMap((g) => g.rows);
  const semester = `${e.sem}학기`, exam_name = `${e.period}고사`;
  const body = {
    kind: "exam_honors_list" as const, center_id: h.centerCode, ...listLabels(all), year: e.year, semester, exam_name, subject: e.subject,
    title: `${e.year}학년도 ${semester} ${exam_name} ${e.subject} 내신 우수자 (${criteria})`, consent_checked: true as const, criteria, groups, caption,
  };
  assertNoPii(body); // 멱등 키를 붙이기 전에(검수 M-3)
  const key = `whub:honors_list:${asciiKey(h.ws)}:${h.centerCode}:${e.year}:${e.sem}:${PERIODS[e.period]}:${SUBJECTS[e.subject]}:${(await sha256(JSON.stringify(body))).slice(0, 16)}`;
  return { ...body, idempotency_key: key };
}
/** 명단 한 줄 검사: 이름 2~20자·대문자 O 가림 / 학교 1~40자 / 학년 중1~고3 / 점수 90~100 유한수.
 *  점수 반올림(소수 둘째 자리)은 명단을 만드는 이 한 곳에서만 한다. 90점·100점 검사는 원래 점수로(89.996 이 90 으로 올라가 들어가거나
 *  100.004 가 100 으로 내려가 숨지 않게), 보내는 값과 줄 순서(listOrder)는 반올림한 점수로. 만점이 아닌 점수는 100 으로 올리지 않는다(honorListScore) */
function listRow(x: unknown): HonorsListRow {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" ? v.normalize("NFC").trim() : "");
  const name = s(o.name), school = s(o.school), grade = s(o.grade), score = o.score;
  if ([...name].length < 2 || [...name].length > 20) listFail("명단 이름은 2~20자여야 합니다.");
  if (!name.includes("O")) fail("가리지 않은 이름이 있어 보내지 않았습니다(이름은 김O수 처럼 가려야 합니다).", 400, "name_unmasked");
  if (!school || [...school].length > 40) listFail("명단 학교 이름은 1~40자여야 합니다.");
  if (!LIST_GRADES.includes(grade)) listFail("명단 학년은 중1~고3 이어야 합니다.");
  if (typeof score !== "number" || !Number.isFinite(score) || score > 100) listFail("명단 점수가 올바르지 않습니다.");
  if ((score as number) < LIST_SCORE_MIN) fail(`${LIST_SCORE_MIN}점 미만 점수가 들어 있어 보내지 않았습니다.`, 400, "score_below_cut");
  return { name, school, grade, score: honorListScore(score as number) };
}

// ---- 서명 · 보내기 ----
/** HMAC-SHA256(secret, "시각.본문") 의 16진 글자 */
export async function signHomepageRequest(secret: string, timestamp: string, rawBody: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`${timestamp}.${rawBody}`));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface PushResult { ok: true; http_status: number; post_id: string | null; deduplicated: boolean; review_url: string | null }
/** 보내기 실패(받는 쪽 상태 번호를 같이 둔다 — 기록용) */
export class PushFail extends Fail {
  constructor(message: string, status: number, code: string, public httpStatus: number | null) { super(message, status, code); }
}
/** 서명해서 보낸다. 시간 넘김 504 homepage_timeout · 거절 502 homepage_rejected · 연결 실패 502 homepage_unreachable */
export async function postToHomepage(cfg: HomepageConfig, payload: HomepagePayload): Promise<PushResult> {
  const raw = JSON.stringify(payload), ts = String(Math.floor(Date.now() / 1000));
  const sig = await signHomepageRequest(cfg.secret, ts, raw);
  let res: Response;
  try {
    res = await fetch(cfg.url, {
      method: "POST", body: raw, redirect: "error", // 서명한 요청을 다른 주소로 다시 보내지 않게(검수 L-2)
      signal: AbortSignal.timeout(cfg.timeoutMs ?? PUSH_TIMEOUT_MS),
      headers: { "content-type": "application/json", "x-whub-timestamp": ts, "x-whub-signature": sig, "x-idempotency-key": payload.idempotency_key },
    });
  } catch (e) {
    if (timedOut(e)) throw timeoutFail(null);
    throw new PushFail("홈페이지에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", 502, "homepage_unreachable", null);
  }
  let b: Record<string, unknown> = {};
  try { const j = await res.json(); if (j && typeof j === "object") b = j as Record<string, unknown>; } catch (e) {
    if (timedOut(e)) throw timeoutFail(res.status); // 본문을 받다가 시간이 넘어도 504 로 같게(검수 L-3)
    b = {};
  }
  if (!res.ok || b.ok !== true) throw rejectFail(res.status, b, payload);
  const s = (v: unknown) => (typeof v === "string" && v ? v.slice(0, 500) : null);
  const id = typeof b.post_id === "number" && Number.isFinite(b.post_id) ? String(b.post_id) : s(b.post_id); // 받는 쪽은 숫자(9)로 준다
  return { ok: true, http_status: res.status, post_id: id, deduplicated: b.deduplicated === true || b.idempotent === true, review_url: safeHttpUrl(s(b.review_url)) };
}
/** 받는 쪽이 준 코드 글자는 정해진 꼴(영문 소문자·숫자·밑줄 40자)만 쓴다 — 자유 글·비밀값이 안내에 섞이지 않게 */
const safeCode = (v: unknown): string | null => (typeof v === "string" && /^[a-z0-9_]{1,40}$/.test(v) ? v : null);
/** 받는 쪽 칸 자리(field)는 정해진 꼴만: 소문자 칸 이름 + [번호], 점으로 4단까지(예: groups[1].rows[37].score) — 걸린 값·자유 글은 받지 않는다 */
const safeField = (v: unknown): string | null =>
  typeof v === "string" && v.length <= 80 && /^[a-z_]{1,40}(?:\[\d{1,3}\])?(?:\.[a-z_]{1,40}(?:\[\d{1,3}\])?){0,3}$/.test(v) ? v : null;
/** 칸 이름 → 쉬운 말(받는 쪽 규격 2·3·6절의 칸). 모르는 칸은 칸 이름 그대로 */
const FIELD_KO: Record<string, string> = {
  title: "제목", summary: "요약", caption: "설명", criteria: "기준", body: "본문", school_name: "학교", grade: "학년", exam_name: "시험 이름", year: "학년도",
  semester: "학기", subject: "과목", center_id: "센터", analysis: "분석 내용", kind: "글 종류", consent_checked: "동의 확인", idempotency_key: "보내기 번호",
  groups: "명단 전체", name: "이름", school: "학교", score: "점수", label: "묶음 이름", rows: "명단 줄",
};
/** 막은 까닭(422 rule · 400 error · 401 code 등) → 쉬운 말(받는 쪽 규격 2 · 3 · 5-3 · 6-3절의 코드 모두). 모르는 코드는 까닭 없이 기본 안내(ASK_KO) */
const WHY_KO: Record<string, string> = {
  // 6-3 요청 모양 · 서명 · 다시 보내기 · 크기 · 받는 쪽 사정
  bad_json: "보낸 내용의 모양을 홈페이지가 읽지 못함", bad_body: "보낸 내용이 비었거나 모양이 맞지 않음",
  unauthorized: "W-HUB 에서 보낸 것인지 홈페이지가 확인하지 못함", missing_signature: "W-HUB 에서 보낸 것인지 홈페이지가 확인하지 못함",
  bad_signature: "W-HUB 에서 보낸 것인지 홈페이지가 확인하지 못함", bad_timestamp: "보낸 시각 정보가 맞지 않음",
  timestamp_expired: "보낸 시각이 홈페이지 시각과 5분 넘게 어긋남", method_not_allowed: "보내는 방식이 맞지 않음",
  idempotency_payload_mismatch: "같은 보내기 번호로 다른 내용이 이미 들어와 있음", ingest_in_progress: "같은 내용을 홈페이지가 아직 받는 중",
  idempotency_key_failed: "같은 내용을 앞서 보냈다가 홈페이지에서 실패로 끝남", body_too_large: "보낸 내용이 너무 큼", image_too_large: "그림이 너무 큼(10MB까지)",
  log_failed: "홈페이지가 받은 내용을 저장하다 문제가 생김", post_insert_failed: "홈페이지가 글을 만들다 문제가 생김",
  storage_upload_failed: "홈페이지가 그림을 올리다 문제가 생김", ingest_disabled: "홈페이지가 지금은 받기를 꺼 둠",
  // 2절 공통 칸
  bad_idempotency_key: "보내기 번호가 맞지 않음", idempotency_key_mismatch: "보내기 번호가 맞지 않음", bad_kind: "글 종류가 맞지 않음", bad_center: "센터가 맞지 않음",
  bad_year: "학년도가 맞지 않음", bad_semester: "학기가 맞지 않음", bad_exam_name: "시험 이름 길이가 맞지 않음(1~40자)", bad_subject: "과목이 맞지 않음(수학·과학만)",
  bad_title: "제목 길이가 맞지 않음(1~200자)", bad_summary: "요약 길이가 맞지 않음(1~300자)",
  // 3-1 기출 분석 · 3-2 우수자 그림(그만둠) · 3-3 명단 동의
  bad_analysis: "분석 내용 모양이 맞지 않음", bad_overview: "분석 개요 길이가 맞지 않음(1~2000자)", bad_difficulty: "난이도 글이 너무 김(100자까지)",
  bad_trend: "출제 경향 글이 너무 김(2000자까지)", bad_unit_weights: "단원별 비중이 맞지 않음(30줄 · 비중 0~100)", bad_study_tips: "공부 방법이 맞지 않음(10개 · 하나 200자까지)",
  bad_total_questions: "문항 수가 맞지 않음(1~200)", bad_form_dist: "문제 유형 나눔이 맞지 않음(10줄까지)", bad_difficulty_dist: "난이도 나눔이 맞지 않음(10줄까지)",
  bad_image: "그림 파일이 맞지 않음", bad_image_type: "그림 종류가 맞지 않음(JPG·PNG·WEBP)", image_mismatch: "그림 종류와 파일이 맞지 않음", image_empty: "그림이 비어 있음",
  consent_required: "본인·학부모 동의 확인이 빠짐",
  hidden: "보이지 않는 글자", privacy: "개인정보 꼴(전화·이메일·주민번호)", person_name: "사람 이름", banned: "금지 문구", hq_result: "본사 실적 꼴",
  exaggeration: "과장·단정 표현", unmasked_name: "가리지 않은 이름", bad_row_school_form: "학교 이름 꼴이 아님", name_suspect: "사람 이름으로 의심됨",
  score_below_min: "90점 미만 점수", bad_score: "점수 꼴이 맞지 않음(90~100, 소수 둘째 자리까지)", bad_row_school: "학교 이름 길이가 맞지 않음(1~40자)",
  bad_row_name: "이름 길이가 맞지 않음(2~20자)", bad_row_grade: "묶음과 학년이 맞지 않음", bad_row: "줄 모양이 맞지 않음", bad_group_label: "묶음 이름이 맞지 않음",
  bad_groups: "묶음이 비었거나 모양이 맞지 않음", too_many_rows: "인원이 너무 많음(묶음 200명 · 모두 500명까지)", bad_caption: "설명이 너무 김(300자까지)",
  bad_criteria: "기준 글자 수가 맞지 않음(1~40자)", bad_school: "학교 칸이 맞지 않음", bad_grade: "학년 칸이 맞지 않음",
};
/** 무엇을 하면 되는지(받는 쪽 규격 6-3 '다시 보내기' 칸을 쉬운 말로). WHY_KO 에 있고 여기 없는 코드는 고쳐서 다시(FIX_KO), 모르는 코드는 ASK_KO */
const FIX_KO = "해당 내용을 고친 뒤 다시 보내 주세요.";
const ASK_KO = "잠시 뒤 다시 보내 보고, 같은 안내가 계속되면 관리자에게 알려 주세요.";
const SETUP_KO = "홈페이지 연결 설정 문제일 수 있으니 관리자에게 알려 주세요.";
const AGAIN_KO = "설명을 조금 바꿔 다시 보내 보고, 같은 안내가 계속되면 관리자에게 알려 주세요.";
const TODO_KO: Record<string, string> = {
  bad_json: ASK_KO, bad_body: ASK_KO, timestamp_expired: ASK_KO, log_failed: ASK_KO, post_insert_failed: ASK_KO, storage_upload_failed: ASK_KO,
  unauthorized: SETUP_KO, missing_signature: SETUP_KO, bad_signature: SETUP_KO, bad_timestamp: SETUP_KO, method_not_allowed: SETUP_KO,
  bad_idempotency_key: SETUP_KO, idempotency_key_mismatch: SETUP_KO, bad_kind: SETUP_KO, bad_center: SETUP_KO,
  idempotency_payload_mismatch: AGAIN_KO, idempotency_key_failed: AGAIN_KO, ingest_in_progress: "잠시 뒤 다시 보내 주세요.",
  body_too_large: "보낼 묶음을 줄여 나눠 보내 주세요.", image_too_large: "그림을 줄여 다시 보내 주세요.",
  ingest_disabled: "홈페이지 쪽에서 받기를 다시 켜야 하니 관리자에게 알려 주세요.", consent_required: "동의를 확인해 표시한 뒤 다시 보내 주세요.",
};
/** 표에서 자기 칸만 읽는다(constructor·__proto__ 처럼 물려받은 이름이 코드로 와도 표 밖 값이 글에 섞이지 않게) */
const ko = (t: Record<string, string>, k: string): string | undefined => (Object.hasOwn(t, k) ? t[k] : undefined);
/** 칸 자리 → 쉬운 말. 명단 자리는 보낸 본문의 묶음 이름·줄 번호로(받는 쪽 4절: 번호는 보낸 순서). 줄의 값(이름·학교)은 읽지 않는다 */
function placeKo(f: string, p: HomepagePayload): string {
  const m = /^groups\[(\d+)\](?:\.(label|rows)(?:\[(\d+)\](?:\.([a-z_]+))?)?)?$/.exec(f);
  if (!m) return ko(FIELD_KO, f) ?? f;
  const i = Number(m[1]), label = p.kind === "exam_honors_list" ? p.groups[i]?.label : undefined;
  const grp = `${label ?? `${i + 1}번째`} 묶음`;
  if (m[2] === "label") return `${grp} 이름`;
  if (m[2] === "rows" && m[3] == null) return `${grp} 명단`;
  if (m[3] == null) return grp;
  const row = `${grp} ${Number(m[3]) + 1}번째 줄`;
  return m[4] ? `${row} ${ko(FIELD_KO, m[4]) ?? m[4]}` : row;
}
/** 거절 안내. 받는 쪽 실패 꼴(규격 6절): 400 `{ error, field }` · 422 `{ error: guard_blocked, field, rule, blocks }` · 401 `{ error, code }`.
 *  걸린 칸(field)·까닭(rule, 없으면 400 의 error)을 쉬운 말로 보여 주어 고친 뒤 같은 키로 다시 보낼 수 있게 한다(정해진 꼴만, 같은 것은 한 번, 최대 10개).
 *  칸 자리만 읽고 걸린 값은 읽지 않으므로 학생 이름·학교 값이 안내에 들어가지 않는다 */
function rejectFail(status: number, b: Record<string, unknown>, p: HomepagePayload): PushFail {
  const code = safeCode(b.code) ?? safeCode(b.error);
  const all = [{ field: b.field, rule: b.rule }, ...(Array.isArray(b.blocks) ? b.blocks : [])];
  const hits = [...new Set(all.flatMap((x: unknown) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>, f = safeField(o.field), r = safeCode(o.rule);
    if (!f) return [];
    const wr = r ? ko(WHY_KO, r) : undefined, wc = code ? ko(WHY_KO, code) : undefined;
    const why = r ? (wr ? ` — ${wr}(${r})` : `(${r})`) : wc ? ` — ${wc}` : "";
    return [placeKo(f, p) + why];
  }))].slice(0, 10);
  const tag = code ? ` (${code})` : "", where = hits.length ? ` 걸린 곳: ${hits.join(" / ")}.` : "";
  if (code === "guard_blocked") return new PushFail(`홈페이지 검사에 걸려 받지 않았습니다${tag}.${where} ${FIX_KO}`, 502, "homepage_rejected", status);
  // 코드는 문의용 꼬리표로만 두고, 아는 코드는 쉬운 까닭과 할 일을, 모르는 코드·코드 없음은 할 일이 있는 기본 안내를 붙인다(검수 Rv137 참고 3)
  const known = code && ko(WHY_KO, code) ? code : null, todo = known ? ko(TODO_KO, known) ?? FIX_KO : ASK_KO;
  if (hits.length) return new PushFail(`홈페이지가 받지 않았습니다${tag}.${where} ${known ? todo : FIX_KO}`, 502, "homepage_rejected", status);
  const why = known ? ` 까닭: ${ko(WHY_KO, known)}.` : "";
  return new PushFail(`홈페이지가 받지 않았습니다${tag}.${why} ${todo}`, 502, "homepage_rejected", status);
}
const timedOut = (e: unknown) => { const n = (e as { name?: string } | null)?.name; return n === "TimeoutError" || n === "AbortError"; };
const timeoutFail = (status: number | null) => new PushFail("홈페이지 응답이 지연되어 중단했습니다. 잠시 뒤 다시 시도해 주세요.", 504, "homepage_timeout", status);
/** http·https 주소만 그대로, 그 밖(javascript: · data: · 틀린 주소)은 null — 검토 링크로 쓰이므로(검수 M-2) */
export function safeHttpUrl(u: unknown): string | null {
  if (typeof u !== "string" || !u) return null;
  try { return /^https?:$/.test(new URL(u).protocol) ? u : null; } catch { return null; }
}

// ---- 기록 ----
/** 기록 이름. exam_honors(우수자 이미지)는 더 보내지 않지만 지난 기록이 이 이름으로 남아 있어 그대로 둔다(기록 보기는 이 이름으로 거른다) */
export const PUSH_ACTION = { exam_analysis: "홈페이지 기출 분석 전송", exam_honors: "홈페이지 우수자 이미지 전송", exam_honors_list: "홈페이지 우수자 명단 전송" } as const;
/** core.audit_log 에 한 줄. 허용 칸만(비밀값·설명·학생 이름·명단 줄 없음 — 명단은 묶음별 인원 수만) */
export async function writePushAudit(
  tx: Tx, email: string, ws: string, area: string, centerId: number, p: HomepagePayload, outcome: PushResult | Fail,
): Promise<void> {
  const ok = !(outcome instanceof Fail);
  const detail = {
    kind: p.kind, center_id: centerId, center_code: p.center_id, school_name: p.school_name, grade: p.grade, year: p.year, semester: p.semester,
    exam_name: p.exam_name, subject: p.subject, idempotency_key: p.idempotency_key, ok,
    http_status: ok ? outcome.http_status : outcome instanceof PushFail ? outcome.httpStatus : outcome.status,
    post_id: ok ? outcome.post_id : null, deduplicated: ok ? outcome.deduplicated : false, error_code: ok ? null : outcome.code,
    ...(p.kind === "exam_honors_list" ? { criteria: p.criteria, people: Object.fromEntries(p.groups.map((g) => [g.label, g.rows.length])) } : {}),
  };
  await log(tx, email, PUSH_ACTION[p.kind], detail, ws, area);
}
/** 보내고(트랜잭션 밖) 결과를 따로 짧은 트랜잭션으로 기록한다. 실패면 기록한 뒤 그 오류를 그대로 던진다(같은 멱등 키로 다시 보내면 받는 쪽이 한 건으로 친다).
 *  기록이 실패해도 보낸 결과는 돌려준다(이미 보낸 것을 실패로 보이지 않게 — 기록 실패는 서버 기록에만) */
export async function pushAndAudit(cfg: HomepageConfig, p: HomepagePayload, who: { email: string; ws: string; area: string; centerId: number }): Promise<PushResult> {
  let out: PushResult | Fail;
  try { out = await postToHomepage(cfg, p); } catch (e) {
    if (!(e instanceof Fail)) throw e;
    out = e;
  }
  const got = out;
  try { await db((tx) => writePushAudit(tx, who.email, who.ws, who.area, who.centerId, p, got)); } catch (e) { errLog("homepagePushAudit", e); }
  if (got instanceof Fail) throw got;
  return got;
}
