// 온라인 진단 옛 자료(diag_sheet.ts 14종 줄) → W-HUB 0031 표가 담는 칸만 남긴 꼴(projection). 총괄 결정(B안, 12-17).
//   SQL 어댑터(diag_store_sql.ts)는 DB 에서 이 꼴 그대로 다시 읽는다. 그래서 plan · run · compare 는 원본·대상 모두 이 꼴로 개수·sha256 을 견준다.
//   0031 에 칸이 없는 값은 옮기지 않고 EXCLUDED(칸 단위 '일부러 다름')와 dropped(값 단위 개수)로 보고한다. 화면이 읽는 칸(score_breakdown·config)에 숨겨 넣지 않는다.
// 순수 함수(DB 없음). 출력에는 개수·칸 이름만(학생 이름·점수 없음).
import { type Kind, KINDS, type Rec, type Records } from "./diag_sheet.ts";
import { mediaTarget } from "./diag_media.ts";

/** 0031 에 칸이 없어 옮기지 않는 칸(종류 · 칸 · 까닭) */
export const EXCLUDED: { kind: Kind; field: string; why: string }[] = [
  { kind: "settings", field: "(종류 전체)", why: "일반 설정 키/값을 담을 작업공간 표가 없음(bank.settings 는 고유명사·세부영역뿐, core.settings 는 전역 표). 로고·배너는 '로고·배너'로, 시험지·학급은 따로 옮김" },
  { kind: "class_avg", field: "legacy_row", why: "diag_class_avg 에 원본 행 번호 칸 없음" },
  { kind: "papers", field: "created_date", why: "bank.papers 에 만든 날 칸 없음(시험 학년도는 --school-year 로 넘긴 값)" },
  { kind: "questions", field: "image(url:…)", why: "드라이브 주소가 아닌 사진 글자는 bank.media 줄이 없어 이을 수 없음(빈칸으로)" },
  { kind: "questions", field: "choices(배열 아님)", why: "choices 칸은 jsonb 배열만(읽지 못한 보기 글자는 빈 배열로)" },
  { kind: "bundles", field: "image·audio(url:…)", why: "드라이브 주소가 아닌 글자는 bank.media 줄이 없어 이을 수 없음(빈칸으로)" },
  { kind: "attempts", field: "rate", why: "assess.attempts 에 정답률 칸 없음(총점·만점으로 다시 셈)" },
  { kind: "attempts", field: "input_mode", why: "assess.attempts 에 입력 방식 칸 없음" },
  { kind: "attempts", field: "test_date 의 시각", why: "test_date 는 date 칸(날만). 날짜 꼴이 아닌 글자는 빈 값" },
  { kind: "item_details", field: "legacy_row", why: "응시 줄(attempts.legacy_row)에 한 번만 둠 — 줄이 밀려도 문항 점수를 다시 쓰지 않게" },
  { kind: "item_details", field: "raw·len", why: "문항별상세 원문 JSON 글자를 담을 칸 없음(원문 지문 대조는 못 함 — 문항마다 펼친 값만 대조)" },
  { kind: "item_details", field: "items[].id·type·correct_answer·graded·verified", why: "assess.items·item_scores 에 칸 없음" },
  { kind: "comments", field: "section_raw 줄", why: "영역 코멘트 JSON 을 읽지 못한 원문 한 줄 — attempt_comments 는 영역 이름 없는 'section' 줄을 막음" },
];

/** 문항별상세의 빈 영역·난이도를 문제은행 문항 값으로 채운 수(문항 점수 줄 단위) */
export interface Filled { attempts: number; rows: number; /** 같은 시험지·같은 번호 문항이 없거나 둘 이상이거나 그 값도 비어 빈칸으로 남긴 줄 */ left_blank: number }
export interface Projected { records: Records; dropped: Record<string, number>; filled: Filled }

