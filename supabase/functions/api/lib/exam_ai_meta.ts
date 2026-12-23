// 시험지 AI 분석(항목 150) — 시험지에 인쇄된 시험 정보(② 원문 읽기의 detected_meta)와 사용자가 고른 열쇠 대조. 판정은 이 서버 규칙이 한다(AI 값은 단서).
//   쪽마다 읽은 값을 합친다(mergeMeta): 같은 칸이 쪽마다 다르면 '엇갈림'(conflict, 멈추지 않고 검수 화면에 표시) —
//     다만 가장 많은 쪽의 값(top)이 고른 값과 다르면 미스매칭으로 멈춘다(judgeSplit — 시험지 정보 최우선. 같은 수로 갈렸고 다른 값이 있으면 reason split 으로 바꾸기 막음).
//   칸별 판정(judgeMeta): match(같음) · mismatch(다름 — 하나라도 있으면 ③ 전에 멈추고 경고) · unknown(인쇄 안 됨·판독 불가 — 고른 값으로 진행) · conflict.
//     학교: 공백 빼고 '중학교→중'·'고등학교→고' 로 줄인 뒤 같은 작업공간의 학교 명부와 비교. 같지 않으면 앞의 시·도 이름(서울·인천광역시 …)을 더 떼고 다시 견준다(총괄 결정 10 — 별칭 표 없음).
//       그래도 다르면 다른 학교면 그 학교 번호를 후보로, 명부에 없으면 '명부에 없는 학교'. 경고 창에서 선생님이 [같은 학교가 맞음](anaAiMeta school_ok)으로 확인할 수 있다 —
//       확인한 시험지 학교 글자(school_ok)는 판정에 남아 다시 판정해도 같은 글자면 같음으로 본다.
//     학년도·학년·학기: 숫자. 시험 시기: '중간'·'기말' 글자, 없으면 '1차' → 중간 · '2차' → 기말(총괄 결정 7 — W-HUB 열쇠는 학기마다 시험 둘(중간·기말)이므로
//       1차·2차 지필을 차례로 대조). 그렇게 정했으면 판정에 note 로 시험지 글을 그대로 보인다. AI 값과 시험지 글이 엇갈리거나 3차 등은 '확인 못 함'(확정 전 확인 meta).
//     과목: 그 센터 과목 이름과 비교(글자에 과목 이름이 들어 있으면 그 과목).
//   시험지 정보가 우선이다(원장님 결정): 미스매칭이면 [시험지 정보로 바꾸기]만 있고 '고른 값 그대로'는 없다(sheetKey).
//   AI 가 잘못 읽었으면 원문의 detected_meta 를 고친 뒤 [다시 판정](anaAiMeta recheck) — 고친 값이 AI 원본보다 먼저다(exam_ai_job.ts judgeRun).
import { normTerm } from "./paper_calc.ts";

export const META_FIELDS = ["school", "year", "grade", "semester", "period", "subject"] as const;
export type MetaField = typeof META_FIELDS[number];
export const META_KO: Record<MetaField, string> = { school: "학교", year: "학년도", grade: "학년", semester: "학기", period: "시험", subject: "과목" };
type Val = string | number;
/** vals = 쪽마다 읽은 서로 다른 값(쪽 차례) · top = 엇갈릴 때 가장 많은 쪽에서 읽은 값(같은 수면 null) */
export interface Merged { value: Val | null; texts: string[]; pages: string[]; conflict: boolean; vals?: Val[]; top?: Val | null }
export type MetaState = "match" | "mismatch" | "unknown" | "conflict";
/** reason: not_in_roster = 시험지 학교가 명부에 없음 · split = 쪽마다 다르게 읽혔고 같은 수로 갈려 어느 값인지 정할 수 없음(둘 다 [시험지 정보로 바꾸기]를 막는다) */
export interface FieldCheck { state: MetaState; cur: Val; sheet: Val | null; text: string; sheet_id?: number; reason?: "not_in_roster" | "split"; note?: string; ok_by_teacher?: boolean }
/** school_ok = 선생님이 '같은 학교'라고 확인한 시험지 학교 글자(줄인 값) */
export interface MetaCheck { fields: Record<MetaField, FieldCheck>; mismatch: boolean; blocked: boolean; unknown: MetaField[]; school_ok?: string }
export interface CurKey { school_id: number; school: string; year: number; grade: number; semester: number; period: string; subject: string; center_id: number }
export interface RosterSchool { id: number; name: string; center_id: number }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const txt = (v: unknown): string => (v == null ? "" : String(v).replace(/\s+/g, " ").trim().slice(0, 80));
/** 학교 이름 줄이기: 공백 빼고 '중학교' → '중', '고등학교' → '고'(명부 이름도 같은 규칙으로 줄여 비교) */
export const normSchool = (v: string): string => v.replace(/\s+/g, "").replace(/중학교$/, "중").replace(/고등학교$/, "고");
/** 앞의 시·도 이름(광역시·도 이름과 그 꼬리말)을 뗀 학교 이름 — 한 번만 떼고, 뗀 뒤 남은 것이 학교 종류뿐(중·고·여중·여고·여자고 등)이거나 두 글자 미만이면 떼지 않는다
 *  (서울여고 와 부산여고 가 둘 다 여고 가 되지 않게 — 검수 Rv286 2차 꼭 1). 비교는 한쪽만 뗀다(judgeMeta).
 *  공개 금지 낱말(센터 이름)과 겹치는 시 이름 하나는 목록에 넣지 않았다 — 그 지역 학교 이름이 다르게 적히면 선생님이 [같은 학교가 맞음]으로 확인한다 */
