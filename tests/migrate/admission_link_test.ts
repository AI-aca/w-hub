// 6단계 옮기기 학생 잇기 옵션(총괄 결정 12-08): --same-center=link · --fill-school (record·sci 공통 matchSql·FILL_SCHOOL·UNDO_FILL).
// 로컬 Postgres(db_reset 후, 기본 :5433 — SUPABASE_DB_URL 로 바꿈). 지어낸 가상 학생만. 옛 생기부분석 표 흉내(public.*)와 만든 학생은 끝에 지운다.
// CI 는 record_test.ts 가 이 파일을 가져와 함께 돈다(워크플로 줄을 늘리지 않음). record_test 보다 먼저 돌고 자기 것을 지운다.
//   ① 기본(stop): 학교까지 같을 때만 잇고, 나머지는 까닭별(학교 글자 다름·W-HUB 학교 빈칸·그 밖) 개수만
//   ② link: 이름·센터 같고 W-HUB 에 그 이름 한 명뿐(사용 중·동명 번호 0)이면 잇는다. W-HUB 학교는 바꾸지 않는다
//      옛 자료 안 같은 이름·W-HUB 같은 이름 여럿·보관·센터 다름·동명 번호는 어느 옵션에서도 잇지 않는다 — 다른 학생에게 잇는 일 0
//   ③ link + fill-school: 이은 학생의 빈 학교만 옛 학교로 채움 · 되돌리기 뒤 W-HUB 학생 표가 처음과 같음 · 그 사이 사람이 고친 학교는 남김
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { extract, load, preview, undo } from "../../tools/migrate/run.ts";
import job, { BY } from "../../tools/migrate/jobs/record.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
// deno-lint-ignore no-explicit-any
type J = any;
const MK = "zz-link-test";
const U = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;
/** 옛 학생 번호 */
const O = { a: U(1), b: U(2), c: U(3), d: U(4), e: U(5), f: U(6), g1: U(7), g2: U(8), h: U(9), n: U(10) };