const bump = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
const str = (v: unknown) => (v == null ? "" : String(v));
/** 0031 숫자 칸(numeric(6,1)·(7,1)·(8,1))은 소수 첫째 자리까지만 담는다. DB 와 같게 10진 글자 기준으로 반올림한다(0.5 는 0 에서 먼 쪽 — PostgreSQL numeric 과 같음).
 *  숫자가 아니면 그대로 둔다(대조가 잡는다). 값이 바뀌면 drop() 으로 센다 */
export const ROUND1 = "숫자 소수 둘째 자리 이하 → 첫째 자리로 반올림(DB 칸 numeric(n,1))";
export function round1(v: unknown, drop: () => void): unknown {
  if (typeof v !== "number" || !Number.isFinite(v)) return v;
  const a = Math.abs(v), t = Math.round(Number(`${a}e1`));
  const r = ((Number.isFinite(t) ? t : Math.round(a * 10)) / 10) * Math.sign(v);
  const out = r === 0 ? 0 : r;
  if (out !== v) drop();
  return out;
}
/** 'drive:<ID>' 이고 그 ID 의 미디어 줄이 있으면 그대로, 아니면 '' */
const ref = (v: unknown, has: (id: string) => boolean, drop: () => void) => {
  const t = str(v);
  if (t === "") return "";
  if (t.startsWith("drive:") && has(t.slice(6))) return t;
  drop();
  return "";
};

/** 원본 영역·난이도 점수 {section: {K: [점수, 만점]}, difficulty: {…}} → 8-B 가 쓰고 읽는 score_breakdown 꼴
 *  {sections: {K: {s, m}}, difficulties: {K: {s, m}}, mode: "legacy"}(8-B lib/diag_grade.ts resum·sectionScores, 대조 Mx8B X2). 값은 그대로.
 *  점수·만점이 모두 빈 키는 뺀다(8-B 가 '값 없음'으로 봄). 한쪽만 빈 것은 0 으로 채우고 센다 */
export const BD_HALF = "영역·난이도 점수/만점 한쪽 빈칸 → 0";
export function breakdown8b(v: unknown, drop: () => void): Record<string, unknown> | null {
  if (v == null || typeof v !== "object") return null;
  const b = v as Record<string, Record<string, unknown> | undefined>;
  const part = (o: Record<string, unknown> | undefined) => {
    const out: Record<string, { s: number; m: number }> = {};
    for (const [k, p] of Object.entries(o ?? {})) {
      const [s, m] = (Array.isArray(p) ? p : [null, null]) as (number | null)[];
      if (s == null && m == null) continue;
      if (s == null || m == null) drop();
      out[k] = { s: s ?? 0, m: m ?? 0 };
    }
    return out;
  };
  return { sections: part(b.section), difficulties: part(b.difficulty), mode: "legacy" };
}

