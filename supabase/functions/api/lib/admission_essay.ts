// 영재학교·과학고 입시 — 자소서 글자 수·글자수 현황·자소서 상태·선생님 수정 횟수·합불 연쇄·학생 저장 막기. 순수 계산(DB 없음).
// 옛 과학고(옛 과학고 저장소 eb11e38)의 getAllPsProgress·calcPsStatusForSchool·savePersonalStatement 3단계·updatePassStatus(backend_logic.js),
// renderMainTable 의 psProgress·getCharCount·findSchoolConfig(script.js)를 W-HUB 칸 이름으로 옮긴 것.
// 원본은 tests/server/wadmission/ 에 떼어 두었고 tests/server/admission_essay_test.ts 가 무작위 자료로 비교한다(차이 0).
// 대조표: 52_6단계_입시과학고_원본대조표.md 3-1·3-3·5-4 (58: 글자수 현황은 제한을 넘은 글자도 합산, 막대 100% 상한).

/** 자소서 이력 한 줄(admission.essays). student = 묶는 열쇠 — W-HUB 는 그 해 입시 등록 줄 id(track_id, 총괄 결정 12-07: 두 학년도에 등록돼도 해마다 따로).
 *  school = 학교 꼬리표(빈 값 = 옛 글), question = 문항 라벨 */
export type EssayRow = { student: string; school: string | null; question: string; content: string | null; saved_at: string; writer?: string | null };
export type CharCount = { withSpace: number; noSpace: number };
/** 등록 줄(student 열쇠) → 학교 꼬리표 → 문항 → 최신 글자 수 */
export type CharMap = Record<string, Record<string, Record<string, CharCount>>>;
export type SchoolConf = { name: string; admissionYear?: string | number | null; includeSpaces?: boolean; questions?: { label: string | number; limit?: unknown; details?: { limit?: unknown }[] }[] };
export type EssayStatus = "작성전" | "작성중" | "최종제출";
export const SPLIT_MARK = "[상세분할]";

/** 글자 수 맵(원본 getAllPsProgress): rows 는 저장 시각 오름차순. 문항마다 마지막 글이 이긴다(내용이 빈 값(null)인 줄은 건너뜀).
 *  '[상세분할]' 표지는 글자 수에서 뺀다. 띄어쓰기 포함·제외 둘 다 */
export function essayCharMap(rows: EssayRow[]): CharMap {
  const map: CharMap = {};
  for (const r of rows) {
    const s = (map[r.student] ??= {});
    const label = (r.school || "").trim();
    const q = (s[label] ??= {});
    if (r.content !== null && r.content !== undefined) {
      const clean = String(r.content).replace(/\[상세분할\]/g, "");
      q[r.question] = { withSpace: clean.length, noSpace: clean.replace(/\s+/g, "").length };
    }
  }
  return map;
}

/** 선생님 수정 횟수(원본 getAllPsProgress 뒷부분): writer '선생님' 줄의 시각을 등록 줄(student 열쇠)별로 정렬해 앞 줄과 10초 넘게 떨어질 때마다 1회.
 *  문항·학교 구분 없이 합산(학년도는 등록 줄이 다르면 따로). 시각을 못 읽는 줄은 뺀다. 결과에는 1회 이상인 열쇠만 */
export function teacherEditCounts(rows: EssayRow[]): Record<string, number> {
  const times: Record<string, number[]> = {};
  for (const r of rows) {
    if (r.writer !== "선생님") continue;
    const ts = new Date(r.saved_at).getTime();
    if (!ts) continue;
    (times[r.student] ??= []).push(ts);
  }
  const out: Record<string, number> = {};
  for (const [st, arr] of Object.entries(times)) {
    arr.sort((x, y) => x - y);
    let count = 0, prev = -Infinity;
    for (const ts of arr) { if (ts - prev > 10000) count++; prev = ts; }
    out[st] = count;
  }
  return out;
}

/** 학교 문항 설정 고르기(원본 findSchoolConfig): 학교+학년도 → 학년도 빈 기본 세트 → 학교 이름만 */
export function findSchoolConfig<T extends SchoolConf>(list: T[] | null | undefined, name: unknown, year: unknown): T | null {
  if (!list) return null;
  const n = String(name || "").trim(), y = String(year || "").trim();
  return list.find((s) => String(s.name).trim() === n && String(s.admissionYear || "").trim() === y)
    ?? list.find((s) => String(s.name).trim() === n && !String(s.admissionYear || "").trim())
    ?? list.find((s) => String(s.name).trim() === n) ?? null;
}

