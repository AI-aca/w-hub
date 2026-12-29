// 옮겨 온 채점 결과(engine 'sci') — 영역별 점수의 합이 저장된 총점과 같은지 세기. 읽기 전용 · 수만(이름 · 학생 번호 · 점수는 내지 않음).
//   왜: 결과 요약의 영역 막대는 저장된 근거로 다시 계산한 값(lib/admission_scicards.ts sciAreas — 서버와 같은 함수)이고 전체 합계는 저장된 총점이다.
//   세는 것: 숨기지 않은 진단만. 전체 = 같음 + 다름 + 근거 없음(영역으로 나눌 수 없음) + 총점 없음. '차이의 최대'는 점수 차이의 절댓값.
// 사용: deno run -A tools/migrate/sci_areas.ts --target=cli:<W-HUB ref>   (또는 TARGET_DB_URL)
import postgres from "postgres";
import { sciAreas } from "../../supabase/functions/api/lib/admission_scicards.ts";
import { assertWhub, explain, resolveTarget } from "./run.ts";
import { pgOptions } from "./conn.ts";

export function countAreas(rows: { total: number | null; extracted_json: unknown }[]) {
  const n = { "전체": rows.length, "같음": 0, "다름": 0, "근거 없음": 0, "총점 없음": 0, "차이의 최대": 0 };
  for (const r of rows) {
    const a = sciAreas(r.extracted_json);
    if (!a) { n["근거 없음"]++; continue; }
    if (r.total == null) { n["총점 없음"]++; continue; }
    const gap = Math.abs(a.areaCurrent.reduce((x, y) => x + y, 0) - r.total);
    n[gap > 0.005 ? "다름" : "같음"]++;
    n["차이의 최대"] = Math.max(n["차이의 최대"], gap);
  }
  return n;
}

if (import.meta.main) {
  const tgt = Deno.args.find((a) => a.startsWith("--target="))?.slice(9) ?? Deno.env.get("TARGET_DB_URL");
  if (!tgt) { console.log("사용: deno run -A tools/migrate/sci_areas.ts --target=cli:<W-HUB ref>   (또는 TARGET_DB_URL)"); Deno.exit(2); }
  const fail = (e: unknown): never => { console.error("멈춤:", explain(e)); Deno.exit(1); };
  const t = await resolveTarget(tgt).catch(fail);
  const [url, o] = pgOptions(t);
  const sql = url ? postgres(url, o) : postgres(o);
  try {
    const r = await sql.begin(async (tx) => {
      await tx`set transaction read only`;
      if (typeof t !== "string") await tx.unsafe(`set local role ${t.role}`);
      await assertWhub(tx);
      return countAreas(await tx`select total::float8 as total, extracted_json from admission.diagnoses where engine = 'sci' and status = 'active'` as unknown as { total: number | null; extracted_json: unknown }[]);
    }).catch(fail);
    console.log(JSON.stringify(r, null, 1));
  } finally { await sql.end(); }
}