const REGION = /^(서울|부산|대구|인천|광주|대전|울산|경기|강원|충북|충남|충청북도|충청남도|전북|전남|전라북도|전라남도|경북|경남|경상북도|경상남도|제주)(특별시|광역시|특별자치시|특별자치도|시|도)?/;
const ONLY_KIND = /^(여자|남자|여|남)?(중|고)$/;
export const schoolCore = (v: string): string => { const n = normSchool(v), c = n.replace(REGION, ""); return c.length >= 2 && !ONLY_KIND.test(c) ? c : n; };
/** '1차' → 중간 · '2차' → 기말(둘 다 있거나 다른 차수면 null). '1·2차' · '1,2차' · '1~2차' 처럼 묶어 적은 것도 둘 다(검수 Rv286 2차 5) */
export const orderTerm = (t: string): "중간" | "기말" | null => {
  const both = /(?<!\d)1\s*[·.,~\-–]\s*2\s*차/.test(t);
  const one = /(?<!\d)1\s*차/.test(t), two = /(?<!\d)2\s*차/.test(t), other = /(?<!\d)([3-9]|\d{2,})\s*차/.test(t);
  return both || other || one === two ? null : one ? "중간" : "기말";
};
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
    case "period": {
      const v = txt(o.value), val = v === "중간" || v === "기말" ? v : null, fromText = normTerm(t) ?? orderTerm(t);
      if (val && fromText && val !== fromText) return null; // AI 값과 시험지 글이 엇갈림 — 판단이 안 되면 선생님이 확인(확인 못 함)
      return val ?? fromText;
    }
    case "subject": { const v = txt(o.value) || t; return v ? v.replace(/\s+/g, "") : null; }
  }
}

/** 쪽마다 읽은 detected_meta 합치기 */
export function mergeMeta(pages: { page_key: string; meta: unknown }[]): Record<MetaField, Merged> {
  const out = {} as Record<MetaField, Merged>;
  for (const f of META_FIELDS) {
    const vals = new Map<string, Val>(), n = new Map<string, number>(), texts: string[] = [], at: string[] = [];
    for (const p of pages) {
      const raw = obj(p.meta)[f], v = normField(f, raw);
      if (v === null) continue;
      vals.set(String(v), v);
      n.set(String(v), (n.get(String(v)) ?? 0) + 1);
      const t = txt(obj(raw).text);
      if (t && !texts.includes(t)) texts.push(t);
      if (!at.includes(p.page_key)) at.push(p.page_key);
    }
    const counts = [...n.values()].sort((a, b) => b - a), most = [...n.entries()].find(([, c]) => c === counts[0])?.[0];
    const top = vals.size > 1 && counts[0] > counts[1] ? vals.get(most!)! : null;
    out[f] = { value: vals.size === 1 ? [...vals.values()][0] : null, texts: texts.slice(0, 5), pages: at.slice(0, 10), conflict: vals.size > 1,
      ...(vals.size > 1 ? { vals: [...vals.values()], top } : {}) };
  }
  return out;
}

