// 물어보기(챗봇)의 학생 찾기: 물음 글에 든 이름(성을 뺀 이름도 — lib/ask_names.ts) → 이 사람이 열 수 있는 학생만. 읽기만 한다.
//   볼 수 있는 학생 = 학생 화면과 같은 규칙(학생 영역 열람 + 담당 센터) 또는 입시 학생 화면과 같은 규칙(lib/admission_scope.ts admStudent: 등록 + 입시 센터).
//   볼 수 없는 학생은 읽지 않은 것과 같다 — 없는 이름을 물은 때와 답이 같다. 학생 자료는 화면에만 보이고 AI 로 나가지 않는다.
import { ADM_WS, ADM_WS_SET, trackOfWs } from "./admission_scope.ts";
import type { See } from "./ask_find.ts";
import { givenOf, type Spot, spots } from "./ask_names.ts";
import { type Aim, plain, type Spotlight } from "./ask_open.ts";
import { ASK_MENUS } from "./ask_screens.ts";
import type { Tx } from "./db.ts";
import { isNamed, squash } from "./name_find.ts";
import { type AreaAccess, inCenters } from "./perm.ts";
import { tagged } from "./same_name.ts";
import { tagsFor } from "./same_tag.ts";

export interface Kid { id: string; name: string; school: string; center: string; entry_year: number | null; archived: boolean; /** 학생 화면을 열 수 있음 */ stu: boolean; /** 입시 탭을 열 수 있음(등록하지 않은 학생은 학생 화면에서만 — 그 탭이 등록하지 않았다고 알림) */ adm: boolean }
export interface Found { kids: Kid[]; /** 이름을 뺀 나머지 글 */ rest: string; /** 한 명뿐이고 이름이 틀림없음 */ one: boolean }

export async function kidsIn(tx: Tx, ws: string, q: string, mine: Record<string, AreaAccess>): Promise<Found | null> {
  const sa = mine.students, aa = ADM_WS_SET.has(ws) ? mine.admission : undefined;
  if (!sa && !aa) return null;
  const sq = squash(q.normalize("NFC"));
  // 온 이름이나 성을 뺀 이름(둘째 글자부터, 두 글자 성이면 셋째부터)이 글에 든 학생. 낱말의 앞인지 · 조사가 맞는지는 spots 가 가른다.
  // 합쳐져 보관된 줄은 실제로 한 사람이라 뺀다(lib/same_name.ts 와 같음)
  const got = await tx`select s.id::text as id, s.name, s.name_no::int as name_no, s.center_id::int as center_id, s.school_name as school, coalesce(c.name, '') as center, s.entry_year::int as entry_year, s.status <> 'active' as archived,
      ${aa ? tx`exists (select 1 from people.student_tracks t where t.student_id = s.id and t.track = ${trackOfWs(ws)})` : tx`false`} as reg
    from people.students s cross join lateral (select regexp_replace(s.name, '\\s', '', 'g') as n) n left join org.centers c on c.id = s.center_id
    where s.workspace_id = ${ws} and length(s.name) >= 2 and (position(n.n in ${sq}) > 0 or (length(n.n) >= 3 and position(substr(n.n, 2) in ${sq}) > 0) or (length(n.n) >= 4 and position(substr(n.n, 3) in ${sq}) > 0))
      and (s.status = 'active' or s.id::text not in (select m.payload->'decision'->>'archived' from people.merge_queue m
        where m.workspace_id = ${ws} and m.status = 'done' and m.payload->'decision'->>'archived' is not null))`;
  const all = got.map((s) => { const stu = !!sa && inCenters(sa, s.center_id); return { ...s, stu, adm: !!aa && inCenters(aa, s.center_id) && (stu || s.reg === true) }; }).filter((s) => s.stu || s.adm) as unknown as (Kid & { name_no: number })[];
  if (!all.length) return null;
  const sp = spots(q, all.map((s) => s.name), plain(q));
  if (!sp.length) return null;
  const tags = await tagsFor(tx, all as unknown as Record<string, unknown>[], "id");
  let rest = q.normalize("NFC"), sure = new Set(sp.map((x) => x.name)).size === 1 && sp.every((x) => x.firm);
  for (const x of [...sp].reverse()) rest = `${rest.slice(0, x.from)} ${rest.slice(x.to)}`;
  const named = (x: Spot): typeof all => {
    // 온 이름이 같은 학생과 성을 뺀 이름이 같은 학생을 함께 본다('민준' = 민준 · 가상민준)
    const same = all.filter((s) => squash(s.name) === x.name || givenOf(s.name) === x.name), hit = !x.tag ? same : same.filter((s) => isNamed(squash(s.name) + x.tag, { name: s.name, name_no: s.name_no, tag: tags[s.id] ?? "" }));
    if (!hit.length) sure = false; // 구별 글이 맞지 않음(없는 번호) → 같은 이름을 모두 보이고 고르게
    return hit.length ? hit : same;
  };
  let kids = [...new Map(sp.flatMap(named).map((s) => [s.id, s])).values()];
  // 이름이 같으면 물음에 든 학교 이름으로 가른다('가상중 가상학생')
  const bySchool = kids.filter((s) => s.school.length >= 2 && squash(rest).includes(squash(s.school)));
  if (kids.length > 1 && bySchool.length) { kids = bySchool; }
  for (const x of new Set(bySchool.map((s) => s.school))) rest = rest.replaceAll(x, " ");
  kids.sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name, "ko") || (tags[a.id] ?? "").localeCompare(tags[b.id] ?? "", "ko"));
  return { kids: kids.map((s) => ({ id: s.id, name: tagged(tags, s.id, s.name), school: s.school, center: s.center, entry_year: s.entry_year, archived: s.archived, stu: s.stu, adm: s.adm })), rest, one: sure && kids.length === 1 };
}

