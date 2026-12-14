// 외고·국제고(작업공간 B) AI 지시문 4개(pdf·common·area1·fo_report) 옮기기 — 항목 101. 실행은 tools/migrate/ysie_prompts.ts(머리말에 차례·명령).
// 왜 따로인가: 옛 사이트는 이 넷을 두 곳에 나눠 두었다(옛 외고 사이트 서버 쪽 코드 조사 — 작업 카드 7 의 7-D-2 '지시문 넣기').
//   ① 옛 DB 설정 표(public.settings, 읽기만): prompt_pdf · prompt_evaluate_common · prompt_evaluate_area1 — 원장님이 옛 화면에서 고치던 글.
//   ② 옛 코드 안: '환각 금지' 문구(hallucinationLockRule)와 총평 지시문(PROMPT_OVERALL_REPORT 의 뒤 글). 설정 표에 없어 run.ts 작업(SQL 만 읽음)으로는 못 옮긴다.
//   그래서 옛 코드 파일(사람이 GitHub 최종 배포본을 새로 받아 경로를 인자로 넘김 — 이 저장소에는 지시문 글·옛 저장소 이름·옛 파일 경로를 두지 않는다)에서
//   ② 를 뽑고, ① 은 옛 DB 에서 읽어, W-HUB 서버가 부르는 꼴(admission_foai.ts)로 이어 붙였을 때 AI 에게 가는 글이 원본과 같아지게 4개를 만든다.
// 옛 원본이 AI 에게 보내던 글(지시문 부분)과 W-HUB 가 보내는 글:
//   생기부 글자 바꾸기: 옛 prompt_pdf 그대로 = W-HUB pdf.                                                     → 같음
//   영역 호출: 옛 common + "\n" + 환각금지(줄바꿈으로 시작) + area1 / W-HUB common + "\n\n" + area1           → area1 = 환각금지(첫 줄바꿈 뗌) + 옛 area1 이면 같음
//   총평 호출: 옛 common + 총평글(줄바꿈 하나로 시작)            / W-HUB common + "\n\n" + fo_report          → fo_report = 총평글(첫 줄바꿈 뗌). 줄바꿈 하나가 더 들어감
//     (빈 줄 하나 — 서버 코드를 바꾸지 않고는 같게 할 수 없음. 미리 보기에 'report_extra_newlines' 로 낸다.)
//   그 밖(지시문이 아닌 곳)은 이미 admission_foai.ts 머리말의 '일부러 다름'(이름 줄 안 보냄, 지시문과 학생 글을 한 덩어리로 보냄)이다.
// 규칙(다른 ysie 줄과 같음): 키마다 W-HUB 에 사람이 넣은 판(created_by 가 이 도구가 아님)이 하나라도 있으면 넣지 않는다('kept').
//   이 도구가 넣은 판만 있고 글이 같으면 그대로('same'), 다르면(옛 쪽이 그 뒤 바뀜) 새 판을 하나 더 넣는다('update'). 없으면 판 1('new').
//   표지(변수 이름·이어 붙이는 식·설정 키)가 하나라도 안 맞거나 옛 DB 에 글이 없으면 무엇을 못 찾았는지 말하고 아무것도 넣지 않는다.
// 지시문 글은 화면·실행 기록에 내지 않는다(글자 수·sha256 앞 12자만). 넣을 글은 매개변수로만 간다(lib.ts).
import type { ExtractResult, Job } from "../lib.ts";

export const WS_B = "yonsei";
export const BY = "migrate:ysie_prompts";
/** 실서버로 보이는 곳에 넣기·되돌리기를 할 때 함께 넘겨야 하는 확인 글자(실수 막기 — 원장님 승인을 대신하지 않음) */
export const LIVE_OK = "원장님-승인-외고-지시문";
export const KEYS = ["pdf", "common", "area1", "fo_report"] as const;
export type Key = typeof KEYS[number];
/** 옛 DB 설정 키(옛 코드의 .eq('setting_key', …) 와 같은 이름) */
export const DB_KEYS = { pdf: "prompt_pdf", common: "prompt_evaluate_common", area1: "prompt_evaluate_area1" } as const;
const NOTE: Record<Key, string> = {
  pdf: "옛 외고·국제고 지시문(옛 설정 prompt_pdf)", common: "옛 외고·국제고 지시문(옛 설정 prompt_evaluate_common)",
  area1: "옛 외고·국제고 지시문(옛 코드 환각 금지 문구 + 옛 설정 prompt_evaluate_area1)", fo_report: "옛 외고·국제고 지시문(옛 코드 총평 지시문)",
};

