// 실전특강 최종 점수가 0052 앞뒤로 같은지 — 서버가 평가 화면에 쓰는 셈 함수(areas/weekly/dashboard.ts evalData)를 그대로 불러 낸다. 읽기 전용 · 수만(이름 · 학생 번호 · 학생별 점수는 내지 않음).
//   왜: 0052 부터 평가에 들어가는 모의고사 회차와 [이 회차 빼기]를 새 표에서 읽는다. 최종 점수는 SQL 로 낼 수 없어(서버 함수가 셈함) 셈 코드 둘을 같은 자료에 돌려 견준다.
//   셈 코드 = 저장소 폴더. --code 를 안 주면 이 파일이 든 저장소(새 셈), --code=<main 폴더> 면 그 폴더의 셈(옛 표를 읽음).
// 사용(저장소 맨 위에서, W-HUB ref 는 cli 로 로그인된 프로젝트):
//   ① 넣기 전 요약   deno run -A tools/migrate/class_final_compare.ts --target=cli:<ref> --code=<main 폴더> --on=<날짜>
//   ② 넣은 뒤 요약   deno run -A tools/migrate/class_final_compare.ts --target=cli:<ref> --on=<①과 같은 날짜>
//   ③ 넣은 뒤 견줌   deno run -A tools/migrate/class_final_compare.ts --target=cli:<ref> --with=<main 폴더> --on=<같은 날짜>   (옛 표는 0052 뒤에도 그대로 있어 한 번에 두 셈을 견줌)
//   --on = 반 명단 · 셈의 기준일(YYYY-MM-DD, 없으면 오늘). 앞뒤를 다른 날 돌려도 같은 값이 나오게 적는다. --target 대신 TARGET_DB_URL 도 됨.
import postgres from "postgres";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { assertWhub, explain, resolveTarget } from "./run.ts";
import { pgOptions } from "./conn.ts";

/** 학생 한 명의 결과: 최종(기록이 없으면 null) · 견줄 글(최종 · 석차 · 과목 종합) */
export interface One { final: number | null; line: string }
export type Marks = Map<string, One>;

/** 요약: 학생 수 · 점수가 있는 학생 수 · 최종 합 · 지문. 지문은 학생마다의 최종 · 석차 · 과목 종합을 정해진 차례로 이은 것 */
export async function summary(m: Marks) {
  const L = [...m].sort((a, b) => a[0] < b[0] ? -1 : 1), has = L.filter(([, x]) => x.final != null);
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(L.map(([k, x]) => `${k}|${x.line}`).join("\n")));
  return { "학생": L.length, "점수 있음": has.length, "최종 합": Number(has.reduce((a, [, x]) => a + x.final!, 0).toFixed(6)), "지문": [...new Uint8Array(h)].slice(0, 12).map((x) => x.toString(16).padStart(2, "0")).join("") };
}
/** 견줌: 같음 = 최종 · 석차 · 과목 종합이 모두 같음. 가장 큰 차이 = 최종 점수 차이의 절댓값(한쪽에만 점수가 있으면 따로 센다) */
export function gap(a: Marks, b: Marks) {
  const n = { "학생": 0, "같음": 0, "다름": 0, "한쪽에만 있음": 0, "가장 큰 차이": 0 };
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    n["학생"]++;
    const x = a.get(k), y = b.get(k);
    if (x?.line === y?.line) { n["같음"]++; continue; }
    n["다름"]++;
    if (x?.final == null || y?.final == null) { if ((x?.final ?? null) !== (y?.final ?? null)) n["한쪽에만 있음"]++; continue; }
    n["가장 큰 차이"] = Math.max(n["가장 큰 차이"], Number(Math.abs(x.final - y.final).toFixed(6)));
  }
  return n;
}

// deno-lint-ignore no-explicit-any
type Any = any;
/** 그 저장소 폴더의 셈 코드로 한 학기 학생마다의 결과 */
async function marks(tx: Any, code: Any, t: { id: number; course_id: number }, on: string): Promise<Marks> {
  const out: Marks = new Map(), pre = await code.termPre(tx, t);
  for (const k of pre.world.classes as { id: number }[]) {
    const d = await code.evalData(tx, t.id, t.course_id, Number(k.id), { on, pre });
    const n = (v: unknown) => v == null ? "-" : Number(v).toFixed(6);
    for (const r of d.rows as Any[]) out.set(r.student_id, { final: r.final ?? null, line: [Number(k.id), n(r.final), r.rank ?? "-", ...Object.keys(r.sub).sort((a, b) => Number(a) - Number(b)).map((s) => `${s}:${n(r.sub[s])}`)].join("|") });
  }
  return out;
}

if (import.meta.main) {
  const arg = (k: string) => Deno.args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const tgt = arg("target") ?? Deno.env.get("TARGET_DB_URL"), own = resolve(import.meta.dirname!, "../..");
  const on = arg("on") ?? new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
  if (!tgt || !/^\d{4}-\d{2}-\d{2}$/.test(on)) { console.log("사용: deno run -A tools/migrate/class_final_compare.ts --target=cli:<W-HUB ref> [--code=<main 폴더> | --with=<main 폴더>] [--on=YYYY-MM-DD]"); Deno.exit(2); }
  const fail = (e: unknown): never => { console.error("멈춤:", explain(e)); Deno.exit(1); };
  // 셈 코드가 여는 접속은 쓰지 않는다(아래 읽기 전용 거래를 넘겨줌) — 다른 곳에 붙지 않게 없는 주소를 준다
  Deno.env.set("SUPABASE_DB_URL", "postgres://none@127.0.0.1:1/none");
  const load = async (dir: string): Promise<Any> => await import(pathToFileURL(resolve(dir, "supabase/functions/api/areas/weekly/dashboard.ts")).href);
  const one = arg("code") ?? own, two = arg("with");
  const A = await load(one).catch(fail), B = two ? await load(two).catch(fail) : null;
  const t = await resolveTarget(tgt).catch(fail);
  const [url, o] = pgOptions(t);
  const sql = url ? postgres(url, o) : postgres(o);
  try {
    await sql.begin("isolation level repeatable read read only", async (tx) => {
      if (typeof t !== "string") await tx.unsafe(`set local role ${t.role}`);
      await assertWhub(tx);
      const terms = await tx`select t.id::int as id, t.course_id::int as course_id, t.name from class.terms t order by t.id` as unknown as { id: number; course_id: number; name: string }[];
      console.log(`기준일 ${on} · 학기 ${terms.length}개 · 읽기 전용`);
      for (const x of terms) {
        const a = await marks(tx, A, x, on);
        console.log(`학기 ${x.id} ${x.name}: ${JSON.stringify(B ? gap(a, await marks(tx, B, x, on)) : await summary(a))}`);
      }
    }).catch(fail);
  } finally { await sql.end(); }
}
