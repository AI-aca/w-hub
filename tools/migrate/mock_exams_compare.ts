// 옛 모의고사 → W-HUB 옮긴 뒤 전수 대조(문서 46·47 방식, 51번 17절).
//   원본 쪽: 옮기기 작업이 원본에서 뽑은 자료(extract 결과 JSON) 그대로 + 원본 wmock 계산 함수(tests/server/wmock/calc_original.js, 손대지 않고 떼어 온 것)
//   W-HUB 쪽: 옮긴 DB 에서 서버와 같은 길(lib/mock_data.ts loadSheet·toCalc → lib/mock_calc.ts calc)로 다시 계산
//   비교: 시험마다 학생(응시 줄)마다 점수 배열 지문(sha256)·센터·학년·이름, 영역 점수·과목 계·총점·환산·석차·백분위·응시자 수·평균·
//         만점·백분위 구간 평균·커트라인 백분위·문항 평균·학년 석차·성적표 평균 줄(기본). 차이는 유형별 건수로만 낸다(이름은 내지 않음).
//   일부러 다름(51번 16-4 #16): 성적표 평균 줄의 인원과 '10명 미만' 규칙은 점수가 하나라도 있는 학생만 센다(원본은 응시 줄). 원본 쪽을 그 규칙에 맞춘 뒤 견준다(avgOrig).
// 사용: SOURCE_DB_URL=… TARGET_DB_URL=… deno run -A tools/migrate/mock_exams_compare.ts   (또는 extract 결과 파일 <data.json>)
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import * as O0 from "../../tests/server/wmock/calc_original.js";
import * as W from "../../supabase/functions/api/lib/mock_calc.ts";
import { type Exam, loadSheet, toCalc } from "../../supabase/functions/api/lib/mock_data.ts";
import { parseExtract, sha256 } from "./lib.ts";
import { assertDifferent, assertWhub, explain, extract, resolveTarget } from "./run.ts";
import { pgOptions } from "./conn.ts";
import { type CenterHit, matchCenters, oneCenter } from "./centers.ts";
import job from "./jobs/mock_exams.ts";

// deno-lint-ignore no-explicit-any
const O: any = O0; // 원본은 타입 없는 JS
// deno-lint-ignore no-explicit-any
type J = any;

export interface CompareResult {
  exams: number; takers: number; values: number;
  diffs: Record<string, number>;
  /** 차이 예: 시험(학년도·차수)·응시 줄 순번·유형만(이름 없음) */
  examples: string[];
}

const same = (a: unknown, b: unknown) => { try { deepStrictEqual(a, b); return true; } catch { return false; } };

/** 옛 센터 글자 → W-HUB 센터 이름: 옮기기 작업과 같은 DB 함수 org.center_match(0021) 결과가 한 곳일 때 그 센터, 아니면 null */
const centerFor = (centers: Map<string, CenterHit[]>, text: string) => oneCenter(centers.get(`weiz|${text}`))?.name ?? null;

/** 원본 avgList 에 점수가 있는 학생이 10명 미만인 학년을 뺀 명단을 주고, 나온 줄의 N 만 점수가 있는 학생 수로 바꾼다(평균 값은 손대지 않음 — tests/server/mock_calc_test.ts avgWant 와 같은 방법) */
function avgOrig(ex: J, k: J): (i: number) => J[] {
  const n = (g: string) => k.rows.filter((r: J) => r.tot !== null && (g === "all" || r.grade === g)).length;
  const min = { ...ex, students: ex.students.filter((s: J) => n(s.grade) >= O.GRADE_MIN) };
  return (i) => O.avgList(min, k, i).map((a: J) => ({ ...a, N: n(a.key) }));
}

