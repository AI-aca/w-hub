// 성적 › 모의고사 › 시험 목록: 엑셀 가져오기(관리, Q-03·D-05 — 서버가 막는다). 원본 wmock 가져오기(L1858~L1961, 서버 examSave overwrite)에 해당한다.
// 화면이 엑셀(기존 성적입력 툴 양식)을 읽어 학년도·차수·문항·커트라인·학생 줄을 보내면, 서버가 미리보기(mockImportCheck)와 실행(mockImport)을 같은 규칙으로 한다.
// 규칙: 만점을 넘는 점수는 그 문항 만점으로 맞춰 넣고 몇 개인지 알림(원본 runImport L1946 · L1948 과 같음, 2027-01-01 — 전에는 거절 Q-05) · 음수·숫자 아님은 하나라도 있으면 아무것도 넣지 않고 목록 ·
//   칸 수 한도 없음(원본과 같음, 학생 줄은 3,000까지) · 전부 넣거나 전부 안 넣기(트랜잭션 하나) ·
//   미리보기 뒤 그사이 다른 분이 이 시험을 바꿨으면 거절(충돌) · 바뀐 칸마다 칸 기록(attempt_log 'import', 되돌리기 가능).
// 학생: 파일에 학생 번호 칸이 있으면 그 번호의 학생(이름이 다르면 넣지 않음). 없으면 지금 운영 센터 줄 = 명부 학생(이름+저장된 번호+센터가 하나로 맞아야 함, 없거나 여럿이면 아무것도 넣지 않음 · 괄호 숫자는 거절), 과거 자료용 센터 줄 = 성적 보존용 기록(작업 카드 2-4).
// 원본과 일부러 다른 곳(51번 16절): 이미 있는 시험은 점수만 넣고 시험 설정(이름·환산 비율·커트라인·문항)은 바꾸지 않음 ·
//   파일에 없는 응시자는 지우지 않음.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { type AreaAccess, inCenters } from "../../lib/perm.ts";
import { Fail, fail, str, strIn } from "../../lib/util.ts";
import { checkScore, type Num, R9 } from "../../lib/mock_calc.ts";
import { areasOf, bump, convOf, DEF_AREAS, examOf, type Item, loadSheet, SUBJ, type Subj, SUBJ_KO, defaultTitle, takerGrades } from "../../lib/mock_data.ts";
import { cutLimit, dupCuts, dupNos, overCuts } from "../../lib/mock_dup.ts";
import { dayOut, newOut } from "../../lib/mock_year.ts";
import { dupRound, ensureSections, type ItemIn, itemsIn, lockRound, numOrNull, roundOf, saveItems, sameItems, yearOf } from "./exams.ts";
import { areasIn, setLog } from "../../lib/mock_setup.ts";
import { holdSent, sentImport, type SentImport, undoImport } from "../../lib/mock_import_undo.ts";
import { type Resend, resendOf } from "../../lib/resend.ts";
import { tell, tellLines } from "../../lib/mock_tell.ts";
import { liveStudents } from "../../lib/student_live.ts";
import { type Findable, isNamed, splitTag } from "../../lib/name_find.ts";
import { sameNamesOf } from "../../lib/same_name.ts";

const AREA = "scores_mock";
/** 엑셀로 만드는 새 시험의 환산 비율(처음 값) */
const NEW_CONV = { math: "1.2", sci: "2/3" };
const MAX_ROWS = 3000, MAX_CUTS = 20;
/** 점수 · 칸 기록을 한 문장에 쓰는 칸 수. 큰 파일도 한 문장이 DB 문장 시간 한도(20초, lib/db.ts)에 걸리지 않게 나눠 쓴다 — 거래는 하나라 전부 들어가거나 전부 안 들어간다 */
const STEP = 20_000;
const steps = <T>(a: T[]): T[][] => Array.from({ length: Math.ceil(a.length / STEP) }, (_, i) => a.slice(i * STEP, (i + 1) * STEP));
/** 센터 글자 정리(원본 normCenter L1413): 공백 빼고 끝의 '센터' 떼기(‘센터’ 한 글자만이면 그대로) */
const normCenter = (v: unknown) => { const t = String(v ?? "").replace(/\s+/g, ""); return t !== "센터" ? t.replace(/센터$/, "") : t; };

interface CenterRow { id: number; name: string; kind: string }
/** 센터 명부의 이름·옛 이름을 파일 글자와 같은 규칙(normCenter)으로 다듬어 찾는다. 파일 글자는 띄어쓰기와 끝의 '센터'가 빠져 있어,
 *  이름이 '가명 센터'·'가명 1' 같은 센터는 그대로 견주면 W-HUB 에서 내보낸 엑셀도 다시 못 올린다. 지금 운영 센터가 먼저인 것은 org.center_match 와 같다 */
async function looseCenters(tx: Tx, ws: string, text: string): Promise<CenterRow[]> {
  const all = await tx`select id::int as id, name, kind, aliases from org.centers where workspace_id = ${ws} order by id`;
  const hit = all.filter((c) => [c.name, ...((c.aliases ?? []) as string[])].some((n) => normCenter(n) === text));
  const cur = hit.filter((c) => c.kind === "current");
  return (cur.length ? cur : hit) as unknown as CenterRow[];
}

