// 옮겨 오기 실행기. 저장소 폴더에서(npm ci 뒤) npx deno run -A tools/migrate/run.ts <명령> … 로 돌린다.
//   list                               작업 목록
//   extract-sql <작업>                 원본에서 읽는 SQL(자료 없음, 확인용)
//   plan <작업> [옵션]                 미리 보기: 원본·W-HUB 모두 읽기만(W-HUB 는 임시 표에 자료를 둔 뒤 읽기 전용으로 바꿔 SELECT). 쓰지 않음
//   run <작업> [옵션]                  시험 실행: W-HUB 에 넣고 대조한 뒤 되돌림(rollback). 실서버에서는 이것도 '쓰기 세션'이다(잠금·번호 소모)
//   run <작업> --apply [옵션]          실제 넣기(commit)
//   undo <작업> [--apply]              되돌리기(기본은 시험 실행 rollback, 지울 개수만)
//   undo-sql <작업> [--apply]          되돌리기 SQL(자료 없음 — SQL 편집기에 붙여도 됨)
// 옵션(mock_exams): --new-students=2028,2027  명부에 없는 우리 센터 응시자를 새 학생으로 만들 학년도(기본: 만들지 않음 → 보존용 기록)
//                   --decide=<파일>           원장님 확인 결과(번호만, 51번 17-6) · --review=<파일>  확인 목록(번호만)을 파일로
//                   --allow-shrink            옛 시험 응시 줄이 줄거나 빈 것을 그래도 넣기
// 옵션(naesin_results): --new-students=weiz,yonsei  명부에 없는 옛 내신 학생을 새 학생으로 만들 작업공간(A-7 작업공간 A·A-8 작업공간 B, 기본: 둘 다). =none 이면 보존용 줄
//                   --review=<파일>           확인 목록(학생 이름 없음)을 파일로. naesin_papers 를 먼저 넣는다(학교·과목).
// 옵션(record — 생기부분석, 6-7): --years=<파일>  옛 학생 번호 → 입시 학년도 표({"years": {"<번호>": 2028}}). 표에 없는 학생은 넣지 않고 확인 목록
//                   --review=<파일>           확인 목록(옛 번호·까닭만)을 파일로
//                   --live-ok=<확인 글자>      실서버로 보이는 곳에 run --apply·undo --apply 할 때만 필요(jobs/record.ts LIVE_OK). 시험 DB 에는 필요 없음
// 옵션(sci — 과학고, 6-12): --school-years=2026,2027|2026-2027  옮길 입시 학년도. 미리 보기는 없으면 모두, 넣기(run)는 꼭 있어야 함. 범위 밖 학생은 건너뜀(개수만)
//                   --gifted=column|skip  옛 영재학교 결과(result_gifted) 처리 — 넣기(run)는 이 값이 꼭 있어야 함. column = 영재학교 칸(0017)으로:
//                                         합·불 → 영재학교 최종, 대기·'-'·빈 값 → 빈 값, 그 밖은 넣지 않고 목록(gifted_bad). skip = 옮기지 않음(미리 보기에 값별 수)
// 옵션(ysie — 외고·국제고, 7-C): --school-years 는 sci 와 같음(넣기는 꼭 있어야 함). 학생 잇기 옵션(--same-center·--fill-school)도 같음. --live-ok=<jobs/ysie_src.ts LIVE_OK>
// 옵션(record·sci 학생 잇기): --same-center=link|stop  link = 이름·센터가 같고 W-HUB 에 그 이름이 한 명뿐(사용 중·동명 번호 0)이면 학교가 달라도 같은 학생으로 잇는다
//                                         (W-HUB 학교는 바꾸지 않음). stop(기본) = 학교까지 같을 때만 잇고 나머지는 확인 필요
//                   --fill-school         --same-center=link 로 이은 학생의 W-HUB 학교가 빈칸이면 옛 학교로 채운다(되돌리기에서 빈칸으로)
//                   --review=<파일> · --live-ok=<jobs/sci.ts LIVE_OK> 는 record 와 같음
// 옵션(모든 작업의 plan·run·undo): --statement-timeout=<분>  자료 넣기 뒤 작업 SQL·대조·요약 문장마다의 시간 한도(기본 60분, 1~240).
//                   접속 역할의 기본 한도(Supabase 는 짧음)를 이 트랜잭션에서만 바꾼다. 멈추면 어느 단계(이름)에서 멈췄는지 적고 아무것도 넣지 않음(되돌려짐)
//   파일(저장소)은 record_files_copy.ts(--job=record|sci), 전수 대조는 record_compare.ts·sci_compare.ts·ysie_compare.ts.
// 접속: --source=cli:<옛 DB ref> · --target=cli:<W-HUB ref> 면 로그인된 supabase CLI 를 빌려 비밀번호 없이(conn.ts — 원본은 읽기 전용 질의,
//   W-HUB 는 5분짜리 임시 로그인 역할). 아니면 환경 변수 SOURCE_DB_URL·TARGET_DB_URL(없으면 실행할 때 묻는다 — 화면·셸 기록에 안 남음).
// 개인정보: 옛 자료는 SQL 글자에 넣지 않고 매개변수로만 보낸다(lib.ts 머리말). 출력·파일에는 개수·번호만.
import postgres from "postgres";
import { assertTargetRef, cliLogin, cliReadOnlyQuery, mask, type PgTarget, pgOptions, rememberSecret } from "./conn.ts";
import { ExtractResult, IN_DDL, IN_INSERT, IN_ROWS, type Job, parseFor, plBlock, sha256, undoScript } from "./lib.ts";
import { JOBS } from "./jobs/index.ts";