/** 14종 → 0031 이 담는 꼴. key 는 그대로(다시 돌려도 같음). schoolYear = 옮기는 시험지 모두의 학년도 — 옛 자료에 없는 값이라 부르는 쪽이 꼭 준다(날짜에서 짐작하지 않음) */
export function projectDiag(src: Records, schoolYear: number): Projected {
  if (!Number.isInteger(schoolYear) || schoolYear < 2000 || schoolYear > 2100) throw new Error("시험 학년도(2000~2100)를 넘겨야 합니다.");
  const out = Object.fromEntries(KINDS.map((k) => [k, [] as Rec[]])) as unknown as Records, dropped: Record<string, number> = {};
  const media = new Set(src.media.filter((m) => str(m.data.drive_id) !== "").map((m) => `${m.data.paper}\u0000${m.data.kind}\u0000${m.data.drive_id}`));
  const bundles = new Set(src.bundles.map((b) => `${b.data.paper}\u0000${b.data.set_id}`));
  const push = (k: Kind, key: string, data: Record<string, unknown>) => out[k].push({ key, data });
  const r1 = (v: unknown) => round1(v, () => bump(dropped, ROUND1));
  if (src.settings.length) dropped["설정 줄(옮기지 않음)"] = src.settings.length;
  for (const r of src.classes) push("classes", r.key, { grade: r.data.grade, name: r.data.name, sort: r.data.sort, is_below: r.data.is_below });
  for (const r of src.class_avg) {
    const { legacy_row: _, ...d } = r.data;
    for (const f of ["listening", "reading", "writing", "vocab", "grammar", "total"]) if (f in d) d[f] = r1(d[f]);
    push("class_avg", r.key, d);
  }
  for (const r of src.papers) {
    const d = r.data;
    if (d.time_limit_min == null) bump(dropped, "시험지 권장 시간 빈칸 → 0(무제한)");
    push("papers", r.key, {
      name: d.name, classification: d.classification, target_grade: d.target_grade, time_limit_min: d.time_limit_min ?? 0, sort: d.sort, deleted: false,
      school_year: schoolYear,
    });
  }
  for (const r of src.deleted_papers) push("deleted_papers", r.key, { ...r.data, school_year: schoolYear });
  for (const r of src.questions) {
    const d = r.data, p = str(d.paper), no = str(d.no);
    let choices = d.choices;
    if (!Array.isArray(choices)) { if (choices != null) bump(dropped, "문항 보기 배열 아님 → 빈 배열"); choices = []; }
    if (d.score == null) bump(dropped, "문항 배점 빈칸 → 0");
    if (d.qtype === "") bump(dropped, "문항 유형 빈칸 → 객관형(DB 기본값)");
    if (d.difficulty === "") bump(dropped, "문항 난이도 빈칸 → 중(DB 기본값)");
    const set = str(d.set_id);
    if (set !== "" && !bundles.has(`${p}\u0000${set}`)) bump(dropped, "문항 세트번호가 없는 묶음 → 빈칸");
    push("questions", r.key, {
      paper: p, no: /^\d+$/.test(no) ? Number(no) : no, legacy_row: d.legacy_row, section: d.section, sub_type: d.sub_type,
      qtype: d.qtype || "객관형", difficulty: d.difficulty || "중", score: r1(d.score ?? 0), title: d.title, passage: d.passage,
      image: ref(d.image, (id) => media.has(`${p}\u0000image\u0000${id}`), () => bump(dropped, "문항 사진 미디어 줄 없음 → 빈칸")),
      choices, answer: d.answer, model_answer: d.model_answer, set_id: set !== "" && bundles.has(`${p}\u0000${set}`) ? set : "", label_type: d.label_type,
    });
  }
  for (const r of src.bundles) {
    const d = r.data, p = str(d.paper);
    if (d.max_play == null) bump(dropped, "묶음 최대 재생 횟수 빈칸 → 1(DB 기본값)");
    push("bundles", r.key, {
      paper: p, set_id: d.set_id, legacy_row: d.legacy_row, title: d.title, body: d.body,
      image: ref(d.image, (id) => media.has(`${p}\u0000image\u0000${id}`), () => bump(dropped, "묶음 사진 미디어 줄 없음 → 빈칸")),
      audio: ref(d.audio, (id) => media.has(`${p}\u0000audio\u0000${id}`), () => bump(dropped, "묶음 오디오 미디어 줄 없음 → 빈칸")),
      linked_nos: d.linked_nos, max_play: d.max_play ?? 1,
    });
  }
  // 종류(mime)는 저장 경로와 같은 규칙(diag_media.ts mediaTarget — 머리 바이트로 본 실제 종류, 없으면 이름 확장자)으로 정해 DB 줄·대조가 같은 값을 본다
  for (const r of src.media) push("media", r.key, { ...r.data, mime: mediaTarget("media", r.data).mime });
  for (const r of src.brand) push("brand", r.key, { ...r.data, mime: mediaTarget("brand", r.data).mime });
  for (const r of src.banner) push("banner", r.key, { ...r.data });
  for (const r of src.attempts) {
    const d = r.data, td = str(d.test_date).match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
    if (td == null && str(d.test_date) !== "") bump(dropped, "응시일 날짜 꼴 아님 → 빈 값");
    push("attempts", r.key, {
      paper: d.paper, legacy_ref: d.legacy_ref, legacy_row: d.legacy_row, test_date: td, name: d.name, grade: d.grade, class_name: d.class_name,
      total: r1(d.total), max: r1(d.max), breakdown: breakdown8b(d.breakdown, () => bump(dropped, BD_HALF)),
    });
  }
  // 옛 문항별상세에는 영역·난이도가 빈칸인 응시가 있다. 그대로 넣으면 같은 문항이 다른 문항 줄로 갈려 문항 통계가 두 줄이 된다
  //   → 같은 시험지 · 같은 번호의 문제은행 문항 값으로 채운다(빈칸만, 적힌 값은 그대로). 대조(diag.ts compare)도 이 꼴로 견주므로 같은 규칙이다
  const filled: Filled = { attempts: 0, rows: 0, left_blank: 0 }, bank = new Map<string, Record<string, unknown> | null>();
  const noKey = (paper: unknown, no: unknown) => `${paper}\u0000${/^\d+$/.test(str(no)) ? Number(no) : str(no)}`;
  for (const q of out.questions) { const k = noKey(q.data.paper, q.data.no); bank.set(k, bank.has(k) ? null : q.data); } // 번호가 겹치면 어느 문항인지 몰라 채우지 않음
  for (const r of src.item_details) {
    const d = r.data, before = filled.rows;
    const items = ((d.items ?? []) as Record<string, unknown>[]).map((i) => {
      if (str(i.section) !== "" && str(i.difficulty) !== "") return i;
      const q = bank.get(noKey(d.paper, i.no)), section = str(i.section) || str(q?.section), difficulty = str(i.difficulty) || str(q?.difficulty);
      if (section !== str(i.section) || difficulty !== str(i.difficulty)) filled.rows++;
      if (section === "" || difficulty === "") filled.left_blank++;
      return { ...i, section, difficulty };
    });
    if (filled.rows > before) filled.attempts++;
    if (d.items == null) bump(dropped, "문항별상세 읽지 못함 → 문항 0");
    push("item_details", r.key, {
      paper: d.paper,
      items: items.map((i) => ({
        no: str(i.no) || "-", section: str(i.section), difficulty: str(i.difficulty), max: r1(i.max ?? 0), score: r1(i.score ?? null),
        answer: i.answer == null ? null : typeof i.answer === "string" ? i.answer : JSON.stringify(i.answer),
        correct: i.correct ?? null, ai_graded: i.ai_graded ?? false, feedback: i.feedback ?? "",
      })),
    });
  }
  for (const r of src.comments) {
    if (r.key.endsWith(":section_raw")) { bump(dropped, "영역 코멘트 원문 줄(옮기지 않음)"); continue; }
    push("comments", r.key, { kind: r.data.kind, section: r.data.section, body: r.data.body });
  }
  for (const r of src.prompts) push("prompts", r.key, { text: r.data.text });
  return { records: out, dropped, filled };
}

/** 줄 key → 부모 key(시험지·응시). key 글자로만 정하므로 사람이 지운 줄에도 쓴다. 사람이 고친 자식이 있으면 부모도 남긴다 */
export function parentKey(kind: Kind, key: string): string | null {
  if (kind === "questions" || kind === "bundles" || kind === "media" || kind === "attempts") return key.match(/^(?:q|b|m|att):((?:paper|bak):[^:]+):/)?.[1] ?? null;
  const r = { key };
  const m = r.key.match(/^(?:det|c):((?:paper|bak):[^:]+):([^:]+)(?::|$)/);
  if ((kind === "item_details" || kind === "comments") && m) return `att:${m[1]}:${m[2]}`;
  return null;
}