/** sid = 파일의 '학생 번호' 칸(W-HUB 에서 내보낸 엑셀에만 있음, 없으면 빈 글) */
interface Row { name: string; center: string; sid: string; m: Num[]; s: Num[] }
/** 0.1 단위로 맞추면서 값이 달라진 점수 칸(틀108 — 막지 않고 미리 보기에서 알린다) */
interface Rounded { name: string; center: string; subj: Subj; no: string; raw: number; v: number }
/** 문항 만점을 넘어 만점으로 맞춘 점수 칸(raw → max). 막지 않고 미리 보기와 확인 창에서 알린다 */
interface Capped { name: string; center: string; subj: Subj; no: string; raw: number; max: number }
interface Known extends Findable { id: string; status: string; center_id: number | null }
/** 파일의 학생 번호 → 명부 학생. 구별 글은 파일 전체 · 한 명씩 보는 명단 어느 쪽으로 적혀 있어도 알아보게 이름이 같은 학생 모두를 놓고 만든다 */
async function byNumber(tx: Tx, ws: string, sids: string[]): Promise<Map<string, Known>> {
  const ids = [...new Set(sids)].filter((x) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x));
  if (!ids.length) return new Map();
  const all = await tx`select s.id::text as id, s.name, s.name_no::int as name_no, s.status, s.center_id::int as center_id from people.students s
                       where s.workspace_id = ${ws} and s.name in (select name from people.students where workspace_id = ${ws} and id = any(${ids}::uuid[]))`;
  const tags = await sameNamesOf(tx, all.map((s) => s.id as string));
  return new Map(all.filter((s) => ids.includes(s.id as string)).map((s) => [s.id as string, { ...s, tag: tags[s.id as string] ?? "" } as unknown as Known]));
}
interface CenterHit { text: string; id: number; name: string; kind: string; n: number }
interface Target { row: Row; center_id: number; student_id: string | null; taker: string }
interface Plan {
  year: number; round: number; title: string; exists: boolean; examId: number; ver: number; revs: Record<Subj, number>;
  areas: Record<Subj, string[]>; items: Record<Subj, ItemIn[]>; setItems: Subj[]; cutoffs: { name: string; math: Num; sci: Num }[]; subj: Subj[]; center: string;
  targets: Target[]; centers: CenterHit[]; cells: number; changes: { t: Target; s: Subj; i: number; before: Num; after: Num }[];
  keepN: number; regN: number; newTakers: number; untouched: number; blankKept: number; errors: string[]; notes: string[]; /** 넣은 뒤에도 알릴 글(환산 만점 · 영역이 빈 문항) */ about: string[]; rounded: Rounded[]; capped: Capped[];
}
const list = (a: string[]) => `${a.slice(0, 15).join(", ")}${a.length > 15 ? ` … (모두 ${a.length}건)` : ""}`;
const same = (a: Num, b: Num) => (a == null || b == null ? a === b : R9(a) === R9(b));