export async function compareAll(sql: postgres.Sql, raw: unknown): Promise<CompareResult> {
  const data = parseExtract(raw);
  const res: CompareResult = { exams: 0, takers: 0, values: 0, diffs: {}, examples: [] };
  const bad = (where: string, type: string) => {
    res.diffs[type] = (res.diffs[type] ?? 0) + 1;
    if (res.examples.length < 30) res.examples.push(`${where} ${type}`);
  };
  const centers = await matchCenters(sql, (data.rows as J[]).flatMap((x) => (x.students as J[]).map((s): [string, string] => ["weiz", s.center])));
  // 학생이 정해진 응시자 = 별칭(source 'mock', '이름⏐센터글자')이 있는 사람. 나머지는 보존용 기록이어야 한다(옵션·확인 결과에 따라 달라짐)
  const alias = new Map((await sql`select source_key, student_id::text as sid from people.student_aliases where source = 'mock'`).map((a) => [a.source_key as string, a.sid as string]));
  for (const x of data.rows as J[]) {
    const where0 = `${x.year}학년도 ${x.round}차`;
    const [e] = await sql`select id::int as id, workspace_id, school_year, round, title, date::text as date, config, in_mock_total, status, ver, updated_at, updated_by
                          from assess.assessments where workspace_id = 'weiz' and kind = 'mock' and legacy_ref = ${x.ref}`;
    if (!e) { bad(where0, "시험 없음"); continue; }
    res.exams++;
    const sh = await sql.begin((tx) => loadSheet(tx, e.id));
    const meta = await sql`select a.id::int as id, a.legacy_ref, a.taker_name, a.student_id is null as keep, a.student_id::text as sid, coalesce(s.name, '') as sname, coalesce(s.name_no, 0) as name_no,
                                  coalesce(c.name, '') as center, coalesce(c.kind, '') as kind, coalesce(a.grade_at, '') as grade
                           from assess.attempts a left join people.students s on s.id = a.student_id left join org.centers c on c.id = a.center_id
                           where a.assessment_id = ${e.id}`;
    const byKey = new Map(meta.map((m) => [m.legacy_ref as string, m]));
    const idxOf = new Map(sh.takers.map((t, j) => [t.id, j]));
    // 원본 그대로 계산(원본 함수)
    const orig = {
      config: { math: { areas: x.areas.math, items: x.items.math }, sci: { areas: x.areas.sci, items: x.items.sci }, conv: x.conv, cutoffs: x.cutoffs },
      students: x.students.map((s: J) => ({ name: s.name, center: s.center, grade: s.grade, m: s.m, s: s.s })),
    };
    const ko = O.calc(structuredClone(orig));
    // W-HUB 에서 다시 계산(서버와 같은 길)
    const exW = toCalc(e as unknown as Exam, sh);
    const kw = W.calc(structuredClone(exW));
    if (sh.takers.length !== x.students.length) bad(where0, "응시 줄 수");
    if (sh.items.math.length !== x.items.math.length || sh.items.sci.length !== x.items.sci.length) bad(where0, "문항 수");
    if (!same(sh.items.math.map((i) => [i.no, i.area, i.max]), x.items.math.map((i: J) => [String(i.no), i.area ?? "", Number(i.max)])) ||
        !same(sh.items.sci.map((i) => [i.no, i.area, i.max]), x.items.sci.map((i: J) => [String(i.no), i.area ?? "", Number(i.max)]))) bad(where0, "문항 번호·영역·배점");
    if (!same(sh.cutoffs.map((c) => [c.name, c.math, c.sci]), x.cutoffs.map((c: J) => [c.name, c.math ?? null, c.sci ?? null]))) bad(where0, "커트라인 줄");
    // 시험 전체 값
    const whole: [string, unknown, unknown][] = [
      ["만점", kw.max, ko.max], ["환산 비율", [kw.km, kw.ks], [ko.km, ko.ks]], ["응시자 수 N", kw.N, ko.N], ["영역 목록", [kw.mA, kw.sA], [ko.mA, ko.sA]],
      ["평균", kw.A, ko.A], ["백분위 구간 평균", kw.bands, ko.bands], ["커트라인 백분위", kw.cuts, ko.cuts], ["문항 평균", kw.itemAvg, ko.itemAvg],
    ];
    for (const [t, a, b] of whole) { res.values++; if (!same(a, b)) bad(where0, t); }
    for (const key of Object.keys(ko.cols)) {
      res.values += 2;
      if (kw.cols[key]?.n !== ko.cols[key].n) bad(where0, `열 응시자 수(${key})`);
      if (!same(kw.cols[key]?.avg, ko.cols[key].avg)) bad(where0, `열 평균(${key})`);
    }
    const grO: Record<string, unknown[]> = {}, grW: Record<string, unknown[]> = {};
    for (const key of Object.keys(ko.cols)) { grO[key] = O.gradeRankOrig(ko, ko.cols[key]); grW[key] = W.gradeRank(kw, kw.cols[key]); }
    const avgO = avgOrig(orig, ko);
    // 학생마다
    for (const [i, s] of (x.students as J[]).entries()) {
      res.takers++;
      const where = `${where0} ${i + 1}번째 줄`;
      const m = byKey.get(String(s.key).slice(0, 80));
      if (!m) { bad(where, "응시 줄 없음"); continue; }
      const j = idxOf.get(m.id as number)!;
      if (j !== i) bad(where, "응시 순서");
      const sc = sh.scores.get(m.id as number)!;
      const fpO = await sha256(JSON.stringify([s.m, s.s])), fpW = await sha256(JSON.stringify([sc.math, sc.sci]));
      res.values++; if (fpO !== fpW) bad(where, "점수 배열 지문");
      const wantCenter = centerFor(centers, s.center);
      res.values += 3;
      if (m.center !== wantCenter) bad(where, "센터");
      if (m.grade !== (["초6", "중1", "중2", "중3"].includes(s.grade) ? s.grade : "")) bad(where, "학년");
      const want = alias.get(`${s.name}⏐${s.center}`) ?? null;
      if (m.keep ? m.taker_name !== s.name : m.sid !== want) bad(where, "이름·학생 잇기");
      if (m.keep === (want != null)) bad(where, "명부 학생/보존용 기록 구분");
      const ro = ko.rows[i], rw = kw.rows[j];
      const fields: [string, unknown, unknown][] = [
        ["영역 점수", [rw.m, rw.s], [ro.m, ro.s]], ["과목 계", [rw.mt, rw.st], [ro.mt, ro.st]], ["총점", rw.tot, ro.tot],
        ["환산 점수", [rw.conv, rw.cm, rw.cs], [ro.conv, ro.cm, ro.cs]],
      ];
      for (const [t, a, b] of fields) { res.values++; if (!same(a, b)) bad(where, t); }
      for (const key of Object.keys(ko.cols)) {
        res.values += 4;
        if (!same(kw.cols[key].v[j], ko.cols[key].v[i])) bad(where, `점수 열(${key})`);
        if (!same(kw.cols[key].rk[j], ko.cols[key].rk[i])) bad(where, `석차(${key})`);
        if (!same(kw.cols[key].pct[j], ko.cols[key].pct[i])) bad(where, `백분위(${key})`);
        if (!same(grW[key][j], grO[key][i])) bad(where, `학년 석차(${key})`);
      }
      O.S.avgMode = "default"; O.S.avgSel = [];
      res.values++;
      if (!same(W.avgList(exW, kw, j, "default", []), avgO(i))) bad(where, "성적표 평균 줄");
    }
  }
  return res;
}