export type OnQuery = (query: string, params: unknown[]) => void;
/** 접속 대상: 주소 글자 또는 임시 로그인 역할(conn.ts) */
export type Target = string | PgTarget;
/** 우리가 닫지 않았는데 연결이 닫히면(서버가 끊음) 기다리던 일을 끝내도록 알린다(postgres.js 는 이때 응답 없이 멈출 수 있음 — 검수 낮음) */
let dropReject: ((e: Error) => void) | null = null;
export const connectionDropped = new Promise<never>((_, rej) => { dropReject = rej; });
connectionDropped.catch(() => {});
const ending = new WeakSet<object>();
const client = (t: Target, onQuery?: OnQuery) => {
  const [url, o] = pgOptions(t, onQuery);
  const opts = { ...o, onclose: () => { if (!ending.has(c)) dropReject?.(Object.assign(new Error("CONNECTION_CLOSED"), { code: "CONNECTION_CLOSED" })); } };
  const c: postgres.Sql = url ? postgres(url, opts) : postgres(opts);
  return c;
};
const close = async (c: postgres.Sql) => { ending.add(c); await c.end({ timeout: 5 }); }; // 끊긴 연결에서는 end() 가 끝나지 않을 수 있어 5초 상한
/** 임시 로그인 역할이면 트랜잭션마다 postgres 역할로(CLI 의 db push·dump 와 같은 권한) */
const asOwner = async (tx: postgres.TransactionSql, t: Target) => {
  if (typeof t !== "string") await tx.unsafe(`set local role ${t.role}`);
  await assertWhub(tx);
};
/** 접속한 DB 가 W-HUB 인지 넣기 전에 한 번 더(검수 M-2): W-HUB 에만 있는 표들과 작업공간. 주소 방식(TARGET_DB_URL)에도 똑같이. */
export async function assertWhub(tx: postgres.TransactionSql | postgres.Sql): Promise<void> {
  const [r] = await tx`select to_regclass('assess.assessments') is not null and to_regclass('people.student_aliases') is not null
                          and to_regclass('core.migration_runs') is not null and to_regclass('org.centers') is not null as ok`;
  const ws = r.ok ? (await tx`select count(*)::int as n from core.workspaces where id in ('weiz', 'yonsei')`)[0].n : 0;
  if (!r.ok || ws !== 2) throw new Error("접속한 DB 가 W-HUB 가 아닙니다(W-HUB 표·작업공간이 없음). 아무것도 하지 않았습니다. target 을 확인하세요.");
};

const find = (id: string): Job => {
  const j = JOBS.find((x) => x.id === id);
  if (!j) throw new Error(`작업 ${id} 이(가) 없습니다. list 로 확인하세요.`);
  return j;
};