/** 글자 수(원본 getCharCount): 학교 설정이 띄어쓰기 제외(false)면 공백을 모두 뺀 길이 */
export function charCount(text: string | null | undefined, includeSpaces: boolean | undefined): number {
  if (!text) return 0;
  return includeSpaces === false ? text.replace(/\s+/g, "").length : text.length;
}

/** 문항 제한 글자(원본 psProgress): limit 이 숫자(>0)면 그것, 아니면 세부 항목 제한 합(숫자가 아니면 0) */
export function questionLimit(q: { limit?: unknown; details?: { limit?: unknown }[] }): number {
  let lim = parseInt(String(q.limit));
  if (isNaN(lim) || lim <= 0) lim = q.details && q.details.length > 0 ? q.details.reduce((s, d) => s + (parseInt(String(d.limit)) || 0), 0) : 0;
  return lim;
}

/** AI 도움받기·체크리스트 전 '충분히 썼나'의 제한 글자(원본 runAIFeedbackAction·generateChecklist): 제한 값이 있고 숫자로 읽히면 그 값, 아니면 세부 항목 제한 합.
 *  목록 글자수 현황(questionLimit)과 '0' 다루기가 다르다(원본 그대로): 원본 설정의 제한은 글자라 "0" 은 '제한 없음'(10자 규칙)이다.
 *  W-HUB 문항 설정의 숫자 제한은 원본 글자와 같게 본다(0 → "0"). 빈 값(null)은 세부 항목 합 */
export function aiLimit(q: { limit?: unknown; details?: { limit?: unknown }[] }): number {
  const v = typeof q.limit === "number" ? String(q.limit) : q.limit;
  if (v && !isNaN(parseInt(String(v)))) return parseInt(String(v));
  return q.details && q.details.length > 0 ? q.details.reduce((s, d) => s + (parseInt(String(d.limit)) || 0), 0) : 0;
}

/** AI 도움받기·체크리스트를 받을 만큼 썼는지(원본 같은 곳): 표지를 빼고 앞뒤 공백을 지운 글의 글자 수(charCount)가 제한의 60% 이상.
 *  제한이 없으면 도움받기 10자·체크리스트 1자(이때는 띄어쓰기 포함 길이). q 가 없으면(지원학교 문항이 아님) 제한 없음 */
export function aiTextEnough(text: string, q: { limit?: unknown; details?: { limit?: unknown }[] } | null | undefined, includeSpaces: boolean | undefined, kind: "help" | "checklist"): boolean {
  const raw = String(text ?? "").replace(/\[상세분할\]/g, "").trim();
  const lim = q ? aiLimit(q) : 0;
  if (lim > 0) return charCount(raw, includeSpaces) >= lim * 0.6;
  return kind === "help" ? raw.length >= 10 : raw !== "";
}

/** 목록 '글자수 현황'(원본 psProgress, 58 `7d84d7d`): 지원학교 꼬리표 최신 글(없으면 꼬리표 없는 옛 글)의 글자 수를 문항 제한으로 깎지 않고 합산.
 *  제한 합 0 이면 null('정보없음'). percent 는 반올림, width(막대)는 100 에서 멈춘다 */
export function essayProgress(conf: SchoolConf | null, targetSchool: string | null | undefined, progress: CharMap[string] | undefined):
  { written: number; limit: number; percent: number; width: number } | null {
  let limit = 0, written = 0;
  if (conf && conf.questions) {
    const withSpace = conf.includeSpaces !== false, t = (targetSchool || "").trim();
    for (const q of conf.questions) {
      limit += questionLimit(q);
      const qn = String(q.label).trim();
      const c = progress && ((progress[t] && progress[t][qn]) || (progress[""] && progress[""][qn]));
      if (c) written += withSpace ? c.withSpace : c.noSpace;
    }
  }
  if (limit === 0) return null;
  const percent = Math.round((written / limit) * 100) || 0; // -0 은 0 으로(화면 글자는 같음)
  return { written, limit, percent, width: percent > 100 ? 100 : percent };
}

