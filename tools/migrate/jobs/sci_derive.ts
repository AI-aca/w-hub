// 옛 과학고(옛 과학고 저장소) 자료 가운데 글자 칸 안의 JSON·파일 이름을 W-HUB 의 TS 함수로 푸는 부분(6-12). 옮기기(jobs/sci.ts derive)와 전수 대조(sci_compare.ts)가 같은 함수를 쓴다.
//   - 예상질문: 옛 interview_practice 의 질문 칸은 AI 응답 글 그대로(```json 껍데기 포함) → W-HUB parseQuestions(6-10) 로 읽고, 답의 열쇠(질문 제목)는 W-HUB questionTitle.
//     옛 답(answers_json)은 '질문 제목 → 답' JSON 글. 자소서·생기부 질문 제목 어디에도 없는 답은 옮길 곳이 없어 개수로 알린다(버리지 않음 — 목록).
//   - 옛 채점 결과(record_basis, 학생마다 한 줄): 총점 글 → 숫자, 근거 JSON 글 → JSON. 빠진 학기 표시(🚨)는 원본이 학생 칸 record_score_ai 에만 적었으므로
//     그 학생의 record_score_ai 에서 읽는다(총점 글에 붙어 있어도 읽음). 점수 글과 총점이 다르거나 지원학교가 학생 지원학교와 다르면 표시(목록용).
//   - 학교별 문항 설정(settings 'schools' JSON 글) → 학교·문항·세부 항목.
//   - 입학요강·기출 파일: 옛 저장소 파일 이름(ENC_ + base64url 또는 영문 줄임) → 보이는 이름, 종류(입학요강/기출)는 옛 화면의 거르기 낱말로, 학교는 W-HUB matSchoolOf.
// 모양이 깨진 값은 던지지 않고 bad 표시를 단다(옮기기가 목록으로 낸다).
// 칸을 자르지 않는다: W-HUB 칸 길이를 넘는 값은 그 줄을 넣지 않고 목록으로(학생은 '확인 필요' review_long). 합불·자소서 상태가 W-HUB 값 밖이면 바꿔 넣고 목록(value_changed).
//   옛 영재학교 결과(result_gifted)는 따로(giftedOf): '합'·'불' → W-HUB 영재학교 최종(gifted_final, 0017), '대기'·'-'·빈 값 → 빈 값(원장님 12-08 — '대기'는 옛 칸 기본값),
//   그 밖의 값은 넣지 않고 목록(gifted_bad). --gifted=column 일 때만 옮기기·목록에 쓴다.
import { parseQuestions, questionTitle, type IqQuestion } from "../../../supabase/functions/api/lib/admission_iqparse.ts";
import { matSchoolOf, OLD_LINK_RE } from "../../../supabase/functions/api/lib/admission_sci.ts";

export const OLD_REC_BUCKET = "sci_student_records", OLD_MAT_BUCKET = "sci_school_materials";
type Row = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
/** W-HUB 칸 길이(migrations 0003·0015 의 check 와 같음) — 넘으면 자르지 않고 그 줄을 넣지 않음 */
const ANSWER_MAX = 20000, Q_CONTENT_MAX = 3000, DETAIL_TITLE_MAX = 200;
export const STUDENT_MAX: [string, string, number][] = [["phone", "student_contact", 40], ["parent", "parent_contact", 40], ["math", "math_teacher", 40], ["sci", "science_teacher", 40],
  ["smemo", "student_memo", 5000], ["lock_note", "ps_teacher_lock_note", 300], ["target", "target_school", 60]];
/** 합불·자소서 상태: W-HUB 가 받는 값(밖이면 합불은 빈 값·상태는 '작성전'으로 바꿔 넣고 목록) */
export const RESULT_OK = ["", "합", "불", "대기"], STATUS_OK = ["작성전", "작성중", "최종제출"];
export const resultOf = (v: unknown) => (RESULT_OK.includes(str(v)) ? str(v) : ""), statusOf = (v: unknown) => (STATUS_OK.includes(str(v)) ? str(v) : "작성전");
/** 옛 영재학교 결과 → W-HUB 영재학교 최종(gifted_final). 옛 칸은 한 칸(최종 결과)뿐이라 1차·2차·지원학교는 빈 값. GIFTED_EMPTY 는 빈 값으로 정한 값, 그 밖은 giftedBad(넣지 않고 목록) */
export const GIFTED_FINAL = ["합", "불"], GIFTED_EMPTY = ["", "-", "대기"];
export const giftedOf = (v: unknown) => (GIFTED_FINAL.includes(str(v)) ? str(v) : ""), giftedBad = (v: unknown) => ![...GIFTED_FINAL, ...GIFTED_EMPTY].includes(str(v));