/** 원본에서 extract 를 읽기 전용으로 실행한다. 'cli:<ref>' 면 supabase CLI 의 읽기 전용 질의로(옛 DB 에 역할·비밀번호를 만들지 않음). */
export async function extract(job: Job, sourceUrl: string) {
  if (sourceUrl.startsWith("cli:")) return parseFor(job, (await cliReadOnlyQuery(sourceUrl.slice(4), job.extract)).data);
  const src = client(sourceUrl);
  try {
    return await src.begin(async (tx) => {
      await tx`set transaction read only`;
      const [r] = await tx.unsafe(job.extract);
      return parseFor(job, r?.data);
    });
  } finally {
    await close(src);
  }
}

const sorted = (v: unknown): unknown => Array.isArray(v) ? v.map(sorted)
  : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v;
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
class Rollback extends Error {}

export interface LoadOpt { apply: boolean; runBy: string; opts?: Record<string, unknown>; onQuery?: OnQuery; insertTimeoutMs?: number; timeoutMin?: number }

/** 자료 넣기 뒤 문장마다의 시간 한도(분). 접속 역할의 기본 한도(Supabase 는 짧음 — 실제 과학고 넣기가 여기서 멈춤, 12-09) 대신 이 트랜잭션에서만 */
export const STATEMENT_TIMEOUT_MIN = 60;
const setTimeoutMin = (tx: postgres.TransactionSql, min = STATEMENT_TIMEOUT_MIN) => tx.unsafe(`set local statement_timeout = ${Math.max(1, Math.round(min * 60000))}`); // 밀리초(0 = 한도 없음이 되지 않게 1 이상)
/** 단계 이름을 붙여 다시 던진다(멈춘 곳을 알 수 있게). 작업 SQL(DO 덩어리)은 멈춘 줄 번호와 그 줄의 SQL 앞부분도 — SQL 글자에는 자료가 없다(자료는 매개변수·임시 표).
 *  시간 한도로 멈춘 것(57014)은 늘리는 방법을 함께 적는다. 코드(code)는 그대로 둔다(연결 끊김 알아보기). */
export async function stage<T>(name: string, f: () => Promise<T>, body?: string, min = STATEMENT_TIMEOUT_MIN): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof Rollback) throw e;
    const err = e as { message?: string; code?: string; where?: string };
    const line = Number(/line (\d+)/.exec(String(err.where ?? ""))?.[1] ?? 0);
    const at = body && line ? ` ${line}째 줄(${(body.split("\n")[line - 1] ?? "").trim().slice(0, 100)})` : "";
    const msg = err.code === "57014" ? `시간 한도(${min}분)를 넘어 멈춤 — --statement-timeout=<분> 으로 늘릴 수 있음. 아무것도 넣지 않았습니다(되돌려짐)` : String(err.message ?? e);
    throw Object.assign(new Error(`[단계: ${name}${at}] ${msg}`), { code: err.code });
  }
}

/** 자료(매개변수)를 넣는 한 문장. 실서버 auto_explain(10초 넘는 문장의 매개변수까지 로그에 남김, 검수 L-B)에 걸리지 않게:
 *  ① 이 트랜잭션에서 auto_explain 을 끄려고 해 보고(권한이 없으면 그냥 넘어감) ② 이 문장만 시간 상한(기본 9초)을 둔다 — 넘으면 멈추고 아무것도 안 넣음.
 *  멈춘 문장은 끝나지 않았으므로 auto_explain 이 남기지 않고, 오류 로그에는 매개변수가 남지 않는다(log_parameter_max_length_on_error=0). */
export const INSERT_TIMEOUT_MS = 9000;
async function putData(tx: postgres.TransactionSql, value: unknown, ms = INSERT_TIMEOUT_MS) {
  await tx.savepoint(async (sp) => { await sp`set local auto_explain.log_min_duration = -1`; }).catch(() => {});
  const [{ t }] = await tx`select current_setting('statement_timeout') as t`;
  await tx.unsafe(`set local statement_timeout = ${Math.max(1, Math.floor(ms))}`);
  try {
    await tx.unsafe(IN_INSERT, [tx.json(value as never)]);
  } catch (e) {
    if ((e as { code?: string }).code === "57014") throw new Error(`자료 넣기가 ${ms}ms 를 넘어 멈췄습니다(로그에 자료가 남지 않게). 아무것도 넣지 않았습니다.`);
    throw e;
  }
  await tx.unsafe(`set local statement_timeout = '${String(t).replace(/'/g, "")}'`);
}

