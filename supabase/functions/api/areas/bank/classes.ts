// 온라인 진단 설정 › 학급 목록(진단 전용 학급 — assess.diag_classes). 원본: 마스터 코드 설정의 학급 등록(설정 classes 배열, 차례 = 등록 순서).
// 학급 목록 차례는 학급 추천의 동점 순서(대조표 C-15, 66번 2-2) · 미달반은 칸(is_below, Q-08). 입시 학급 칸과 잇지 않는다(설계서 2-2).
// 권한: 보기 = 문제은행·성적 온라인 진단 보기 · 저장 = 문제은행 관리. 저장은 학년 하나의 목록을 통째로(이름·차례·미달·빼기), 받은 목록 지문(stamp)이 지금과 다르면 그사이 바뀜.
// 이름을 고친 학급은 학급 평균 줄을 새 이름으로 복사한다(lib/diag_avg_move.ts). 옛 이름으로 적힌 응시의 배정 반은 화면이 물어 고른 때만 함께 바꾼다(lib/diag_took_move.ts).
// 뺀 학급은 지우지 않고 표시만(되살리기 = 같은 이름을 다시 넣기). 학급 평균 설정 줄은 남는다(계산에서만 빠짐 — '일부러 다름', 설계서 2-3).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, numIn, sha256 } from "../../lib/util.ts";
import { BANK, textIn, VIEW_AREAS } from "../../lib/bank_data.ts";
import { normGrade } from "../../lib/diag_calc.ts";
import { avgRows, copyAvg, planAvgMove } from "../../lib/diag_avg_move.ts";
import { moveTook, tookRows, tookSig } from "../../lib/diag_took_move.ts";
import { DIAG } from "../../lib/diag_data.ts";
import { areaOpen } from "../../lib/area_open.ts";

interface ClassRow { id: number; grade: string; name: string; sort: number; is_below: boolean; ver: number }
const stampOf = (rows: ClassRow[]): string => [...rows].sort((a, b) => a.id - b.id).map((r) => `${r.id}:${r.ver}`).join(",") || "0";
async function liveRows(tx: Tx, ws: string, grade?: string): Promise<ClassRow[]> {
  return (grade == null
    ? await tx`select id::int as id, grade, name, sort, is_below, ver from assess.diag_classes where workspace_id = ${ws} and deleted_at is null order by grade, sort, id`
    : await tx`select id::int as id, grade, name, sort, is_below, ver from assess.diag_classes where workspace_id = ${ws} and grade = ${grade} and deleted_at is null order by sort, id`) as unknown as ClassRow[];
}
async function listOut(tx: Tx, ws: string) {
  const rows = await liveRows(tx, ws);
  // 학급마다 그 학년 · 그 학급 이름으로 남은 진단 응시 수(학급을 모두 빼는 저장 전에 화면이 묻는 데 씀). 응시는 학급을 이름 글자로 들고 있어 빼도 기록은 그대로다
  //   graded = 학년마다 성적표에 학급 추천 · 학급 평균 비교가 나오는 응시(제출 · 총점 있음) 수 — 학급 목록 · 학급 평균을 바꾸면 이 성적표들이 다시 계산된다(묻는 데 씀)
  const took = await tx`select a.grade_at, a.class_name, count(*)::int as n, count(*) filter (where a.status = 'submitted' and a.total_score is not null)::int as sub
    from assess.attempts a join assess.assessments s on s.id = a.assessment_id
    where s.workspace_id = ${ws} and s.kind = 'diag' and a.kind = 'diag' and a.deleted_at is null group by a.grade_at, a.class_name`;
  const taken = new Map<string, number>(), graded = new Map<string, number>();
  for (const t of took) {
    const g = normGrade(t.grade_at as string | null), k = `${g}|${t.class_name}`;
    if (t.class_name) taken.set(k, (taken.get(k) ?? 0) + (t.n as number));
    graded.set(g, (graded.get(g) ?? 0) + (t.sub as number));
  }
  const grades = [...new Set(rows.map((r) => r.grade))].map((g) => {
    const rs = rows.filter((r) => r.grade === g);
    return { grade: g, stamp: stampOf(rs), graded: graded.get(g) ?? 0, rows: rs.map(({ id, name, sort, is_below, ver }) => ({ id, name, sort, is_below, ver, taken: taken.get(`${g}|${name}`) ?? 0 })) };
  });
  const removed = await tx`select d.id::int as id, d.grade, d.name, d.deleted_at from assess.diag_classes d where d.workspace_id = ${ws} and d.deleted_at is not null
    and not exists (select 1 from assess.diag_classes l where l.workspace_id = d.workspace_id and l.grade = d.grade and l.name = d.name and l.deleted_at is null)
    order by d.grade, d.deleted_at desc`;
  return { ok: true, grades, removed };
}
/** 학년 글자: 원본 normalizeGrade('학년'·빈칸 빼기) 뒤 1~10자 */
function gradeIn(v: unknown): string {
  const g = normGrade(textIn(v, 20, "학년", true));
  if (!g || g.length > 10) fail("학년을 넣으세요(예: 중2).");
  return g;
}