/** 미리보기·실행이 같이 쓰는 계획. 고칠 수 없는 모양 오류는 Fail(400), 목록으로 알릴 오류는 errors 에 모은다. */
async function plan(tx: Tx, ws: string, access: AreaAccess, body: Record<string, unknown>, lock: boolean): Promise<Plan> {
  const year = yearOf(body.school_year), round = roundOf(body.round);
  const title = strIn(body.title, 100, "시험 이름은") || await defaultTitle(tx, ws);
  // 같은 학년도·차수 시험이 있으면 덮어쓰기(점수만). 쓰기는 시험 줄을 먼저 잠근다(다른 쓰기와 같은 잠금 순서)
  const [ex] = await tx`select id::int as id from assess.assessments where workspace_id = ${ws} and kind = 'mock' and status = 'active' and school_year = ${year} and round = ${round}`;
  const e = ex ? await examOf(tx, ws, ex.id, lock) : null;
  const its = (body.items ?? {}) as Record<string, unknown>;
  const own = (body.areas ?? {}) as Record<string, unknown>; // 새 시험의 영역 목록: W-HUB 에서 내보낸 엑셀이면 그 시험의 영역 이름(tool.ts), 없으면 처음 값
  const areas = { math: e ? areasOf(e, "math") : own.math ? areasIn(own.math, "math") : DEF_AREAS.math, sci: e ? areasOf(e, "sci") : own.sci ? areasIn(own.sci, "sci") : DEF_AREAS.sci };
  const items = { math: itemsIn(its.math, areas.math, "math"), sci: itemsIn(its.sci, areas.sci, "sci") };
  const cutsRaw = (Array.isArray(body.cutoffs) ? body.cutoffs : []) as Record<string, unknown>[];
  const cutoffs = cutsRaw.map((c) => ({ name: strIn(c?.name, 60, "커트라인 이름은"), math: numOrNull(c?.math, "커트라인 수학"), sci: numOrNull(c?.sci, "커트라인 과학") })).filter((c) => c.name);
  if (cutoffs.length > MAX_CUTS) fail(`커트라인 줄은 ${MAX_CUTS}개까지입니다.`);
  const subj: Subj[] = body.subj === "math" ? ["math"] : body.subj === "sci" ? ["sci"] : ["math", "sci"];
  const center = normCenter(str(body.center, 40));
  const rawRows = (Array.isArray(body.rows) ? body.rows : []) as Record<string, unknown>[];
  if (rawRows.length > MAX_ROWS) fail(`학생 줄은 ${MAX_ROWS}줄까지입니다.`);
  const errors: string[] = [], notes: string[] = [], bad: string[] = [], far: string[] = [];
  const rows: Row[] = [], near: Rounded[] = [], tall: Capped[] = [];
  for (const x of rawRows) {
    const name = String(x?.name ?? "").replace(/\s+/g, "");
    if (!name) continue; // 이름 없는 줄은 버림(원본 parseTool·서버 examSave 와 같음)
    if ((x?.sid ? splitTag(name).base : name).length > 40) far.push(`${name.slice(0, 20)}…(${normCenter(x?.center)}, ${name.length}자)`);
    const r: Row = { name, center: normCenter(x?.center), sid: String(x?.sid ?? "").trim().toLowerCase(), m: [], s: [] };
    for (const s of SUBJ) {
      const arr = Array.isArray(x?.[s === "math" ? "m" : "s"]) ? x[s === "math" ? "m" : "s"] as unknown[] : [];
      if (arr.length > items[s].length) fail(`${name} 줄의 ${SUBJ_KO[s]} 점수 칸 수(${arr.length})가 문항 수(${items[s].length})보다 많습니다.`);
      r[s === "math" ? "m" : "s"] = items[s].map((it, i) => {
        const c = checkScore(arr[i], it.max), over = !c.ok && it.max > 0 && checkScore(arr[i], Infinity).ok; // 배점이 0 인 문항은 맞출 만점이 없어 아래 틀린 칸으로
        if (over) { tall.push({ name, center: r.center, subj: s, no: it.no, raw: R9(Number(arr[i])), max: it.max }); return it.max; }
        if (!c.ok) { bad.push(`${name}(${r.center}) ${SUBJ_KO[s]} ${it.no}번 ${str(arr[i], 10)}: ${(c as { err: string }).err}`); return null; }
        const v = (c as { v: Num }).v;
        if (v != null && R9(Number(arr[i])) !== R9(v)) near.push({ name, center: r.center, subj: s, no: it.no, raw: R9(Number(arr[i])), v });
        return v;
      });
    }
    rows.push(r);
  }
  if (!rows.length) fail("이름이 있는 학생 줄이 없습니다.");
  if (far.length) errors.push(`이름이 40자를 넘는 줄 ${far.length}개(자르지 않습니다 — 엑셀에서 이름을 고친 뒤 다시 고르세요): ${list(far)}`);
  if (bad.length) errors.push(`틀린 점수 칸 ${bad.length}개(엑셀을 고친 뒤 다시 고르세요): ${list(bad)}`);
  const seen = new Map<string, number>();
  for (const r of rows) if (!r.sid) seen.set(`${r.name}|${r.center}`, (seen.get(`${r.name}|${r.center}`) ?? 0) + 1); // 학생 번호가 있는 줄은 아래에서 학생으로 견준다
  const dup = [...seen].filter(([, n]) => n > 1).map(([k]) => k.replace("|", "·"));
  if (dup.length) errors.push(`같은 이름·센터 줄이 두 번 넘게 있습니다: ${list(dup)}`);
  const sel = rows.filter((r) => !center || r.center === center);
  if (center && !sel.length) errors.push(`센터 '${center}' 줄이 파일에 없습니다.`);

  // 센터 글자 → 센터 명부: 옮기기 도구와 같은 DB 함수 org.center_match(0021) — 이름이나 옛 이름 목록(aliases)에 그 글자가 든 센터,
  // 지금 운영 센터가 먼저(과거 자료용은 지금 운영 센터에 없을 때만). 한 곳이 아니면 고르지 않고 막는다. 센터 이름의 꼴(괄호 등)은 보지 않는다.
  // 명부에 없으면 넣지 않는다(과거 자료용 센터는 옛 자료 옮기기가 만든다)
  const centers: CenterHit[] = [];
  for (const text of [...new Set(sel.map((r) => r.center))]) {
    const n = sel.filter((r) => r.center === text).length;
    if (!text) { errors.push(`센터가 빈 줄 ${n}줄`); continue; }
    let use: CenterRow[] = await tx`select id::int as id, name, kind from org.center_match(${ws}, ${text})`;
    if (!use.length) use = await looseCenters(tx, ws, text);
    if (use.length !== 1) { errors.push(use.length ? `센터 '${text}' 가 명부의 ${use.map((c) => c.name).join("·")} 중 어느 것인지 정할 수 없습니다(${n}줄)` : `센터 명부에 없는 센터 '${text}'(${n}줄) — 과거 자료용 센터는 옛 자료 옮기기에서 만듭니다`); continue; }
    if (!inCenters(access, use[0].id as number)) { errors.push(`담당 센터가 아닌 '${use[0].name}' 줄 ${n}줄`); continue; }
    centers.push({ text, id: use[0].id as number, name: use[0].name as string, kind: use[0].kind as string, n });
  }
  // 명부 학생 잇기: 지금 운영 센터 줄은 이름(+번호)·센터가 하나로 맞는 명부 학생이어야 한다(동명이인 숫자 '홍길동1' = 번호 1)
  const cur = centers.filter((c) => c.kind === "current");
  const studs = cur.length ? await tx`select id::text as id, name || case when name_no > 0 then name_no::text else '' end as label, center_id::int as center_id
                                      from people.students where workspace_id = ${ws} and status = 'active' and center_id = any(${cur.map((c) => c.id)})` : [];
  const byKey = new Map<string, string[]>();
  for (const s of studs) { const k = `${s.center_id}|${String(s.label).replace(/\s+/g, "")}`; byKey.set(k, [...(byKey.get(k) ?? []), s.id as string]); }
  const targets: Target[] = [], none: string[] = [], many: string[] = [], order: string[] = [], wrong: string[] = [];
  const who = await byNumber(tx, ws, sel.map((r) => r.sid));
  for (const r of sel) {
    const c = centers.find((x) => x.text === r.center);
    if (!c) continue;
    if (r.sid) {
      const s = who.get(r.sid), why = !s ? "그 학생 번호의 학생이 명부에 없습니다" : s.status !== "active" ? "명단에서 뺀 학생입니다"
        : !inCenters(access, s.center_id) ? "담당 센터의 학생이 아닙니다" : !isNamed(r.name, s) ? `그 학생 번호는 ${s.name}${s.tag ? ` ${s.tag}` : ""} 학생입니다` : "";
      if (why) wrong.push(`${r.name}(${c.name}): ${why}`);
      else targets.push({ row: r, center_id: c.id, student_id: s!.id, taker: "" });
      continue;
    }
    if (c.kind !== "current") { targets.push({ row: r, center_id: c.id, student_id: null, taker: r.name }); continue; }
    if (/\((?:[^()]*·)?\d+\)$/.test(r.name)) { order.push(`${r.name}(${c.name})`); continue; }
    const ids = byKey.get(`${c.id}|${r.name}`) ?? [];
    if (ids.length === 1) targets.push({ row: r, center_id: c.id, student_id: ids[0], taker: "" });
    else (ids.length ? many : none).push(`${r.name}(${c.name})`);
  }
  // 같은 학생·같은 보존용 기록이 두 줄(예: 센터 이름과 옛 이름 목록의 글자처럼 센터 글자만 다름) — 실행에서 같은 칸을 두 번 쓰지 않게 미리보기에서 거른다(검수 M-1)
  const tk = (t: Target) => t.student_id ?? `${t.center_id}|${t.taker}`;
  const seenT = new Map<string, Target[]>();
  for (const t of targets) seenT.set(tk(t), [...(seenT.get(tk(t)) ?? []), t]);
  const twice = [...seenT.values()].filter((a) => a.length > 1).map((a) => `${a[0].row.name}(${a.map((t) => t.row.center).join("·")})`);
  if (twice.length) errors.push(`같은 학생이 두 줄 넘게 있습니다(센터 표기만 다른 경우 포함): ${list(twice)}`);
  if (wrong.length) errors.push(`학생 번호와 이름이 맞지 않는 줄 ${wrong.length}개(학생 번호 칸은 고치지 마세요 — W-HUB 에서 다시 내보낸 엑셀로 해 주세요): ${list(wrong)}`);
  if (order.length) errors.push(`괄호 숫자가 붙은 이름은 학생 번호 칸이 있어야 넣을 수 있습니다(괄호 숫자는 같은 이름 학생 사이의 차례라 이름만으로는 누구인지 정하지 않습니다). W-HUB 에서 내보낸 엑셀을 그대로 쓰세요. ${order.length}줄: ${list(order)}`);
  if (none.length) errors.push(`명부에 없는 학생 ${none.length}명 — 학생 탭에서 먼저 등록하세요(동명이인은 이름 뒤 번호): ${list(none)}`);
  if (many.length) errors.push(`명부에 같은 이름·센터 학생이 여럿이라 정할 수 없는 줄 ${many.length}개: ${list(many)}`);

  // 덮어쓰기: 문항 구성이 다르면 넣지 않는다(시험 설정에서 먼저 맞춤)
  let examId = 0, ver = 0, revs: Record<Subj, number> = { math: 0, sci: 0 };
  const setItems: Subj[] = [];
  let kept: Record<Subj, { area: string; max: number }[]> = items; // 넣은 뒤 이 시험에 있을 문항(파일대로 넣지 않는 과목은 지금 시험의 것)
  const before = new Map<string, Num>(); // `${student_id 또는 center|taker}|${s}|${i}` → 지금 값
  let untouched = 0;
  const existing = new Set<string>(); // 이미 있는 응시 줄(학생 번호 또는 센터|이름)
  if (e) {
    examId = e.id; ver = e.ver;
    const sh = await loadSheet(tx, e.id);
    revs = { math: sh.sec.math.rev, sci: sh.sec.sci.rev };
    for (const s of subj) {
      if (sameItems(sh.items[s].map((x) => ({ ...x, id: 0 })) as Item[], items[s].map((x) => ({ ...x, id: 0 })))) continue;
      const has = [...sh.scores.values()].some((v) => v[s].some((x) => x != null));
      if (!sh.items[s].length && !has) { setItems.push(s); continue; }
      const sig = (a: { no: string; area: string; max: number }[]) => a.map((x) => `${x.no}/${x.area}/${x.max}`).join(" ");
      errors.push(`${SUBJ_KO[s]} 문항 구성(번호·영역·배점)이 지금 시험과 다릅니다(파일 ${items[s].length}문항, 시험 ${sh.items[s].length}문항). 시험 설정에서 먼저 맞추세요. 파일: ${sig(items[s]).slice(0, 120)}`);
    }
    kept = { math: setItems.includes("math") ? items.math : sh.items.math, sci: setItems.includes("sci") ? items.sci : sh.items.sci };
    for (const t of sh.takers) {
      const k = t.student_id ?? `${t.center_id}|${t.taker_name}`;
      for (const s of SUBJ) sh.scores.get(t.id)![s].forEach((v, i) => before.set(`${k}|${s}|${i}`, v));
    }
    const fileKeys = new Set(targets.map((t) => t.student_id ?? `${t.center_id}|${t.taker}`));
    untouched = sh.takers.filter((t) => !fileKeys.has(t.student_id ?? `${t.center_id}|${t.taker_name}`)).length;
    notes.push(`${year}학년도 ${round}차 시험이 있어 점수만 덮어씁니다(시험 이름·환산 비율·커트라인·문항은 바꾸지 않음).`);
    if (setItems.length) notes.push(`문항이 비어 있던 ${setItems.map((s) => SUBJ_KO[s]).join("·")} 문항은 파일대로 넣습니다.`);
    if (untouched) notes.push(`파일(고른 범위)에 없는 응시자 ${untouched}명은 그대로 둡니다.`);
    for (const t of sh.takers) existing.add(t.student_id ?? `${t.center_id}|${t.taker_name}`);
  } else {
    notes.push(`새 시험을 만듭니다: 수학 ${items.math.length}문항·과학 ${items.sci.length}문항, 커트라인 ${cutoffs.length}줄, 시험 이름 '${title}'.`);
  }
  // 새 시험이거나 문항을 넣는 때만: 환산 만점과 영역이 빈 문항 수(비율은 처음 값 그대로 — 바꾸지 않고 알린다)
  const conv = e ? convOf(e) : NEW_CONV, about = !e || setItems.length ? tellLines(tell(kept, areas, conv), conv) : [];
  notes.push(...about);
  // 학년도 밖 알림(막지 않음): 있는 시험은 그 시행일, 새 시험은 시행일이 없어 오늘로 본다
  const out = e ? dayOut(year, e.date) : newOut(year);
  if (out) notes.push(out);
  // 파일의 문항 · 커트라인을 넣는 때만: 같은 번호 · 같은 이름 · 만점보다 큰 커트라인은 받지 않는다
  for (const s of e ? setItems : SUBJ) errors.push(...dupNos(items[s], SUBJ_KO[s]).map((x) => x.text));
  if (!e) errors.push(...[...dupCuts(cutoffs), ...overCuts(cutoffs, cutLimit(items, areas, NEW_CONV))].map((x) => x.text));
  const newTakers = targets.filter((t) => !existing.has(t.student_id ?? `${t.center_id}|${t.taker}`)).length;
  const cells = sel.length * subj.reduce((a, s) => a + items[s].length, 0);
  const mine = (x: { subj: Subj; center: string }) => subj.includes(x.subj) && (!center || x.center === center), capped = tall.filter(mine);
  if (capped.length) notes.push(`문항 만점을 넘는 점수 ${capped.length}개는 문항 만점으로 맞춰 가져옵니다.`);
  const changes: Plan["changes"] = [];
  let blankKept = 0; // 파일 빈칸인데 이미 점수가 있는 칸: 지우지 않고 그대로 둔다(검수 L-3, 지우기는 성적 입력 화면에서)
  for (const t of targets) {
    const k = t.student_id ?? `${t.center_id}|${t.taker}`;
    for (const s of subj) {
      t.row[s === "math" ? "m" : "s"].forEach((after, i) => {
        const b = before.get(`${k}|${s}|${i}`) ?? null;
        if (after == null && b != null) { blankKept++; return; }
        if (!same(b, after)) changes.push({ t, s, i, before: b, after });
      });
    }
  }
  if (blankKept) notes.push(`파일의 빈칸 ${blankKept}칸은 이미 있는 점수를 비우지 않고 그대로 둡니다(비우려면 성적 입력 화면에서).`);
  const keepN = targets.filter((t) => !t.student_id).length;
  if (keepN) notes.push(`과거 자료용 센터 줄 ${keepN}줄은 성적 보존용 기록으로 넣습니다(학생 명부·구분에는 넣지 않음).`);
  return { year, round, title, exists: !!e, examId, ver, revs, areas, items, setItems, cutoffs, subj, center, targets, centers, cells, changes,
    keepN, regN: targets.length - keepN, newTakers, untouched, blankKept, errors, notes, about,
    rounded: near.filter(mine), capped };
}