/** W-HUB 에 넣고 대조한다(한 트랜잭션). 대조가 어긋나면 예외. apply 가 아니면 끝에 되돌린다. 결과: run_id·대상 대조값·요약(report) */
export async function load(job: Job, targetUrl: Target, data: ExtractResult, opt: LoadOpt) {
  const dst = client(targetUrl, opt.onQuery);
  let out: Record<string, unknown> = {};
  try {
    await dst.begin(async (tx) => {
      await asOwner(tx, targetUrl);
      await tx`set local jit = off`; // 큰 질의를 JIT 로 컴파일하느라 느려지지 않게(CI 에서 한 번에 13초)
      await tx.unsafe(IN_DDL);
      await stage("자료 넣기", () => putData(tx, { ...data, opts: opt.opts ?? {} }, opt.insertTimeoutMs));
      const min = opt.timeoutMin ?? STATEMENT_TIMEOUT_MIN;
      await setTimeoutMin(tx, min);
      await stage("자료 풀기", () => tx.unsafe(IN_ROWS).simple(), undefined, min);
      const body = job.plpgsql ? plBlock(job.load) : job.load;
      await stage("작업 SQL", () => job.plpgsql ? tx.unsafe(body) : tx.unsafe(body).simple(), job.plpgsql ? body : undefined, min);
      const [{ c }] = await stage("대조값", () => tx.unsafe(`select (${job.checkTarget.trim().replace(/;\s*$/, "")}) as c`), undefined, min);
      if (!same(c, data.check)) throw new Error(`대조 불일치: 원본 ${JSON.stringify(sorted(data.check))} / W-HUB ${JSON.stringify(sorted(c))}`);
      const report = job.report ? (await stage("요약", () => tx.unsafe(`select (${job.report!.trim().replace(/;\s*$/, "")}) as r`), undefined, min))[0].r : null;
      const [run] = await stage("실행 기록", async () => await tx`insert into core.migration_runs (source, target, rows_in, rows_out, source_hash, result, detail, run_by)
        values (${job.source}, ${job.target}, ${data.rows.length}, ${Number((c as Record<string, unknown>).rows)}, ${await sha256(JSON.stringify(data.rows))}, 'ok',
                ${tx.json({ job: job.id, check: data.check, report, opts: optSummary(opt.opts) } as never)}, ${opt.runBy}) returning id`, undefined, min);
      out = { run_id: String(run.id), target_check: c, report };
      if (!opt.apply) throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  } finally {
    await close(dst);
  }
  return out;
}
/** 실행 기록에는 옵션의 개수만(확인 결과 파일의 번호는 남기지 않아도 되지만 길어서 개수만) */
const optSummary = (o?: Record<string, unknown>) => o ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) && k === "decide" ? v.length
  : k === "years" && v && typeof v === "object" ? Object.keys(v).length : v])) : {};