if (import.meta.main) {
  // 원본: --source=cli:<ref>(supabase CLI 읽기 전용 질의) · SOURCE_DB_URL · extract 결과 파일(<data.json>). 대상: --target=cli:<ref>(임시 로그인 역할) · TARGET_DB_URL.
  // 읽기만 한다(대상에도 쓰지 않음). 출력은 개수·유형만.
  const arg = (k: string) => Deno.args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const file = Deno.args.find((a) => !a.startsWith("--"));
  const src = arg("source") ?? Deno.env.get("SOURCE_DB_URL"), tgt = arg("target") ?? Deno.env.get("TARGET_DB_URL");
  if (!tgt || (!file && !src)) { console.log("사용: deno run -A tools/migrate/mock_exams_compare.ts --source=cli:<옛 ref> --target=cli:<W-HUB ref>   (또는 SOURCE_DB_URL·TARGET_DB_URL, <data.json>)"); Deno.exit(2); }
  try { assertDifferent(src ?? "", tgt); } catch (e) { console.error("멈춤:", explain(e)); Deno.exit(1); }
  const raw = file ? await Deno.readTextFile(file) : await extract(job, src!).catch((e) => { console.error("멈춤:", explain(e)); Deno.exit(1); });
  const t = await resolveTarget(tgt).catch((e) => { console.error("멈춤:", explain(e)); Deno.exit(1); });
  const [url, o] = pgOptions(t);
  const sql = url ? postgres(url, o) : postgres(o);
  try {
    if (typeof t !== "string") await sql.unsafe(`set session role ${t.role}`);
    await assertWhub(sql);
    const r = await compareAll(sql, raw);
    console.log(JSON.stringify(r, null, 1));
    if (Object.keys(r.diffs).length) Deno.exitCode = 1;
  } finally {
    await sql.end();
  }
}