const summary = (p: Plan) => ({
  ok: true, school_year: p.year, round: p.round, title: p.title, exists: p.exists, exam_id: p.examId || null, ver: p.ver, revs: p.revs,
  subj: p.subj, center: p.center, rows: p.targets.length, reg: p.regN, keep: p.keepN, new_takers: p.newTakers, untouched: p.untouched, blank_kept: p.blankKept,
  cells: p.cells, changes: p.changes.length, centers: p.centers.map((c) => ({ text: c.text, name: c.name, kind: c.kind, n: c.n })),
  errors: p.errors, notes: p.notes, about: p.about, rounded: p.rounded, capped: p.capped, max_cells: p.cells, // max_cells: 한도가 있던 때의 화면이 읽는다
});

/** 닫은 열쇠의 표시(core.resends.ref): 답을 못 받은 가져오기가 들어가지 않은 것을 확인하고 닫음 — 그 요청이 뒤늦게 도착해도 넣지 않는다 */
const SHUT = "shut";
/** 답만 잃은 앞 가져오기(client_key · was_keys, lib/resend.ts): done = 바로 이 파일이 이미 들어가 있음 · sent = 고치기 전 파일이 들어가 있음(바꿀지 그대로 둘지 사람이 고른다) */
async function earlier(tx: Tx, ws: string, rs: Resend, by: string, was: unknown): Promise<{ done: SentImport | null; sent: SentImport | null }> {
  let had = rs.had;
  // 앞 열쇠 가운데 닫은 것은 들어간 적이 없다 → 닫지 않은 것에서 다시 찾는다
  if (had === SHUT && rs.fix) {
    const [o] = await tx`select ref from core.resends where workspace_id = ${ws} and action = 'mockImport' and client_key = any(${was as string[]}) and created_by = ${by} and ref <> ${SHUT} order by created_at desc, ref desc limit 1`;
    had = (o?.ref as string | undefined) ?? null;
  }
  const s = had && had !== SHUT ? await sentImport(tx, ws, Number(had)) : null;
  return rs.fix ? { done: null, sent: s } : { done: s, sent: null };
}
const MOVED = "앞서 올린 것이 들어간 뒤에 그 시험이 바뀌어, 이 파일로 바꿀 수 없습니다. 앞 것은 그대로 두고 넣거나, 시험 목록에서 그 시험을 확인해 주세요.";
/** 미리 보기만 하고 되돌리려고 던지는 것(savepoint) */
class Peek extends Error { constructor(public p: Plan) { super("peek"); } }