export default [
  /** 학급 목록: 학년별 { grade, stamp, rows(차례대로) } + 뺀 학급(같은 이름이 지금 목록에 없는 것) */
  defineAction({
    name: "diagClasses", who: { area: VIEW_AREAS, need: "viewer" },
    run: async ({ tx, ws }) => await listOut(tx, ws),
  }),

  /** 학년 하나 저장: { grade, stamp, rows: [{ id?, name, is_below }](차례대로) } → 목록 · 그사이 바뀜 { conflict: true, 목록 }
   *  avg_seen = 새 이름에 전에 넣어 둔 평균이 있다고 화면이 이미 보인 것(없으면 빈 글자). 보이지 않은 것이 있으면 저장하지 않고 { avg_ask, avg_sig } 를 준다. 보내지 않는 옛 화면은 묻지 않고 저장(평균은 덮어쓰지 않음)
   *  took = 이름을 고친 학급의 옛 이름으로 적힌 응시를 어떻게 할지: ask(물어 달라 — 있으면 저장하지 않고 { took_ask: [{ from, to, n(응시 수), codes(아직 쓰지 않은 입장 코드 수) }], took_sig, took_can }) · move(응시의 배정 반 · 입장 코드의 학급도 새 이름으로, 본 지문 took_seen 과 함께) · keep(그대로).
   *    took_can = 응시를 바꿀 권한(진단 편집)이 있음. 보내지 않는 옛 화면은 묻지 않고 그대로 둔다 */
  defineAction({
    name: "diagClassesSave", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, me, body }) => {
      const grade = gradeIn(body.grade);
      if (!Array.isArray(body.rows) || body.rows.length > 60) fail("학급은 학년마다 60개까지입니다.");
      const want = (body.rows as unknown[]).map((x, i) => {
        if (!x || typeof x !== "object") fail("학급 줄이 올바르지 않습니다.");
        const o = x as Record<string, unknown>;
        const name = textIn(o.name, 40, "학급 이름", true);
        if (!name) fail(`${i + 1}번째 학급 이름을 넣으세요.`);
        return { id: o.id == null || o.id === "" ? null : numIn(o.id, "학급 번호"), name, is_below: o.is_below === true, sort: i };
      });
      const dup = want.find((w, i) => want.findIndex((x) => x.name === w.name) !== i);
      if (dup) fail(`'${dup.name}' 학급이 두 번 있습니다.`);
      await tx`select pg_advisory_xact_lock(hashtext(${`diag:classes:${ws}:${grade}`}))`;
      const cur = await liveRows(tx, ws, grade);
      if (String(body.stamp ?? "") !== stampOf(cur)) return { ...(await listOut(tx, ws)), conflict: true };
      for (const w of want) if (w.id != null && !cur.some((c) => c.id === w.id)) fail("목록에 없는 학급이 있습니다. 다시 불러온 뒤 해 주세요.", 409, "stale");
      const keep = new Set(want.filter((w) => w.id != null).map((w) => w.id));
      const gone = cur.filter((c) => !keep.has(c.id));
      const renamed = want.filter((w) => w.id != null && cur.find((c) => c.id === w.id)!.name !== w.name);
      const moves = renamed.map((w) => ({ from: cur.find((c) => c.id === w.id)!.name, to: w.name }));
      const avg = moves.length ? planAvgMove(await avgRows(tx, ws, grade), moves) : { copy: [], clash: [] };
      const sig = avg.clash.length ? (await sha256(JSON.stringify(avg.clash))).slice(0, 16) : "";
      if (sig && typeof body.avg_seen === "string" && body.avg_seen !== sig) {
        // 평균 숫자는 학급 평균을 볼 수 있는 분(진단 편집)에게만
        const see = !!(await areaOpen(tx, me, ws, DIAG, "editor"));
        return { ...(await listOut(tx, ws)), need_ack: true, avg_ask: avg.clash.map((c) => see ? c : { from: c.from, to: c.to }), avg_sig: sig };
      }
      const took = body.took === "ask" || body.took === "move" ? await tookRows(tx, ws, grade, moves) : [];
      if (took.length) {
        const can = !!(await areaOpen(tx, me, ws, DIAG, "editor")), took_sig = await tookSig(took);
        if (body.took === "ask" || !can || body.took_seen !== took_sig) {
          return { ...(await listOut(tx, ws)), need_ack: true, took_ask: took.map((t) => ({ from: t.from, to: t.to, n: t.ids.length, codes: t.codes.length })), took_sig, took_can: can };
        }
        await moveTook(tx, ws, grade, took, me.email);
      }
      if (gone.length) await tx`update assess.diag_classes set deleted_at = now(), ver = ver + 1, updated_by = ${me.email}, updated_at = now() where id = any(${gone.map((g) => g.id)}::bigint[])`;
      // 이름을 서로 바꾸는 저장(A↔B)이 중간에 같은 이름 막기에 걸리지 않게, 이름이 바뀌는 줄은 잠시 임시 이름으로 둔 뒤 제 이름을 준다
      for (const w of renamed) await tx`update assess.diag_classes set name = ${`~${w.id}`} where id = ${w.id}`;
      const changed: string[] = [];
      for (const w of want) {
        if (w.id != null) {
          const c = cur.find((x) => x.id === w.id)!;
          if (c.name !== w.name || c.sort !== w.sort || c.is_below !== w.is_below) {
            await tx`update assess.diag_classes set name = ${w.name}, sort = ${w.sort}, is_below = ${w.is_below}, ver = ver + 1, updated_by = ${me.email}, updated_at = now() where id = ${w.id}`;
            changed.push(w.name);
          }
          continue;
        }
        // 새 학급: 같은 이름으로 뺀 학급이 있으면 되살린다(지난 응시·학급 평균 줄과 같은 이름)
        const [back] = await tx`select id::int as id from assess.diag_classes where workspace_id = ${ws} and grade = ${grade} and name = ${w.name} and deleted_at is not null order by deleted_at desc limit 1`;
        if (back) await tx`update assess.diag_classes set deleted_at = null, sort = ${w.sort}, is_below = ${w.is_below}, ver = ver + 1, updated_by = ${me.email}, updated_at = now() where id = ${back.id}`;
        else await tx`insert into assess.diag_classes (workspace_id, grade, name, sort, is_below, created_by, updated_by) values (${ws}, ${grade}, ${w.name}, ${w.sort}, ${w.is_below}, ${me.email}, ${me.email})`;
        changed.push(w.name);
      }
      await copyAvg(tx, ws, grade, avg.copy, me.email);
      if (!changed.length && !gone.length) return { ...(await listOut(tx, ws)), same: true };
      await log(tx, me.email, "진단 학급 목록 저장", { grade, changed: changed.length, removed: gone.length, avg_copied: avg.copy.length }, ws, BANK);
      return await listOut(tx, ws);
    },
  }),
];
