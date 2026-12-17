// 시험지 AI 분석(항목 150) — 시험지에 인쇄된 시험 정보(② 원문 읽기의 detected_meta)와 사용자가 고른 열쇠 대조. 판정은 이 서버 규칙이 한다(AI 값은 단서).
//   쪽마다 읽은 값을 합친다(mergeMeta): 같은 칸이 쪽마다 다르면 '엇갈림'(conflict, 멈추지 않고 검수 화면에 표시).
//   칸별 판정(judgeMeta): match(같음) · mismatch(다름 — 하나라도 있으면 ③ 전에 멈추고 경고) · unknown(인쇄 안 됨·판독 불가 — 고른 값으로 진행) · conflict.
//     학교: 공백 빼고 '중학교→중'·'고등학교→고' 로 줄인 뒤 같은 작업공간의 학교 명부와 비교. 다른 학교면 그 학교 번호를 후보로, 명부에 없으면 '명부에 없는 학교'(바꿀 수 없음 — 멈춤).
//     학년도·학년·학기: 숫자. 시험 시기: '중간'·'기말' 글자만(1차·2차 지필은 학교마다 달라 규칙 확정 전까지 unknown).
//     과목: 그 센터 과목 이름과 비교(글자에 과목 이름이 들어 있으면 그 과목).
//   시험지 정보가 우선이다(원장님 결정): 미스매칭이면 [시험지 정보로 바꾸기]만 있고 '고른 값 그대로'는 없다(sheetKey).
//   AI 가 잘못 읽었으면 원문의 detected_meta 를 고친 뒤 [다시 판정](anaAiMeta recheck) — 고친 값이 AI 원본보다 먼저다(exam_ai_job.ts judgeRun).
import { normTerm } from "./paper_calc.ts";

export const META_FIELDS = ["school", "year", "grade", "semester", "period", "subject"] as const;
export type MetaField = typeof META_FIELDS[number];
export const META_KO: Record<MetaField, string> = { school: "학교", year: "학년도", grade: "학년", semester: "학기", period: "시험", subject: "과목" };
type Val = string | number;
export interface Merged { value: Val | null; texts: string[]; pages: string[]; conflict: boolean }
export type MetaState = "match" | "mismatch" | "unknown" | "conflict";
export interface FieldCheck { state: MetaState; cur: Val; sheet: Val | null; text: string; sheet_id?: number; reason?: "not_in_roster" }
export interface MetaCheck { fields: Record<MetaField, FieldCheck>; mismatch: boolean; blocked: boolean; unknown: MetaField[] }
export interface CurKey { school_id: number; school: string; year: number; grade: number; semester: number; period: string; subject: string; center_id: number }
export interface RosterSchool { id: number; name: string; center_id: number }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const txt = (v: unknown): string => (v == null ? "" : String(v).replace(/\s+/g, " ").trim().slice(0, 80));
/** 학교 이름 줄이기: 공백 빼고 '중학교' → '중', '고등학교' → '고'(명부 이름도 같은 규칙으로 줄여 비교) */
export const normSchool = (v: string): string => v.replace(/\s+/g, "").replace(/중학교$/, "중").replace(/고등학교$/, "고");
const intIn = (v: unknown, lo: number, hi: number): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= lo && n <= hi ? n : null;
};

/** 칸 하나를 비교할 값으로(없거나 못 읽으면 null) */
export function normField(f: MetaField, raw: unknown): Val | null {
  const o = obj(raw), t = txt(o.text);
  switch (f) {
    case "school": return t ? normSchool(t) : null;
    case "year": return intIn(o.value, 2000, 2100) ?? intIn(t.match(/(20\d{2})/)?.[1], 2000, 2100);
    // 앞에 숫자가 붙으면 학년이 아니다('2023학년도 2학년' 의 2023 끝자리 3 을 잡지 않게), '학년도' 도 학년이 아니다
    case "grade": return intIn(o.value, 1, 3) ?? intIn(t.match(/(?<!\d)([1-3])\s*학년(?!도)/)?.[1], 1, 3);
    case "semester": return intIn(o.value, 1, 2) ?? intIn(t.match(/(?<!\d)([12])\s*학기/)?.[1], 1, 2);
    case "period": { const v = txt(o.value); return v === "중간" || v === "기말" ? v : normTerm(t); }
    case "subject": { const v = txt(o.value) || t; return v ? v.replace(/\s+/g, "") : null; }
  }
}