export default [
  /** 가져오기 미리보기(관리): 아무것도 쓰지 않고 넣을 내용·오류 목록·충돌 확인용 번호(ver·revs)를 돌려준다.
   *  답만 잃은 앞 가져오기가 들어가 있으면 done(이 파일) · sent(고치기 전 파일)로 알린다. sent_how 'swap' 이면 앞 것을 되돌린 뒤의 모습으로 미리 보인다(되돌려 본 것은 남기지 않는다) */
  defineAction({
    name: "mockImportCheck", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body, me, access }) => {
      const { done, sent } = await earlier(tx, ws, await resendOf(tx, ws, "mockImport", body.client_key, me.email, body.was_keys), me.email, body.was_keys), more = { ...(done ? { done: { changed: done.changed } } : {}), ...(sent ? { sent } : {}) };
      try {
        if (!sent || body.sent_how !== "swap") return { ...summary(await plan(tx, ws, access!, body, false)), ...more };
        if (sent.touched) fail(MOVED);
        await tx.savepoint(async (sp) => { const t = sp as unknown as Tx; await undoImport(t, ws, sent, me); throw new Peek(await plan(t, ws, access!, body, false)); });
      } catch (e) {
        if (e instanceof Peek) return { ...summary(e.p), ...more };
        if (e instanceof Fail && e.status === 400) return { ok: true, errors: [e.message], notes: [], max_cells: 0, ...more };
        throw e;
      }
    },
  }),

  /** 가져오기 실행(관리): 미리보기와 같은 계획을 다시 세워, 오류가 하나라도 있거나 미리보기 뒤 시험이 바뀌었으면 아무것도 넣지 않는다(트랜잭션 하나). */
  defineAction({
    name: "mockImport", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body, me, access }) => {
      // 같은 학년도·차수를 두 창에서 동시에 가져오거나 시험 만들기와 겹치면 차례로 처리(뒤 요청은 앞 요청이 만든 시험을 보고 409, 검수 L-1·4-D)
      const rs = await resendOf(tx, ws, "mockImport", body.client_key, me.email, body.was_keys), { done, sent } = await earlier(tx, ws, rs, me.email, body.was_keys);
      // 화면이 답을 못 받고 다시 확인했더니 들어간 것이 없음 → 닫는다. 도는 중이던 것이 있으면 위에서 끝나기를 기다렸으므로 done 으로 알린다
      if (body.close === true) {
        if (!done && rs.had !== SHUT) await rs.keep(SHUT);
        return { ok: true, closed: !done, ...(done ? { again: true, exam_id: done.exam_id, changed: done.changed } : {}) };
      }
      if (rs.had === SHUT && !rs.fix) throw new Fail("들어가지 않은 것을 확인하고 닫은 가져오기입니다. 아무것도 넣지 않았습니다. 다시 실행하세요.", 409, "import_closed", { sent_changed: true }); // sent_changed: 앞 저장이 어떻게 됐는지 확인됨 → 화면의 붉은 줄이 내려감(net.ts fail)
      if (done) return { ok: true, again: true, exam_id: done.exam_id, changed: done.changed }; // 답만 잃고 같은 파일을 다시 보냄
      if (sent && body.sent_how !== "swap" && body.sent_how !== "keep") {
        fail(`앞서 올린 파일(${sent.school_year}학년도 ${sent.round}차)이 이미 들어가 있어 아무것도 넣지 않았습니다. 앞 것을 이 파일로 바꿀지, 그대로 둘지 고른 뒤 다시 실행하세요.`, 409, "sent_first");
      }
      const swap = sent && body.sent_how === "swap" ? sent : null, y = yearOf(body.school_year), r = roundOf(body.round);
      for (const [a, b] of [[y, r], ...(swap && (swap.school_year !== y || swap.round !== r) ? [[swap.school_year, swap.round]] : [])].sort((a, b) => a[0] - b[0] || a[1] - b[1])) await lockRound(tx, ws, a, b);
      if (swap) await undoImport(tx, ws, (await holdSent(tx, ws, swap)) ?? fail(MOVED, 409, "conflict"), me);
      const p = await plan(tx, ws, access!, body, true);
      if (p.errors.length) fail(`아무것도 넣지 않았습니다. ${p.errors.join(" / ")}`, 400, "import_invalid");
      const exp = (body.expect ?? {}) as Record<string, unknown>;
      const er = (exp.revs ?? {}) as Record<string, unknown>;
      if (exp.exists !== p.exists || (p.exists && (Number(exp.exam_id) !== p.examId || Number(exp.ver) !== p.ver || Number(er.math) !== p.revs.math || Number(er.sci) !== p.revs.sci))) {
        fail("미리 보기 뒤에 다른 분이 이 시험을 만들거나 바꿨습니다. 아무것도 넣지 않았습니다. 미리 보기를 다시 한 뒤 실행하세요.", 409, "conflict");
      }
      let examId = p.examId;
      if (!p.exists) {
        await dupRound(tx, ws, p.year, p.round);
        const config = { conv: NEW_CONV, memo: "", areas: p.areas };
        const [e] = await tx`insert into assess.assessments (workspace_id, kind, school_year, round, title, config, created_by, updated_by)
                             values (${ws}, 'mock', ${p.year}, ${p.round}, ${p.title}, ${tx.json(config as never)}, ${me.email}, ${me.email})
                             on conflict do nothing returning id::int as id`;
        if (!e) fail(`다른 분이 방금 ${p.year}학년도 ${p.round}차 시험을 만들었습니다. 아무것도 넣지 않았습니다. 미리 보기를 다시 한 뒤 실행하세요.`, 409, "conflict");
        examId = e.id;
        await ensureSections(tx, examId);
        for (const [i, c] of p.cutoffs.entries()) {
          const total = c.math == null && c.sci == null ? null : (c.math ?? 0) + (c.sci ?? 0);
          await tx`insert into assess.cutoffs (assessment_id, name, math, sci, total, sort) values (${examId}, ${c.name}, ${c.math}, ${c.sci}, ${total}, ${i})`;
        }
      }
      for (const s of p.exists ? p.setItems : SUBJ) {
        const [sec] = await tx`select id::int as id from assess.sections where assessment_id = ${examId} and key = ${s}`;
        await saveItems(tx, examId, sec.id, [], p.items[s]);
        if (p.exists) await tx`update assess.sections set rev = rev + 1 where id = ${sec.id}`;
      }
      // 응시 줄: 명부 학생은 (시험, 학생), 보존용 기록은 (시험, 센터, 이름)으로 찾고 없으면 만든다. 잇는 학생은 먼저 잠그고 보관 안 했는지 다시 봄
      await liveStudents(tx, ws, p.targets.flatMap((t) => (t.student_id ? [t.student_id] : [])));
      // 새 응시 줄의 학년은 시험 본 날의 학교 학년([+ 학생 넣기]와 같은 규칙 — lib/mock_grade.ts). 새로 만든 시험은 시행일이 없어 빈칸, 이미 있는 줄의 학년은 바꾸지 않는다
      const grades = await takerGrades(tx, examId, p.targets.flatMap((t) => (t.student_id ? [t.student_id] : [])));
      const filled: Record<string, string> = {}; // 새 응시 줄 번호 → 저절로 채운 학년(시행일을 고칠 때 사람이 고친 학년과 가르는 데 씀 — lib/mock_regrade.ts)
      // 줄마다 묻지 않고 한 번에(칸 수 한도를 없애 학생이 많은 파일도 한 번에 들어온다)
      const reg = p.targets.filter((t) => t.student_id), old = p.targets.filter((t) => !t.student_id);
      if (reg.length) {
        const made = await tx`insert into assess.attempts (assessment_id, center_id, student_id, grade_at, created_by, updated_by)
                 select ${examId}, u.c, u.s, u.g, ${me.email}, ${me.email} from unnest(${reg.map((t) => t.center_id)}::bigint[], ${reg.map((t) => t.student_id)}::uuid[], ${reg.map((t) => grades.get(t.student_id!) ?? null)}::text[]) with ordinality as u(c, s, g, n) order by u.n
                 on conflict (assessment_id, student_id) where kind = 'mock' and student_id is not null do nothing returning id::int as id, student_id::text as sid`;
        for (const r of made) if (grades.has(r.sid as string)) filled[r.id as number] = grades.get(r.sid as string)!;
      }
      if (old.length) {
        await tx`insert into assess.attempts (assessment_id, center_id, taker_name, created_by, updated_by)
                 select ${examId}, u.c, u.t, ${me.email}, ${me.email} from unnest(${old.map((t) => t.center_id)}::bigint[], ${old.map((t) => t.taker)}::text[]) with ordinality as u(c, t, n) order by u.n
                 on conflict (assessment_id, coalesce(center_id, 0), taker_name) where kind = 'mock' and student_id is null do nothing`;
      }
      const att = await tx`select id::int as id, student_id::text as sid, center_id::int as cid, taker_name from assess.attempts where assessment_id = ${examId}`;
      const attOf = new Map(att.map((a) => [a.sid ?? `${a.cid}|${a.taker_name}`, a.id as number]));
      const itemIds: Record<Subj, number[]> = { math: [], sci: [] };
      for (const it of await tx`select i.id::int as id, s.key from assess.items i join assess.sections s on s.id = i.section_id where i.assessment_id = ${examId} order by i.sort, i.id`) {
        itemIds[it.key as Subj].push(it.id as number);
      }
      const todo = p.changes.map((c) => ({ a: attOf.get(c.t.student_id ?? `${c.t.center_id}|${c.t.taker}`)!, i: itemIds[c.s][c.i], key: c.s, before: c.before, v: c.after }));
      const ups = todo.filter((x) => x.v != null), dels = todo.filter((x) => x.v == null);
      for (const part of steps(ups)) {
        await tx`insert into assess.item_scores (attempt_id, item_id, score, updated_by)
                 select u.a, u.i, u.s, ${me.email} from unnest(${part.map((x) => x.a)}::bigint[], ${part.map((x) => x.i)}::bigint[], ${part.map((x) => x.v)}::numeric[]) as u(a, i, s)
                 on conflict (attempt_id, item_id) do update set score = excluded.score, ver = assess.item_scores.ver + 1, updated_at = now(), updated_by = excluded.updated_by`;
      }
      if (dels.length) {
        await tx`delete from assess.item_scores sc using unnest(${dels.map((x) => x.a)}::bigint[], ${dels.map((x) => x.i)}::bigint[]) as u(a, i)
                 where sc.attempt_id = u.a and sc.item_id = u.i`;
      }
      for (const part of steps(todo)) {
        await tx`insert into assess.attempt_log (assessment_id, attempt_id, item_id, field, before, after, email)
                 select ${examId}, u.a, u.i, 'import', to_jsonb(u.b), to_jsonb(u.v), ${me.email}
                 from unnest(${part.map((x) => x.a)}::bigint[], ${part.map((x) => x.i)}::bigint[], ${part.map((x) => x.before)}::numeric[], ${part.map((x) => x.v)}::numeric[]) as u(a, i, b, v)`;
      }
      const touched = new Set<Subj>(todo.map((x) => x.key));
      if (p.newTakers) touched.add("math");
      for (const s of touched) await bump(tx, examId, s, me.email);
      // 바뀐 내역(서버 바탕 4 — S2): 가져오기 한 번 = 그 시험 기록 한 줄(칸마다의 'import' 기록은 위에 그대로)
      await setLog(tx, examId, "exam_import", null, { new_exam: !p.exists, file: str(body.file, 120), subj: p.subj, center: p.center, rows: p.targets.length,
        new_takers: p.newTakers, cells: p.cells, changed: todo.length, ...(Object.keys(filled).length ? { grades: filled } : {}), ...(p.setItems.length ? { set_items: p.setItems } : {}) }, me.email);
      const [mark] = await tx`select max(id)::int as id from assess.attempt_log where assessment_id = ${examId} and field = 'exam_import'`;
      await (swap ? rs : await resendOf(tx, ws, "mockImport", body.client_key, me.email)).keep(mark.id); // 앞 열쇠는 앞 것을 바꾼 때만 이것으로 옮긴다(그대로 두면 그 열쇠는 앞 것 그대로 — 다른 파일이 그것을 고칠 수 있음)
      await log(tx, me.email, "모의 가져오기", { id: examId, school_year: p.year, round: p.round, new_exam: !p.exists, file: str(body.file, 120), subj: p.subj, center: p.center,
        rows: p.targets.length, keep: p.keepN, new_takers: p.newTakers, cells: p.cells, changed: todo.length }, ws, AREA);
      return { ...summary(p), exam_id: examId, changed: todo.length };
    },
  }),
];