/** 자소서 상태 계산(원본 calcPsStatusForSchool): 한 등록 줄(그 해)의 rows(저장 시각 오름차순 — 다른 학년도 등록 줄의 글은 넣지 않는다)에서 지원학교 꼬리표(또는 빈 꼬리표) 문항 최신 글 중
 *  공백을 뺀 1자 이상이 하나라도 있으면 '작성중', 없으면 '작성전'. 다른 학교 글은 보지 않는다 */
export function essayStatus(rows: EssayRow[], targetSchool: string | null | undefined): "작성전" | "작성중" {
  const school = String(targetSchool || "").trim(), seen = new Set<string>();
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (r.content === null || r.content === undefined) continue;
    const label = String(r.school || "").trim();
    if (label !== "" && label !== school) continue;
    const key = label + "|" + String(r.question);
    if (seen.has(key)) continue;
    seen.add(key);
    if (String(r.content).replace(/\s+/g, "").length > 0) return "작성중";
  }
  return "작성전";
}

/** 저장 뒤 바꿀 상태(원본 savePersonalStatement 3단계): 최종제출은 글이 다 비었을 때만 '작성전', 그 밖은 계산 값이 다르면 그 값. 바꿀 것 없으면 null */
export function nextEssayStatus(cur: string, calc: "작성전" | "작성중"): EssayStatus | null {
  if (cur === "최종제출") return calc === "작성전" ? "작성전" : null;
  return calc !== cur ? calc : null;
}

/** 최종 제출 검사(원본 #btn-submit-ps-final): 학교 문항이 없으면 NO_QUESTIONS, 문항 순서대로 '[상세분할]' 표지를 빼고 앞뒤 공백을 지운 글이
 *  빈 첫 문항이 있으면 UNWRITTEN(그 라벨). 서버가 DB 최신 글로 다시 검사한다(화면 검사만 믿지 않음) */
export function finalSubmitCheck(labels: (string | number)[], textOf: (label: string) => string | null | undefined):
  { ok: true } | { ok: false; reason: "NO_QUESTIONS" } | { ok: false; reason: "UNWRITTEN"; label: string } {
  if (!labels.length) return { ok: false, reason: "NO_QUESTIONS" };
  for (const l of labels) {
    const label = String(l).trim();
    if (String(textOf(label) ?? "").split(SPLIT_MARK).join("").trim() === "") return { ok: false, reason: "UNWRITTEN", label };
  }
  return { ok: true };
}

export type PassKey = "result_1st" | "result_2nd" | "result_final" | "gifted_1st" | "gifted_2nd" | "gifted_final";
export type PassValue = "" | "합" | "불" | "대기";
/** 합불 연쇄(원본 updatePassStatus): 1차 불 → 2차·최종 불, 1차 합·대기 → 2차·최종 대기, 2차 불 → 최종 불, 2차 합·대기 → 최종 대기, 최종은 혼자.
 *  영재학교 1차·2차·최종(gifted_*, 0017)도 같은 규칙으로 영재학교 안에서만 따라 바뀐다(과학고 칸과 서로 건드리지 않음) */
export function passCascade(key: PassKey, value: PassValue): Partial<Record<PassKey, PassValue>> {
  const up: Partial<Record<PassKey, PassValue>> = { [key]: value };
  const p = key.startsWith("gifted_") ? "gifted" : "result";
  const rest = (key.endsWith("_1st") ? [`${p}_2nd`, `${p}_final`] : key.endsWith("_2nd") ? [`${p}_final`] : []) as PassKey[];
  for (const k of rest) {
    if (value === "불") up[k] = "불"; else if (value === "합" || value === "대기") up[k] = "대기";
  }
  return up;
}

/** 학생 링크의 자소서 저장·최종 제출을 서버가 막는 이유(52번 3-3, 59). 선생님 잠금이 먼저, 그다음 최종제출. 막지 않으면 null.
 *  선생님·관리자 저장에는 쓰지 않는다(잠겨도·최종제출 뒤에도 고칠 수 있음, 문서 48 ②) */
export function studentEssayBlock(p: { essay_teacher_lock?: boolean | null; essay_status?: string | null }): "PS_TEACHER_LOCKED" | "ESSAY_FINAL" | null {
  if (p.essay_teacher_lock) return "PS_TEACHER_LOCKED";
  if (p.essay_status === "최종제출") return "ESSAY_FINAL";
  return null;
}