/** 쪽마다 읽은 detected_meta 합치기 */
export function mergeMeta(pages: { page_key: string; meta: unknown }[]): Record<MetaField, Merged> {
  const out = {} as Record<MetaField, Merged>;
  for (const f of META_FIELDS) {
    const vals = new Map<string, Val>(), texts: string[] = [], at: string[] = [];
    for (const p of pages) {
      const raw = obj(p.meta)[f], v = normField(f, raw);
      if (v === null) continue;
      vals.set(String(v), v);
      const t = txt(obj(raw).text);
      if (t && !texts.includes(t)) texts.push(t);
      if (!at.includes(p.page_key)) at.push(p.page_key);
    }
    out[f] = { value: vals.size === 1 ? [...vals.values()][0] : null, texts: texts.slice(0, 5), pages: at.slice(0, 10), conflict: vals.size > 1 };
  }
  return out;
}

/** 고른 열쇠와 칸별 대조. roster = 같은 작업공간 학교(지금 운영 센터), subjects = 지금 센터의 과목 이름 */
export function judgeMeta(m: Record<MetaField, Merged>, cur: CurKey, roster: RosterSchool[], subjects: string[]): MetaCheck {
  const fields = {} as Record<MetaField, FieldCheck>;
  const curOf: Record<MetaField, Val> = { school: cur.school, year: cur.year, grade: cur.grade, semester: cur.semester, period: cur.period, subject: cur.subject };
  for (const f of META_FIELDS) {
    const g = m[f], text = g.texts.join(" / ");
    const base = { cur: curOf[f], sheet: g.value, text };
    if (g.conflict) { fields[f] = { ...base, state: "conflict" }; continue; }
    if (g.value === null) { fields[f] = { ...base, state: "unknown" }; continue; }
    if (f === "school") {
      const hits = roster.filter((r) => normSchool(r.name) === g.value);
      if (hits.some((r) => r.id === cur.school_id)) fields[f] = { ...base, state: "match" };
      else if (hits.length) {
        const pick = hits.find((r) => r.center_id === cur.center_id) ?? hits[0];
        fields[f] = { ...base, state: "mismatch", sheet: pick.name, sheet_id: pick.id };
      } else fields[f] = { ...base, state: "mismatch", reason: "not_in_roster" };
      continue;
    }
    if (f === "subject") {
      const sv = String(g.value), names = subjects.map((x) => x.replace(/\s+/g, ""));
      const exact = names.find((x) => x === sv), within = names.filter((x) => sv.includes(x)).sort((a, b) => b.length - a.length)[0];
      const got = exact ?? within;
      fields[f] = !got ? { ...base, state: "unknown" }
        : got === cur.subject.replace(/\s+/g, "") ? { ...base, state: "match", sheet: got }
        : { ...base, state: "mismatch", sheet: subjects[names.indexOf(got)] };
      continue;
    }
    fields[f] = { ...base, state: g.value === curOf[f] ? "match" : "mismatch" };
  }
  const all = META_FIELDS.map((f) => fields[f]);
  return {
    fields, mismatch: all.some((x) => x.state === "mismatch"), blocked: fields.school.reason === "not_in_roster",
    unknown: META_FIELDS.filter((f) => fields[f].state === "unknown" || fields[f].state === "conflict"),
  };
}

/** [시험지 정보로 바꾸기]: 다른 칸만 시험지 값으로 바꾼 열쇠(서버가 이 열쇠로 범위·과목·중복을 다시 검사한다) */
export function sheetKey(cur: CurKey, c: MetaCheck): { school_id: number; school_year: number; subject: string; grade: number; semester: number; period: string } {
  const f = c.fields, pick = <T extends Val>(k: MetaField, now: T): T => (f[k].state === "mismatch" && f[k].sheet !== null ? f[k].sheet as T : now);
  return {
    school_id: f.school.state === "mismatch" && f.school.sheet_id ? f.school.sheet_id : cur.school_id,
    school_year: pick("year", cur.year), subject: pick("subject", cur.subject), grade: pick("grade", cur.grade),
    semester: pick("semester", cur.semester), period: pick("period", cur.period),
  };
}