// ---------- 옛 코드 파일에서 뽑기 ----------
/** 뽑는 데 기대는 표지. 빈칸을 모두 빼고 비교한다(줄 나눔·들여쓰기가 바뀌어도 같은 식이면 통과). 하나라도 없으면 멈춘다 */
export const MARKERS: [string, string][] = [
  ["공통 지시문 = 설정 prompt_evaluate_common", "const commonSystemInstruction = dCommon ? dCommon.setting_value : '';"],
  ["공통 지시문 설정 키 읽기", ".eq('setting_key', 'prompt_evaluate_common')"],
  ["영역1 지시문 설정 키 읽기", ".eq('setting_key', 'prompt_evaluate_area1')"],
  ["영역1 이어 붙이기 식", "const PROMPT_AREA_1 = commonSystemInstruction + \"\\n\" + hallucinationLockRule + (dArea1 ? dArea1.setting_value : '');"],
  ["영역 호출은 영역1 하나뿐", "const areas = [{ id: 1, prompt: PROMPT_AREA_1 }];"],
  ["영역 호출 글 꼴", "parts: [{ text: area.prompt }, { text: studentUserPrompt }]"],
  ["총평 호출 글 꼴", "parts: [{ text: PROMPT_OVERALL_REPORT }, { text: stage2UserPrompt }]"],
  ["PDF 지시문 설정 키 읽기", ".eq('setting_key', 'prompt_pdf')"],
  ["PDF 지시문 = 설정 prompt_pdf", "const prompt = pdfPromptData ? pdfPromptData.setting_value :"],
];
const LITS = {
  lock: { what: "환각 금지 문구(const hallucinationLockRule = `…`)", re: /const\s+hallucinationLockRule\s*=\s*`/g },
  report: { what: "총평 지시문(const PROMPT_OVERALL_REPORT = commonSystemInstruction + `…`)", re: /const\s+PROMPT_OVERALL_REPORT\s*=\s*commonSystemInstruction\s*\+\s*`/g },
};
export interface CodeParts { lock: string; report: string; file_sha256: string }
export interface CodeResult { ok: boolean; parts?: CodeParts; missing: string[] }

/** 템플릿 글자(`…`)의 날 글 → JS 가 만드는 값(줄바꿈 CRLF·CR → LF, 이스케이프 풀기). ${…} 는 없어야 한다(있으면 null) */
export function cookTemplate(raw: string): string | null {
  const s = raw.replace(/\r\n?/g, "\n");
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "$" && s[i + 1] === "{") return null;
    if (c !== "\\") { out += c; continue; }
    const n = s[++i];
    if (n === undefined) return null;
    const simple: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", "\n": "", "\u2028": "", "\u2029": "" };
    if (n in simple) { out += simple[n]; continue; }
    if (n === "0" && !/[0-9]/.test(s[i + 1] ?? "")) { out += "\0"; continue; }
    if (/[0-9]/.test(n)) return null; // 템플릿 글자에서 옛 8진 이스케이프는 문법 오류
    if (n === "x") {
      const h = s.slice(i + 1, i + 3);
      if (!/^[0-9a-fA-F]{2}$/.test(h)) return null;
      out += String.fromCharCode(parseInt(h, 16)); i += 2; continue;
    }
    if (n === "u") {
      const m = s.slice(i + 1).match(/^(?:\{([0-9a-fA-F]{1,6})\}|([0-9a-fA-F]{4}))/);
      if (!m) return null;
      const cp = parseInt(m[1] ?? m[2], 16);
      if (cp > 0x10ffff) return null;
      out += String.fromCodePoint(cp); i += m[0].length; continue;
    }
    out += n; // \\ · \` · \$ · \' · \" 와 그 밖의 글자
  }
  return out;
}

/** 표지 바로 뒤 여는 ` 부터 닫는 ` 까지의 날 글. 표지가 정확히 한 번이 아니거나 닫는 ` 가 없으면 null */
function literalAfter(text: string, re: RegExp): { raw: string } | { err: string } {
  const hits = [...text.matchAll(re)];
  if (hits.length !== 1) return { err: hits.length ? `여러 번(${hits.length}) 나옴` : "없음" };
  let i = hits[0].index! + hits[0][0].length;
  const start = i;
  for (; i < text.length; i++) {
    if (text[i] === "\\") { i++; continue; }
    if (text[i] === "`") return { raw: text.slice(start, i) };
  }
  return { err: "닫는 ` 가 없음" };
}

const compact = (s: string) => s.replace(/\s+/g, "");