/** 미리 보기: 자료를 임시 표에 둔 뒤 트랜잭션을 읽기 전용으로 바꾸고 job.plan 을 돌린다(쓰지 않음, 끝에 되돌림). */
export async function preview(job: Job, targetUrl: Target, data: ExtractResult, opts: Record<string, unknown> = {}, onQuery?: OnQuery, timeoutMin = STATEMENT_TIMEOUT_MIN): Promise<unknown> {
  if (!job.plan) throw new Error(`작업 ${job.id} 에는 미리 보기가 없습니다.`);
  const dst = client(targetUrl, onQuery);
  let out: unknown = null;
  try {
    await dst.begin(async (tx) => {
      await asOwner(tx, targetUrl);
      await tx`set local jit = off`; // 큰 질의를 JIT 로 컴파일하느라 느려지지 않게(CI 에서 한 번에 13초)
      await tx.unsafe(IN_DDL);
      await stage("자료 넣기", () => putData(tx, { ...data, opts }));
      await setTimeoutMin(tx, timeoutMin);
      await stage("자료 풀기", () => tx.unsafe(IN_ROWS).simple(), undefined, timeoutMin); // 읽기 전용으로 바꾸기 전에(임시 표)
      await tx`set transaction read only`;
      const [r] = await stage("미리 보기", () => tx.unsafe(job.plan!.trim().replace(/;\s*$/, "")), undefined, timeoutMin);
      out = Object.values(r ?? {})[0];
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  } finally {
    await close(dst);
  }
  return out;
}

/** 되돌리기(한 트랜잭션). apply 가 아니면 개수만 보고 되돌린다. */
export async function undo(job: Job, targetUrl: Target, apply: boolean, onQuery?: OnQuery, timeoutMin = STATEMENT_TIMEOUT_MIN): Promise<unknown> {
  if (!job.undo) throw new Error(`작업 ${job.id} 에는 되돌리기가 없습니다.`);
  const dst = client(targetUrl, onQuery);
  let out: unknown = null;
  try {
    await dst.begin(async (tx) => {
      await asOwner(tx, targetUrl);
      await tx`set local jit = off`;
      await setTimeoutMin(tx, timeoutMin);
      await tx.unsafe("create temp table _undo(r jsonb) on commit drop");
      const body = plBlock(job.undo!);
      await stage("되돌리기 SQL", () => tx.unsafe(body), body, timeoutMin);
      out = (await tx.unsafe("select r from _undo"))[0]?.r ?? null;
      if (!apply) throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  } finally {
    await close(dst);
  }
  return out;
}

/** 접속 주소: 환경 변수가 없으면 묻는다. 입력은 화면에 보이지 않고 셸 기록에도 남지 않는다. */
async function secret(name: string): Promise<string> {
  const v = Deno.env.get(name);
  if (v) return v;
  if (!Deno.stdin.isTerminal()) throw new Error(`${name} 이 필요합니다. Git Bash 에서는 먼저 'read -rs ${name} && export ${name}' 로 넣으세요(입력이 안 보이고 셸 기록에 값이 남지 않음).`);
  await Deno.stdout.write(new TextEncoder().encode(`${name} 을 붙여 넣고 Enter (화면에 안 보임): `));
  Deno.stdin.setRaw(true);
  const buf = new Uint8Array(1), got: number[] = [];
  try {
    for (;;) {
      const n = await Deno.stdin.read(buf);
      if (!n || buf[0] === 13 || buf[0] === 10) break;
      if (buf[0] === 3) throw new Error("취소했습니다.");
      if (buf[0] === 8 || buf[0] === 127) got.pop(); else got.push(buf[0]);
    }
  } finally {
    Deno.stdin.setRaw(false);
    await Deno.stdout.write(new TextEncoder().encode("\n"));
  }
  return new TextDecoder().decode(new Uint8Array(got)).trim();
}

/** 명령 줄 --source=·--target=(cli:<ref>)이 있으면 그것, 없으면 환경 변수(없으면 묻기) */
export async function resolveTarget(t: string): Promise<Target> {
  if (t.startsWith("cli:")) return await cliLogin(t.slice(4));
  rememberSecret(passwordOf(t));
  return t;
}
const passwordOf = (url: string) => { try { return decodeURIComponent(new globalThis.URL(url).password); } catch { return ""; } };
/** 원본과 대상이 같은 곳이면 거절(검수 M-2). CLI 를 부르기 전에 본다. */
export function assertDifferent(source: string, target: string): void {
  const key = (x: string) => x.startsWith("cli:") ? x.slice(4) : (() => { try { const u = new globalThis.URL(x); return `${u.hostname}:${u.port}${u.pathname}`; } catch { return x; } })();
  if (key(source) === key(target)) throw new Error("원본(source)과 넣는 곳(target)이 같습니다. 아무것도 하지 않았습니다.");
  if (target.startsWith("cli:")) assertTargetRef(target.slice(4));
}
const argVal = (args: string[], k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
async function sourceOf(args: string[]) { const s = argVal(args, "source") ?? await secret("SOURCE_DB_URL"); if (!s.startsWith("cli:")) rememberSecret(passwordOf(s)); return s; }
async function targetRaw(args: string[]) { return argVal(args, "target") ?? await secret("TARGET_DB_URL"); }

/** --new-students 값 검사: mock_exams 는 학년도 숫자만, naesin_results 는 weiz·yonsei·none 만(none 은 혼자). 틀리면 아무것도 하지 않고 멈춤 */
export function newStudentsOpt(id: string, raw: string): (number | string)[] {
  const v = raw.split(",").map((x) => x.trim()).filter(Boolean);
  if (!v.length) throw new Error("--new-students 에 값이 없습니다.");
  if (id === "mock_exams") {
    const bad = v.filter((x) => !/^\d{4}$/.test(x));
    if (bad.length) throw new Error(`mock_exams 의 --new-students 는 학년도 숫자만 받습니다(예: --new-students=2028,2027). 알 수 없는 값: ${bad.join(", ")}`);
    return v.map(Number);
  }
  if (id === "naesin_results") {
    const bad = v.filter((x) => !["weiz", "yonsei", "none"].includes(x));
    if (bad.length) throw new Error(`naesin_results 의 --new-students 는 weiz · yonsei · none 만 받습니다(예: --new-students=weiz,yonsei). 알 수 없는 값: ${bad.join(", ")}`);
    if (v.includes("none") && v.length > 1) throw new Error("naesin_results 의 --new-students=none 은 다른 값과 같이 쓸 수 없습니다(none = 새 학생을 만들지 않음).");
    return v;
  }
  throw new Error(`작업 ${id} 에는 --new-students 옵션이 없습니다.`);
}

/** --years 파일(record): {"years": {"<옛 학생 번호>": 2028, …}} 또는 그 안쪽 모양만. 학년도는 2000~2100 정수만, 틀리면 아무것도 하지 않고 멈춤 */
export function yearsOpt(raw: unknown): Record<string, number> {
  const v = (raw && typeof raw === "object" && "years" in (raw as object) ? (raw as { years: unknown }).years : raw) as Record<string, unknown>;
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("--years 파일은 {\"years\": {\"<옛 학생 번호>\": 학년도}} 모양이어야 합니다.");
  const out: Record<string, number> = {};
  for (const [k, y] of Object.entries(v)) {
    if (!/^[A-Za-z0-9-]{1,64}$/.test(k)) throw new Error("--years 파일의 열쇠는 옛 학생 번호(영문·숫자·-)여야 합니다.");
    if (!Number.isInteger(y) || (y as number) < 2000 || (y as number) > 2100) throw new Error(`--years 파일의 학년도는 2000~2100 정수여야 합니다(번호 ${k.slice(0, 8)}…).`);
    out[k] = y as number;
  }
  return out;
}

/** 실서버로 보이는 곳인지: cli:<ref> 이거나 주소의 호스트가 내 컴퓨터(localhost·127.0.0.1·::1)가 아님 */
export function looksLive(target: string): boolean {
  if (target.startsWith("cli:")) return true;
  try { return !["localhost", "127.0.0.1", "[::1]", "::1"].includes(new globalThis.URL(target).hostname); } catch { return true; }
}
/** --school-years(sci): 옮길 입시 학년도(지난 학년도 범위). "2026,2027" 또는 "2026-2027". 프로그램이 정하지 않는다 — 넣기는 이것이 꼭 있어야 함 */
export function schoolYearsOpt(v: string): number[] {
  const m = v.match(/^(20\d{2})-(20\d{2})$/);
  const ys = m ? Array.from({ length: Math.max(0, Number(m[2]) - Number(m[1]) + 1) }, (_, i) => Number(m[1]) + i) : v.split(",").map((x) => Number(x.trim()));
  if (!ys.length || ys.length > 20 || ys.some((y) => !Number.isInteger(y) || y < 2000 || y > 2100)) throw new Error("--school-years 는 2026,2027 또는 2026-2027 모양이어야 합니다(학년도 2000~2100, 20개까지).");
  return [...new Set(ys)].sort();
}

/** 확인 글자가 있는 작업(job.liveConfirm)은 실서버로 보이는 곳에 넣기·되돌리기를 할 때 --live-ok=<글자> 가 같아야 한다. 접속하기 전에 본다 */
export function assertLiveOk(job: Job, target: string, args: string[]): void {
  if (!job.liveConfirm || !looksLive(target)) return;
  const got = args.find((a) => a.startsWith("--live-ok="))?.slice(10);
  if (got !== job.liveConfirm) throw new Error(`넣는 곳이 실서버로 보입니다. 작업 ${job.id} 은(는) 시험 DB 용이라, 실제로 넣거나 되돌리려면 원장님 승인 뒤 --live-ok=<확인 글자> 를 함께 넘기세요(확인 글자는 jobs/${job.id}.ts). 아무것도 하지 않았습니다.`);
}

/** --statement-timeout=<분>: 1~240 정수. 없으면 기본(STATEMENT_TIMEOUT_MIN) */
export function timeoutOpt(args: string[]): number {
  const v = args.find((a) => a.startsWith("--statement-timeout="))?.slice(20);
  if (v === undefined) return STATEMENT_TIMEOUT_MIN;
  const n = Number(v);
  if (!/^\d{1,3}$/.test(v) || n < 1 || n > 240) throw new Error("--statement-timeout 은 분 단위 정수(1~240)여야 합니다.");
  return n;
}
/** 명령 줄 옵션 → 작업 옵션 */
async function optsOf(args: string[], id: string): Promise<Record<string, unknown>> {
  const val = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const o: Record<string, unknown> = {};
  const ns = val("new-students");
  // 숫자 = 학년도(mock_exams), 글자 = 작업공간(naesin_results: weiz·yonsei·none)
  if (ns !== undefined) o.new_students = newStudentsOpt(id, ns);
  if (args.includes("--allow-shrink")) o.allow_shrink = true;
  const d = val("decide");
  if (d) o.decide = JSON.parse(await Deno.readTextFile(d)).decide ?? [];
  const y = val("years");
  if (y !== undefined) {
    if (id !== "record") throw new Error(`작업 ${id} 에는 --years 옵션이 없습니다.`);
    o.years = yearsOpt(JSON.parse(await Deno.readTextFile(y)));
  }
  const sy = val("school-years");
  if (sy !== undefined) {
    if (id !== "sci" && id !== "ysie") throw new Error(`작업 ${id} 에는 --school-years 옵션이 없습니다.`);
    o.school_years = schoolYearsOpt(sy);
  }
  const gf = val("gifted");
  if (gf !== undefined) {
    if (id !== "sci") throw new Error(`작업 ${id} 에는 --gifted 옵션이 없습니다.`);
    if (gf !== "skip" && gf !== "column") throw new Error("--gifted 는 skip 또는 column 이어야 합니다.");
    o.gifted = gf;
  }
  const sc = val("same-center");
  if (sc !== undefined) {
    if (id !== "record" && id !== "sci" && id !== "ysie") throw new Error(`작업 ${id} 에는 --same-center 옵션이 없습니다.`);
    if (sc !== "link" && sc !== "stop") throw new Error("--same-center 는 link 또는 stop 이어야 합니다.");
    o.same_center = sc;
  }
  if (args.includes("--fill-school")) {
    if (id !== "record" && id !== "sci" && id !== "ysie") throw new Error(`작업 ${id} 에는 --fill-school 옵션이 없습니다.`);
    if (o.same_center !== "link") throw new Error("--fill-school 은 --same-center=link 와 함께 씁니다(학교로 잇지 못한 학생만 채움).");
    o.fill_school = true;
  }
  return o;
}

async function main(args: string[]) {
  const [cmd, id] = args.filter((a) => !a.startsWith("--"));
  const apply = args.includes("--apply");
  const tmin = timeoutOpt(args); // 틀리면 접속하기 전에 멈춤
  if (cmd === "list") {
    for (const j of JOBS) console.log(`${j.id}\t${j.source} → ${j.target}`);
  } else if (cmd === "extract-sql") {
    console.log(find(id).extract.trim() + ";");
  } else if (cmd === "target-sql" || cmd === "plan-sql") {
    console.log("SQL 편집기로 옛 자료를 보내는 길은 없앴습니다(자료가 SQL 글자로 DB 로그에 남음, 51번 17-10). plan · run 을 쓰세요.");
    Deno.exit(1);
  } else if (cmd === "undo-sql") {
    // 찍기만 하고 DB 에 붙지 않지만, --apply 판(commit)은 어디에 붙여 쓸지 모르므로 실서버와 같이 확인 글자를 받는다(PR #60 검수 알림)
    if (apply) assertLiveOk(find(id), "cli:unknown", args);
    console.log(undoScript(find(id), { apply }));
  } else if (cmd === "undo") {
    const tRaw = await targetRaw(args);
    if (apply) assertLiveOk(find(id), tRaw, args); // 접속하기 전에
    console.log(apply ? "되돌리기(commit):" : "되돌리기 시험 실행(rollback, 바뀌는 것 없음):", JSON.stringify(await undo(find(id), await resolveTarget(tRaw), apply, undefined, tmin), null, 1));
  } else if (cmd === "plan" || cmd === "run") {
    const job = find(id);
    const opts = await optsOf(args, id); // 옵션이 틀리면 접속하기 전에 멈춤
    const s = await sourceOf(args), tRaw = await targetRaw(args);
    assertDifferent(s, tRaw); // CLI·접속 전에
    if (cmd === "run" && apply) assertLiveOk(job, tRaw, args);
    const data = await extract(job, s);
    const t = await resolveTarget(tRaw); // 임시 로그인 역할은 5분 — 원본을 다 읽은 뒤에 받는다
    console.log(`원본 ${data.rows.length}줄, 대조값 ${JSON.stringify(data.check)}, 옵션 ${JSON.stringify(optSummary(opts))}`);
    if (cmd === "plan") {
      const p = await preview(job, t, data, opts, undefined, tmin) as Record<string, unknown>;
      const review = p?.review;
      const file = args.find((a) => a.startsWith("--review="))?.slice(9);
      if (file && review) {
        await Deno.writeTextFile(file, JSON.stringify({ made: new Date().toISOString(), how: p.review_how, review }, null, 1));
        console.log(`확인 목록(번호만) ${Array.isArray(review) ? review.length : 0}건 → ${file}`);
      }
      delete p.review;
      console.log("미리 보기(쓰지 않음):", JSON.stringify(p, null, 1));
    } else {
      const r = await load(job, t, data, { apply, runBy: "run.ts", opts, timeoutMin: tmin });
      console.log(`${apply ? "반영" : "시험 실행(되돌림)"} 완료:`, JSON.stringify(r));
    }
  } else {
    console.log("사용법은 파일 맨 위 주석을 보세요.");
    Deno.exit(1);
  }
}

/** 오류는 비밀값을 가리고 메시지만(스택 없이, 검수 M-1). 연결이 끊기면 알아볼 수 있게. */
const DROPPED = /CONNECTION_(CLOSED|ENDED|DESTROYED)|ECONNRESET|EPIPE|terminating connection|server closed the connection|57P01/i;
const DROP_MSG = "DB 연결이 끊겨 끝나지 못했습니다. 한 트랜잭션이라 아무것도 넣지 않았습니다(되돌려짐). 잠시 뒤 미리 보기부터 다시 하세요.";
export function explain(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  const code = String((e as { code?: string })?.code ?? "");
  return DROPPED.test(raw) || DROPPED.test(code) ? DROP_MSG : mask(raw);
}
if (import.meta.main) {
  let done = false;
  // 연결이 끊겨 응답이 오지 않으면 Deno 가 'Top-level await promise never resolved' 로 끝난다 — 그 전에 알아볼 수 있는 말로
  globalThis.addEventListener("beforeunload", () => { if (!done) { console.error("멈춤:", DROP_MSG); Deno.exit(1); } });
  try {
    await Promise.race([main(Deno.args), connectionDropped]);
    done = true;
  } catch (e) {
    done = true;
    console.error("멈춤:", explain(e));
    Deno.exit(1);
  }
}