/** 칸 하나를 읽은 값 하나(v)로 판정한다(judgeMeta 가 칸마다 부름). g = 그 칸을 합친 것(글·쪽 기록) */
function judgeOne(f: MetaField, v: Val, g: Merged, cur: CurKey, curV: Val, roster: RosterSchool[], subjects: string[], schoolOk: string): FieldCheck {
  const text = g.texts.join(" / "), base = { cur: curV, sheet: v, text };
  if (f === "school") {
    // 똑같은 이름이 없으면 한쪽만 시·도 이름을 떼고 비교(시험지만 떼거나 명부만 떼거나 — 둘 다 떼면 '서울여자고'·'부산여자고' 같은 다른 학교가 같아짐, 검수 Rv286 2차 꼭 1)
    const sv = String(v), exact = roster.filter((r) => normSchool(r.name) === sv);
    const hits = exact.length ? exact : roster.filter((r) => schoolCore(sv) === normSchool(r.name) || sv === schoolCore(r.name));
    if (hits.some((r) => r.id === cur.school_id)) return { ...base, state: "match", ...(exact.length ? {} : { note: "시·도 이름을 떼고 같은 학교로 봄" }) };
    // 선생님 확인은 명부에 없는 이름일 때만(명부의 다른 학교로 읽힌 것은 [시험지 정보로 바꾸기]만 — 검수 Rv286 2차 꼭 2)
    if (schoolOk && schoolOk === v && !hits.length) return { ...base, state: "match", ok_by_teacher: true, note: "선생님이 같은 학교라고 확인함" };
    if (hits.length) {
      const pick = hits.find((r) => r.center_id === cur.center_id) ?? hits[0];
      return { ...base, state: "mismatch", sheet: pick.name, sheet_id: pick.id };
    }
    return { ...base, state: "mismatch", reason: "not_in_roster" };
  }
  if (f === "subject") {
    const sv = String(v), names = subjects.map((x) => x.replace(/\s+/g, ""));
    const exact = names.find((x) => x === sv), within = names.filter((x) => sv.includes(x)).sort((a, b) => b.length - a.length)[0];
    const got = exact ?? within;
    return !got ? { ...base, state: "unknown" }
      : got === cur.subject.replace(/\s+/g, "") ? { ...base, state: "match", sheet: got }
      : { ...base, state: "mismatch", sheet: subjects[names.indexOf(got)] };
  }
  const note = f === "period" && g.texts.some((t) => !normTerm(t) && orderTerm(t)) ? `시험지 '${text}' — 학기마다 시험이 둘(중간·기말)이라 1차는 중간, 2차는 기말로 봄` : undefined;
  return { ...base, state: v === curV ? "match" : "mismatch", ...(note ? { note } : {}) };
}

/** 쪽마다 다르게 읽힌 칸 — 시험지 정보 최우선(원장님 결정): 가장 많은 쪽에서 읽은 값(top)으로 판정한다.
 *  top 이 고른 값과 다르면 미스매칭으로 멈춘다(소수 쪽만 고른 값과 같아도 통과가 아님 — 검수 Rv304 중간 1: 기말 셋·중간 하나, 고른 값 중간).
 *  top 이 고른 값과 같거나 판단할 수 없으면(과목 목록에 없는 이름 등 — 검수 Rv304 낮음 1) '쪽마다 다름'(멈추지 않고 검수에서 확인).
 *  같은 수로 갈리면(top 없음) 다른 값이 하나라도 있으면 어느 값인지 정할 수 없어 멈추고 [시험지 정보로 바꾸기]를 막는다(reason split — 시험지 정보를 고쳐 다시 비교) */
function judgeSplit(g: Merged, one: (v: Val) => FieldCheck, base: { cur: Val; sheet: null; text: string }): FieldCheck {
  const note = `쪽마다 다르게 읽음(${base.text})`;
  if (g.top !== null && g.top !== undefined) {
    const top = one(g.top);
    if (top.state === "mismatch") return { ...top, note: `${note} — 가장 많은 쪽의 값으로 봄` };
    // 선생님이 같은 학교라고 확인한 값이면 그 표시를 남긴다(검수 Rv304 낮음 2)
    return { ...base, state: "conflict", ...(top.ok_by_teacher ? { ok_by_teacher: true, note: `${note} — 가장 많은 쪽의 값은 선생님이 같은 학교라고 확인함` } : {}) };
  }
  const each = (g.vals ?? []).map(one);
  if (!each.some((x) => x.state === "mismatch")) return { ...base, state: "conflict" };
  return { ...base, state: "mismatch", reason: "split", note: `${note} — 같은 수로 갈려 어느 값인지 정할 수 없음` };
}

/** 고른 열쇠와 칸별 대조. roster = 같은 작업공간 학교(지금 운영 센터), subjects = 지금 센터의 과목 이름 */
export function judgeMeta(m: Record<MetaField, Merged>, cur: CurKey, roster: RosterSchool[], subjects: string[], schoolOk = ""): MetaCheck {
  const fields = {} as Record<MetaField, FieldCheck>;
  const curOf: Record<MetaField, Val> = { school: cur.school, year: cur.year, grade: cur.grade, semester: cur.semester, period: cur.period, subject: cur.subject };
  for (const f of META_FIELDS) {
    const g = m[f], one = (v: Val) => judgeOne(f, v, g, cur, curOf[f], roster, subjects, schoolOk);
    if (g.conflict) { fields[f] = judgeSplit(g, one, { cur: curOf[f], sheet: null, text: g.texts.join(" / ") }); continue; }
    fields[f] = g.value === null ? { cur: curOf[f], sheet: null, text: g.texts.join(" / "), state: "unknown" } : one(g.value);
  }
  const all = META_FIELDS.map((f) => fields[f]);
  return {
    fields, mismatch: all.some((x) => x.state === "mismatch"), blocked: fields.school.reason === "not_in_roster" || all.some((x) => x.reason === "split"),
    unknown: META_FIELDS.filter((f) => fields[f].state === "unknown" || fields[f].state === "conflict"),
    ...(schoolOk ? { school_ok: schoolOk } : {}),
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