/** 질문 칸: 비었으면 none, 읽히면 질문 목록, 아니면 bad */
export function questionsOf(raw: unknown): { qs: IqQuestion[] | null; bad: boolean } {
  if (str(raw).trim() === "") return { qs: null, bad: false };
  try { return { qs: parseQuestions(str(raw)), bad: false }; } catch { return { qs: null, bad: true }; }
}
/** 답 칸: {제목: 답}. 비었으면 빈 것, 객체가 아니면 bad. 빈 답은 옮기지 않는다(W-HUB 에서도 없는 것과 같음) */
export function answersOf(raw: unknown): { ans: Record<string, string>; bad: boolean } {
  if (str(raw).trim() === "") return { ans: {}, bad: false };
  let v: unknown;
  try { v = JSON.parse(str(raw)); } catch { return { ans: {}, bad: true }; }
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ans: {}, bad: true };
  const out: Record<string, string> = {};
  for (const [k, a] of Object.entries(v as Row)) if (str(a) !== "") out[k] = typeof a === "string" ? a : JSON.stringify(a);
  return { ans: out, bad: false };
}
/** 예상질문 한 줄 → 종류별 질문·답 줄(제목이 1~1000자인 것만), 옮길 곳 없는 답 수. 20000자를 넘는 답은 자르지 않고 넣지 않음(ans_long, 목록) */
export function interviewOf(r: Row) {
  const ps = questionsOf(r.ps_raw), rec = questionsOf(r.rec_raw), a = answersOf(r.ans_raw);
  const answers: { kind: "ps" | "record"; title: string; answer: string }[] = [], used = new Set<string>();
  for (const [kind, q] of [["ps", ps.qs], ["record", rec.qs]] as const) {
    if (!q) continue;
    for (const t of new Set(q.map(questionTitle))) if (t in a.ans) { if (a.ans[t].length <= ANSWER_MAX) answers.push({ kind, title: t, answer: a.ans[t] }); used.add(t); }
  }
  return { ps: ps.qs, rec: rec.qs, ps_bad: ps.bad, rec_bad: rec.bad, ans_bad: a.bad, answers, ans_orphan: Object.keys(a.ans).filter((k) => !used.has(k)).length,
    ans_long: Object.entries(a.ans).filter(([k, x]) => used.has(k) && x.length > ANSWER_MAX).length };
}

/** 옛 총점 글 → 숫자(-100~400 밖이거나 숫자가 없으면 null) · 🚨 표시 */
export function totalOf(raw: unknown): { total: number | null; missing: boolean; bad: boolean } {
  const s = str(raw), m = s.match(/-?\d+(?:\.\d+)?/);
  const n = m ? Number(m[0]) : NaN, ok = Number.isFinite(n) && n >= -100 && n <= 400;
  return { total: ok ? n : null, missing: s.includes("🚨"), bad: s.trim() !== "" && !ok };
}
/** 근거 JSON 글 → JSON(객체·배열만). 비었으면 {} */
export function detailsOf(raw: unknown): { details: unknown; bad: boolean } {
  if (raw && typeof raw === "object") return { details: raw, bad: false };
  if (str(raw).trim() === "") return { details: {}, bad: false };
  try {
    const v = JSON.parse(str(raw));
    return v && typeof v === "object" ? { details: v, bad: false } : { details: {}, bad: true };
  } catch { return { details: {}, bad: true }; }
}

export interface SchoolConf { name: string; year: number | null; spaces: boolean; questions: { label: string; content: string; limit: number | null; details: { title: string; limit: number | null }[] }[] }
const lim = (v: unknown) => (v === null || v === undefined || str(v).trim() === "" || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.min(100000, Math.round(Number(v)))));
/** settings 'schools' → 학교 목록. 모양이 틀리면 bad(그 학교·문항은 옮기지 않음). 라벨 1~40자·학교 이름 1~60자·문항 글 3000자·세부 제목 200자 밖이면 그 학교 bad(자르지 않음) */
export function schoolsOf(raw: unknown): { schools: SchoolConf[]; bad: number } {
  let v: unknown = raw;
  if (typeof raw === "string") { try { v = JSON.parse(raw); } catch { return { schools: [], bad: 1 }; } }
  if (!Array.isArray(v)) return { schools: [], bad: 1 };
  const out: SchoolConf[] = [];
  let bad = 0;
  for (const s0 of v) {
    const s = (s0 && typeof s0 === "object" ? s0 : {}) as Row, name = str(s.name).trim();
    const qs = Array.isArray(s.questions) ? s.questions as Row[] : [];
    const y = Number(str(s.admissionYear).match(/20\d{2}/)?.[0] ?? NaN);
    const labels = qs.map((q) => str(q?.label).trim());
    if (!name || name.length > 60 || labels.some((l) => !l || l.length > 40) || new Set(labels).size !== labels.length ||
      qs.some((q) => str(q?.content).length > Q_CONTENT_MAX || (Array.isArray(q?.details) ? q.details as Row[] : []).some((d) => str(d?.title).length > DETAIL_TITLE_MAX))) { bad++; continue; }
    out.push({ name, year: Number.isInteger(y) ? y : null, spaces: s.includeSpaces !== false,
      questions: qs.map((q, i) => ({ label: labels[i], content: str(q.content), limit: lim(q.limit),
        details: (Array.isArray(q.details) ? q.details as Row[] : []).map((d) => ({ title: str(d?.title), limit: lim(d?.limit) })) })) });
  }
  return { schools: out, bad };
}