const AREAS: Record<string, string[]> = { naesin: ["scores_naesin"], mock: ["scores_mock"], diag: ["scores_diag"], class: ["class", "scores_weekly"] };
/** 이 학생의 이 화면을 이 사람이 열 수 있는가(탭 줄과 같은 판정: lib/student_summary.ts 가 null 이 아닌 것) */
function canSee(k: Kid, to: Spotlight, v: See): boolean {
  const menu = to.split(":")[0];
  if (menu === "students") return k.stu;
  return AREAS[menu] ? k.stu && AREAS[menu].some((a) => v.can(a, "viewer")) : k.adm;
}
export interface KidLink { name: string; school: string; center: string; entry_year: number | null; archived: boolean; /** 열리는 곳 이름 */ at: string; href: string }
/** 학생마다 갈 주소. 말한 화면을 볼 수 있는 학생이 하나도 없으면 hidden = true(부르는 쪽은 모르는 화면을 말한 때와 똑같이 답한다) */
export async function linksOf(tx: Tx, kids: Kid[], a: Aim, v: See): Promise<{ links: KidLink[]; more: number; hidden: boolean }> {
  const all = kids.flatMap((k) => {
    const to = a.to.filter((t) => canSee(k, t, v));
    return (to.length ? to : [k.stu ? "students" : "record"] as Spotlight[]).map((t) => ({ k, t, asked: to.length > 0 }));
  });
  const cut = all.slice(0, 8), ids = cut.filter((x) => x.t === "record:report").map((x) => x.k.id);
  // 결과표는 진단마다 있다 → 가장 최근 것(areas/admission/report.ts admReport 가 여는 것: 작업공간 A 의 record 진단). 없으면 생기부 화면
  const diag = new Map(ids.length && v.ws === ADM_WS ? (await tx`select distinct on (student_id) student_id::text as sid, id::int as id from admission.diagnoses
    where student_id = any(${ids}::uuid[]) and status = 'active' and engine = 'record' and exists (select 1 from people.student_tracks t where t.student_id = diagnoses.student_id and t.track = ${trackOfWs(v.ws)}) order by student_id, created_at desc, id desc`).map((d) => [d.sid as string, d.id as number]) : []);
  const links = cut.map(({ k, t }): KidLink => {
    const [menu, sub] = t.split(":"), base = `#/${v.ws}/${menu}/${k.id}`, d = diag.get(k.id);
    const [at, href] = sub === "report" && menu === "record" && d ? ["생기부 진단 결과표", `${base}/report/${d}/${a.teacher ? "teacher" : "parent"}`]
      : sub === "basis" ? ["생기부 점수 근거", `${base}/basis`] : sub === "report" && menu === "mock" ? ["모의고사 성적표", `#/${v.ws}/mock/0/report?s=${k.id}&o=1`]
      : [menu === "students" ? "학생 정보" : ASK_MENUS[menu], base];
    return { name: k.name, school: k.school, center: k.center, entry_year: k.entry_year, archived: k.archived, at, href };
  });
  return { links, more: all.length - cut.length, hidden: a.to.length > 0 && !all.some((x) => x.asked) };
}