/** 옛 코드 파일 글에서 ② 두 조각을 뽑는다. 못 찾은 것(표지 이름)을 모두 모아 돌려준다 */
export async function parseCode(text: string): Promise<CodeResult> {
  const missing: string[] = [];
  const flat = compact(text);
  for (const [what, m] of MARKERS) {
    const n = flat.split(compact(m)).length - 1;
    if (n !== 1) missing.push(`${what} — ${n ? `여러 번(${n}) 나옴` : "없음"}`);
  }
  const got: Partial<Record<keyof typeof LITS, string>> = {};
  for (const [k, l] of Object.entries(LITS) as [keyof typeof LITS, typeof LITS.lock][]) {
    const r = literalAfter(text, l.re);
    if ("err" in r) { missing.push(`${l.what} — ${r.err}`); continue; }
    const v = cookTemplate(r.raw);
    if (v === null) { missing.push(`${l.what} — 안에 \${…} 나 읽을 수 없는 이스케이프가 있음(글자 그대로가 아님)`); continue; }
    if (!v.trim()) { missing.push(`${l.what} — 빈 글`); continue; }
    got[k] = v;
  }
  // 영역 호출 글이 원본과 같아지려면 환각 금지 문구가 줄바꿈으로 시작해야 한다(머리말 식)
  if (got.lock !== undefined && !got.lock.startsWith("\n")) missing.push("환각 금지 문구 — 줄바꿈으로 시작하지 않음(원본과 같은 글을 만들 수 없음)");
  if (missing.length) return { ok: false, missing };
  return { ok: true, missing, parts: { lock: got.lock!, report: got.report!, file_sha256: await sha256Hex(text) } };
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------- 이어 붙이기(원본 → W-HUB 4개) ----------
export interface Composed { prompts: Record<Key, string>; report_extra_newlines: number }
/** 앞의 줄바꿈을 많아야 n 개 뗀다(뗀 수도 돌려줌) */
const dropNl = (s: string, n: number): [string, number] => { let k = 0; while (k < n && s[k] === "\n") k++; return [s.slice(k), k]; };
export function compose(code: CodeParts, db: Record<keyof typeof DB_KEYS, string>): Composed {
  const [report, cut] = dropNl(code.report, 2);
  return {
    prompts: { pdf: db.pdf, common: db.common, area1: code.lock.slice(1) + db.area1, fo_report: report },
    report_extra_newlines: 2 - cut,
  };
}
/** 원본이 AI 에게 보내던 지시문 부분(옛 코드 식 그대로) */
export const oldSystem = (code: CodeParts, db: Record<keyof typeof DB_KEYS, string>) => ({
  pdf: db.pdf, area: db.common + "\n" + code.lock + db.area1, report: db.common + code.report,
});

// ---------- 원본(옛 DB) 읽기: 설정 표의 세 키 ----------
// 옛 설정 키는 유일(setting_key unique)하지만, 혹시 여럿이면 어느 글인지 정할 수 없으므로 멈춘다(n 으로 셈). 옛 화면은 .single() 이라 여럿이면 기본 글로 갔다.
const DBK = Object.values(DB_KEYS);
export const extract = String.raw`
with s as (select to_jsonb(o)->>'setting_key' as k, to_jsonb(o)->>'setting_value' as v from public.settings o
           where to_jsonb(o)->>'setting_key' in ('${DBK.join("', '")}'))
select jsonb_build_object(
  'rows', coalesce((select jsonb_agg(jsonb_build_object('t', 'set', 'key', k, 'value', v, 'n', n) order by k) from
            (select k, min(v) as v, count(*) as n from s group by k) g), '[]'::jsonb),
  'check', jsonb_build_object('rows', (select count(distinct k) from s))) as data`;

/** 옛 DB 줄 → 세 글. 없음·빈 글·여러 줄이면 무엇이 문제인지 */
export function dbValues(rows: unknown[]): { values: Partial<Record<keyof typeof DB_KEYS, string>>; missing: string[] } {
  const values: Partial<Record<keyof typeof DB_KEYS, string>> = {}, missing: string[] = [];
  for (const [k, dbk] of Object.entries(DB_KEYS) as [keyof typeof DB_KEYS, string][]) {
    const r = rows.find((x) => (x as { key?: string }).key === dbk) as { value?: string | null; n?: number } | undefined;
    if (!r) missing.push(`옛 설정 ${dbk} — 줄 없음(옛 화면은 이때 코드의 기본 글을 썼음 — 지시문으로 옮길 글이 아님)`);
    else if (Number(r.n) !== 1) missing.push(`옛 설정 ${dbk} — 줄이 ${r.n}개(어느 글인지 정할 수 없음)`);
    else if (!String(r.value ?? "").trim()) missing.push(`옛 설정 ${dbk} — 빈 글`);
    else values[k] = String(r.value);
  }
  return { values, missing };
}

/** 넣을 자료: 4줄(key·content) + 대조값(키마다 sha256). 이 값이 W-HUB 쪽 checkTarget 과 같아야 넣기가 끝난다 */
export async function dataOf(c: Composed): Promise<ExtractResult> {
  const rows = KEYS.map((key) => ({ t: "prompt", id: key, key, content: c.prompts[key], note: NOTE[key] }));
  const check: Record<string, unknown> = { rows: rows.length };
  for (const k of KEYS) check[`fp_${k}`] = await sha256Hex(c.prompts[k]);
  return { rows, check: check as Record<string, number> };
}

// ---------- W-HUB 쪽 SQL(자료는 임시 표 _rows 에서만 읽는다 — 글자에 자료 없음) ----------
const P = (k: string) => String.raw`ai.prompts p where p.workspace_id = '${WS_B}' and p.area = 'admission' and p.key = ${k}`;
const SHA = (x: string) => String.raw`encode(sha256(convert_to(${x}, 'UTF8')), 'hex')`;
/** 키마다 할 일: kept(사람 판 있음) · new · same · update */
const ACTS = String.raw`(select r.x->>'key' as key, r.x->>'content' as content, r.x->>'note' as note,
    (select coalesce(max(p.version), 0) from ${P("r.x->>'key'")}) as maxv,
    (select p.content from ${P("r.x->>'key'")} order by p.version desc limit 1) as cur,
    case when exists (select 1 from ${P("r.x->>'key'")} and p.created_by <> '${BY}') then 'kept'
      when not exists (select 1 from ${P("r.x->>'key'")}) then 'new'
      when (select p.content from ${P("r.x->>'key'")} order by p.version desc limit 1) = r.x->>'content' then 'same' else 'update' end as act
  from _rows r where r.t = 'prompt')`;

const plan = String.raw`select jsonb_build_object('acts', (select jsonb_object_agg(a.key, a.act) from ${ACTS} a),
  'versions_now', (select jsonb_object_agg(a.key, a.maxv) from ${ACTS} a))`;

const load = String.raw`
create temp table _pa on commit drop as select * from ${ACTS} a;
insert into ai.prompts (workspace_id, area, key, version, content, note, created_by)
  select '${WS_B}', 'admission', key, maxv + 1, content, note, '${BY}' from _pa where act in ('new', 'update') order by key`;

/** 넣은 뒤: 사람 판이 있는 키는 원본 값으로(넣지 않았으므로), 나머지는 W-HUB 의 맨 끝 판(이 도구가 넣은 것) */
const checkTarget = String.raw`select jsonb_build_object('rows', (select count(*) from _rows where t = 'prompt'),
  ${KEYS.map((k) => `'fp_${k}', (select case when a.act = 'kept' then ${SHA("a.content")} else (select ${SHA("p.content")} from ${P("a.key")} order by p.version desc limit 1) end
    from _pa a where a.key = '${k}')`).join(",\n  ")})`;

const report = String.raw`select jsonb_build_object('acts', (select jsonb_object_agg(key, act) from _pa), 'inserted', (select count(*) from _pa where act in ('new', 'update')))`;

/** 되돌리기: 이 도구가 넣은 판 중, 그 키에 사람이 넣은 판이 없는 것만 지운다(ysie 와 같은 규칙) */
const undo = String.raw`
create temp table _up on commit drop as select p.id, p.key, not exists (select 1 from ai.prompts q where q.workspace_id = p.workspace_id and q.area = p.area and q.key = p.key
  and q.created_by <> '${BY}') as clean from ai.prompts p where p.workspace_id = '${WS_B}' and p.area = 'admission' and p.created_by = '${BY}';
delete from ai.prompts where id in (select id from _up where clean);
insert into _undo select jsonb_build_object('prompts_removed', (select count(*) from _up where clean), 'prompts_kept_by_people', (select count(*) from _up where not clean));`;

/** run.ts 의 extract·preview·load·undo 에 넘기는 작업. JOBS(jobs/index.ts)에는 넣지 않는다 — 옛 코드 파일 없이 'run.ts run' 으로 돌면 안 되므로(ysie_prompts.ts 로만) */
const job: Job = {
  id: "ysie_prompts",
  source: "옛 DB(과학고·외고) public.settings(prompt_pdf·prompt_evaluate_common·prompt_evaluate_area1) + 옛 외고 코드 파일(환각 금지 문구·총평 지시문)",
  target: "ai.prompts(작업공간 B, admission: pdf·common·area1·fo_report)",
  extract, load, checkTarget, plan, report, undo, plpgsql: false, liveConfirm: LIVE_OK,
};
export default job;