/** 옛 생기부 주소(record_link) → 옛 저장소 sci_student_records 안 위치(그 저장소 주소가 아니면 null) */
export function recPathOf(link: unknown): string | null {
  const m = str(link).match(new RegExp(`/${OLD_REC_BUCKET}/([^?#]+)`));
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

// 옛 파일 이름의 영문 줄임 → 한글(옛 화면이 보이던 이름). 긴 것부터 바꾼다(incheon_jinsan 이 incheon 보다 먼저)
const ROMAN: [string, string][] = [["incheon_jinsan", "인천진산과학고"], ["gyeonggibuk", "경기북과학고"], ["bundang", "분당중앙과학고"], ["bucheon", "부천과학고"],
  ["incheon", "인천과학고"], ["admission", "입학전형"], ["jaseoseo", "자소서"], ["exam", "기출문항"]];
/** 옛 입학요강·기출 파일 이름 → 보이는 이름 */
export function matNameOf(name: string): string {
  if (name.startsWith("ENC_")) {
    try {
      let b = name.replace(/^ENC_/, "").replace(/\.pdf$/, "").replace(/-/g, "+").replace(/_/g, "/");
      while (b.length % 4) b += "=";
      return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)));
    } catch {
      try { return decodeURIComponent(name); } catch { return name; }
    }
  }
  let n = name.replace(".pdf", "");
  for (const [k, v] of ROMAN) n = n.split(k).join(v);
  return n.replace(/_/g, " ") + ".pdf";
}
/** 종류: 옛 화면의 [입학요강] 거르기 낱말이면 guide, [기출문제] 낱말이면 exam(둘 다면 입학요강), 아니면 null(옮기지 않고 목록) */
export function matKindOf(dname: string): "guide" | "exam" | null {
  if (/입학전형|입학요강|자소서/.test(dname)) return "guide";
  if (/기출문항|기출문제/.test(dname)) return "exam";
  return null;
}

/** 옮기기 derive: 원본 줄에 칸을 더한다(줄 수 그대로) */
export function deriveSci(rows: Row[]): void {
  const objs = new Map(rows.filter((r) => r.t === "obj").map((r) => [`${r.bucket}/${r.name}`, r]));
  // 자식 줄은 학생을 student_link 로 가리킨다(링크가 빈 옛 학생은 번호로 — 원본 화면과 같음)
  const stu = new Map<string, Row>();
  for (const r of rows) if (r.t === "student") { stu.set(str(r.id), r); if (str(r.link)) stu.set(str(r.link), r); }
  const withBasis = new Set(rows.filter((r) => r.t === "basis").map((r) => stu.get(str(r.link))).filter(Boolean));
  for (const r of rows) {
    if (r.t === "student") {
      const p = recPathOf(r.rlink), o = p ? objs.get(`${OLD_REC_BUCKET}/${p}`) : undefined;
      const long = STUDENT_MAX.filter(([k, , n]) => str(r[k]).length > n).map(([, col]) => col);
      if (p && p.split("/").pop()!.length > 200) long.push("record_link(파일 이름)");
      const changed = [["r1", "result_1st"], ["r2", "result_2nd"], ["rf", "result_final"]].filter(([k]) => resultOf(r[k]) !== str(r[k])).map(([, col]) => col);
      if (str(r.status) !== "" && statusOf(r.status) !== str(r.status)) changed.push("cover_letter_status");
      Object.assign(r, { rpath: p, rsize: o ? Number(o.size ?? 0) : 0, robj: !!o, rat: o?.at ?? null, link_ok: OLD_LINK_RE.test(str(r.link)),
        score_no_basis: str(r.score_ai).trim() !== "" && !withBasis.has(r), long_fields: long, changed_fields: changed, gifted_bad: giftedBad(r.gifted) });
    } else if (r.t === "iq") Object.assign(r, interviewOf(r));
    else if (r.t === "basis") {
      const t = totalOf(r.total_raw), d = detailsOf(r.details_raw), st = stu.get(str(r.link));
      const sa = st && str(st.score_ai).trim() !== "" ? totalOf(st.score_ai) : null;
      Object.assign(r, { total: t.total, missing: t.missing || !!sa?.missing, total_bad: t.bad, details: d.details, details_bad: d.bad,
        score_differs: !!sa && sa.total !== t.total, target_differs: !!st && str(st.target) !== str(r.target) });
    } else if (r.t === "set" && r.key === "schools") {
      const s = schoolsOf(r.value);
      Object.assign(r, { schools: s.schools, schools_bad: s.bad });
    } else if (r.t === "obj" && r.bucket === OLD_MAT_BUCKET) {
      const dname = matNameOf(str(r.name)), pdf = str(r.name).endsWith(".pdf");
      Object.assign(r, { pdf, dname, kind: pdf ? matKindOf(dname) : null, school: matSchoolOf(dname) });
    }
  }
}