Deno.test({ name: "옮기기 학생 잇기 옵션(--same-center=link · --fill-school)", sanitizeOps: false, sanitizeResources: false, fn: async (t) => {
  const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
  try {
    const C = Object.fromEntries((await sql`select name, id from org.centers where workspace_id = 'weiz' and name in ('송도', '청라')`).map((r) => [r.name, r.id]));
    // W-HUB 에 이미 있는 학생(가상)
    const W: Record<string, string> = {};
    const mk = async (k: string, name: string, school: string, center: string, extra: { no?: number; status?: string } = {}) => {
      const [r] = await sql`insert into people.students (workspace_id, name, name_no, center_id, school_name, status, created_by, updated_by)
        values ('weiz', ${name}, ${extra.no ?? 0}, ${C[center]}, ${school}, ${extra.status ?? "active"}, ${MK}, ${MK}) returning id::text`;
      W[k] = r.id;
    };
    await mk("a", "가상잇다가", "가상중", "송도"); // 학교 글자 다름 → link 면 잇기
    await mk("b", "가상잇다나", "", "송도"); // W-HUB 학교 빈칸 → link 면 잇기, fill 이면 채움
    await mk("c", "가상잇다다", "가상중", "송도", { status: "archived" }); // 보관
    await mk("d", "가상잇다라", "가상중", "청라"); // 센터 다름
    await mk("e", "가상잇다마", "가상중", "송도", { no: 1 }); // 동명 번호
    await mk("f1", "가상잇다바", "가상중", "송도"); await mk("f2", "가상잇다바", "가상북중", "송도"); // W-HUB 같은 이름 둘
    await mk("g", "가상잇다사", "가상중", "송도"); // 옛 자료 안 같은 이름 둘
    await mk("h", "가상잇다아", "가상중", "송도"); // 학교까지 같음
    const snap = async () => (await sql`select id::text, name, name_no, center_id, school_name, status, memo, created_by from people.students
      where workspace_id = 'weiz' and (created_by in (${MK}, ${BY}) or name like '가상잇다%') order by name, id`);
    const before = await snap();

    await sql.unsafe(`drop table if exists public.students, public.record_files, public.analyses, public.exemplar_files, public.exemplars, public.prompt_templates, public.app_settings;
      create table public.students (id uuid primary key, name text not null, school text, center_name text, teacher_name text, memo text, is_archived boolean not null default false,
        created_at timestamptz not null default now());
      create table public.record_files (id uuid primary key, student_id uuid not null, stage text not null, storage_path text, file_name text, file_size bigint, parsed_text text,
        uploaded_at timestamptz not null default now(), via_bulk boolean not null default false);
      create table public.analyses (id uuid primary key, student_id uuid not null, record_file_id uuid, stage text not null, extracted_json jsonb, scores_json jsonb, advice_json jsonb,
        model text, created_by_role text, created_at timestamptz not null default now());
      create table public.exemplar_files (id uuid primary key, name text, outcome text not null, path text, size bigint, created_at timestamptz not null default now(), parsed_text text);
      create table public.exemplars (id uuid primary key, kind text, category text not null, content text not null, outcome text, created_at timestamptz not null default now(), file_id uuid);
      create table public.prompt_templates (key text primary key, content text not null, version int not null default 1, updated_at timestamptz not null default now());
      create table public.app_settings (key text primary key, value jsonb, updated_at timestamptz not null default now());`);
    await sql`insert into public.students (id, name, school, center_name, teacher_name, memo) values
      (${O.a}, '가상잇다가', '가상다른중', '송도', '', ''), (${O.b}, '가상잇다나', '가상중', '송도센터', '', ''), (${O.c}, '가상잇다다', '가상다른중', '송도', '', ''),
      (${O.d}, '가상잇다라', '가상다른중', '송도', '', ''), (${O.e}, '가상잇다마', '가상다른중', '송도', '', ''), (${O.f}, '가상잇다바', '가상남중', '송도', '', ''),
      (${O.g1}, '가상잇다사', '가상다른중', '송도', '', ''), (${O.g2}, '가상잇다사', '가상중', '송도', '', ''), (${O.h}, '가상잇다아', '가상중', '송도', '', ''),
      (${O.n}, '가상잇다새', '가상중', '송도', '', '')`;
    const data = await extract(job, URL);
    const years = Object.fromEntries(Object.values(O).map((k) => [k, 2028]));
    const base = { years };
    const LINK = { ...base, same_center: "link" }, FILL = { ...LINK, fill_school: true };
    /** 옛 번호 → 이어진(또는 새로 만든) W-HUB 학생 */
    const linked = async () => Object.fromEntries((await sql`select source_key, student_id::text as sid from people.student_aliases where source = 'record'`)
      .map((r) => [r.source_key, r.sid]));
    /** 다른 학생에게 잇는 일: 이어진 학생의 이름·센터가 옛 줄과 다르거나, 잇지 말아야 할 학생에게 이어짐 */
    const wrong = (al: Record<string, string>) => Object.entries(al).filter(([o, sid]) => {
      const ok_ = { [O.a]: W.a, [O.b]: W.b, [O.h]: W.h } as Record<string, string>;
      if (o === O.n) return Object.values(W).includes(sid); // 새 학생은 새로 만든 학생이어야
      return ok_[o] !== sid;
    }).map(([o]) => o);

    await t.step("기본(stop): 학교까지 같을 때만 잇기 · 까닭별 개수(이름 없음)", async () => {
      const p = await preview(job, URL, data, base) as J;
      eq(p.students, { link: 1, new: 1, review_dup: 2, review_match: 6 });
      eq(p.match.same_center, "stop");
      eq([p.match.linked_by, p.match.review_match_by, p.match.school_fill], [{ school: 1 }, { school_differs: 1, school_empty: 1, other: 4 }, 0]);
      ok(!JSON.stringify(p).includes("가상잇다"), "미리 보기에 이름 없음");
    });

    await t.step("link: 이름·센터·한 명뿐이면 잇기 · 그 밖(옛 같은 이름·W-HUB 여럿·보관·센터·동명 번호)은 잇지 않음", async () => {
      const p = await preview(job, URL, data, LINK) as J;
      eq(p.students, { link: 3, new: 1, review_dup: 2, review_match: 4 });
      eq([p.match.same_center, p.match.linked_by, p.match.review_match_by, p.match.school_fill], ["link", { school: 1, same_center: 2 }, { other: 4 }, 0]);
      const r = await load(job, URL, data, { apply: true, runBy: "test", opts: LINK }) as J;
      eq(r.report.school_filled, {}, "fill 없이는 학교를 채우지 않음");
      const al = await linked();
      eq(Object.keys(al).sort(), [O.a, O.b, O.h, O.n].sort());
      eq(wrong(al), [], "다른 학생에게 잇는 일 0");
      eq((await sql`select school_name from people.students where id in (${W.a}, ${W.b}) order by name`).map((x) => x.school_name), ["가상중", ""], "W-HUB 학교는 바꾸지 않음");
      for (const k of ["c", "d", "e", "f1", "f2", "g"]) {
        eq((await sql`select count(*)::int n from people.student_tracks where student_id = ${W[k]}`)[0].n, 0, `${k}: 잇지 않음(등록 줄 없음)`);
      }
      await undo(job, URL, true);
      eq(await snap(), before, "되돌리기 뒤 W-HUB 학생 표가 처음과 같음");
      eq(await linked(), {});
    });

    await t.step("link + fill-school: 이은 학생의 빈 학교만 채움 · 되돌리면 빈칸 · 사람이 그 사이 고친 학교는 남김", async () => {
      eq((await preview(job, URL, data, FILL) as J).match.school_fill, 1);
      const r = await load(job, URL, data, { apply: true, runBy: "test", opts: FILL }) as J;
      eq(Object.keys(r.report.school_filled), [W.b], "채운 학생 번호만(학교 글자는 지문으로)");
      ok(!JSON.stringify(r.report).includes("가상중"), "결과에 학교 글자 없음");
      eq(wrong(await linked()), [], "다른 학생에게 잇는 일 0");
      eq((await sql`select school_name from people.students where id in (${W.a}, ${W.b}, ${W.h}) order by name`).map((x) => x.school_name), ["가상중", "가상중", "가상중"],
        "빈 학교(b)만 옛 학교로, 학교가 있던 a 는 그대로");
      await load(job, URL, data, { apply: true, runBy: "test", opts: FILL });
      eq((await linked())[O.b], W.b, "다시 넣어도 같은 학생(학교를 채운 뒤에도)");
      await undo(job, URL, true);
      eq(await snap(), before, "되돌리기 뒤 W-HUB 학생 표가 처음과 같음(채운 학교는 빈칸으로)");

      await load(job, URL, data, { apply: true, runBy: "test", opts: FILL });
      await sql`update people.students set school_name = '가상사람이고친중' where id = ${W.b}`;
      await undo(job, URL, true);
      eq((await sql`select school_name from people.students where id = ${W.b}`)[0].school_name, "가상사람이고친중", "사람이 고친 학교는 되돌리지 않음");
      await sql`update people.students set school_name = '' where id = ${W.b}`;
      eq(await snap(), before);
    });
  } finally {
    await sql`delete from people.student_aliases where source = 'record'`;
    await sql`delete from people.students where workspace_id = 'weiz' and created_by = ${MK}`;
    await sql`delete from core.migration_runs where detail->>'job' = 'record' and run_by = 'test'`;
    await sql.unsafe(`drop table if exists public.students, public.record_files, public.analyses, public.exemplar_files, public.exemplars, public.prompt_templates, public.app_settings`);
    await sql.end();
  }
}});
