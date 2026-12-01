// 접속 주소 없이 실서버에 닿는 길(로그인된 supabase CLI 를 빌림). 비밀번호·자료는 이 프로세스 메모리에만 있다.
//   원본(옛 DB, 읽기만): `supabase db query --read-only --remote=<ref> -o json -f <extract.sql>` 의 출력(표준 출력)을 메모리로 받는다.
//     → 옛 DB 에 역할을 만들거나 비밀번호를 바꾸지 않는다(관리 API 의 읽기 전용 질의). 파일에는 자료 없는 SQL 만 잠깐 둔다.
//   대상(W-HUB): `supabase db dump --dry-run --remote=<ref>` 가 만드는 임시 로그인 역할(cli_login_postgres, 5분 뒤 만료,
//     postgres 의 구성원)의 접속 값(PGHOST·PGPORT·PGUSER·PGPASSWORD)을 표준 출력에서 메모리로 받아 Session pooler 로 접속하고
//     `set session role postgres` 를 한다(CLI 의 db push·dump 와 같은 방식). 덤프는 실행하지 않는다(--dry-run).
//   출력·파일·셸 기록에는 비밀번호가 나가지 않는다. 실행할 때마다 새 임시 역할을 받는다(만료 5분 — 한 명령은 수 초).
// CLI 는 WHUB_SUPABASE_CLI(시험용 가짜 CLI) 가 있으면 그것을, 없으면 `npx --yes supabase@3.4.0` 을 쓴다.
import type postgres from "postgres";

const decoder = new TextDecoder();

async function cli(args: string[]): Promise<{ out: string; err: string; code: number }> {
  const fake = Deno.env.get("WHUB_SUPABASE_CLI");
  const [cmd, pre] = fake ? ["node", [fake]]
    : Deno.build.os === "windows" ? ["cmd", ["/c", "npx", "--yes", "supabase@3.4.0"]] : ["npx", ["--yes", "supabase@3.4.0"]];
  const r = await new Deno.Command(cmd, { args: [...pre, ...args], stdout: "piped", stderr: "piped", stdin: "null" }).output();
  return { out: decoder.decode(r.stdout), err: decoder.decode(r.stderr), code: r.code };
}
/** CLI 오류 글자 — 비밀번호가 섞일 수 없는 표준 오류의 앞 몇 줄만 */
const errHead = (e: string) => e.split("\n").filter((l) => l.trim() && !/PGPASSWORD|password=/i.test(l)).slice(0, 4).join(" / ");

export interface PgTarget { host: string; port: number; user: string; password: string; database: string; role: string; ref: string }

/** W-HUB 임시 로그인 역할. 비밀번호는 돌려주는 값에만 있다(출력하지 않음). */
export async function cliLogin(ref: string): Promise<PgTarget> {
  if (!/^[a-z0-9]{20}$/.test(ref)) throw new Error("프로젝트 번호(ref) 모양이 아닙니다.");
  const r = await cli(["db", "dump", "--dry-run", `--remote=${ref}`]);
  const get = (k: string) => r.out.match(new RegExp(`^(?:export\\s+)?${k}="?([^"\\r\\n]*)"?`, "m"))?.[1] ?? "";
  const t = { host: get("PGHOST"), port: Number(get("PGPORT") || 5432), user: get("PGUSER"), password: get("PGPASSWORD"), database: get("PGDATABASE") || "postgres", role: "postgres", ref };
  if (r.code !== 0 || !t.host || !t.user || !t.password) throw new Error(`supabase CLI 로 임시 로그인 역할을 받지 못했습니다(종료 ${r.code}): ${errHead(r.err)} — 'npx supabase@3.4.0 login' 이 되어 있는지 확인하세요.`);
  return t;
}

/** postgres.js 접속 설정: 주소 글자 또는 임시 로그인 역할. 역할이면 접속 직후 set session role 을 한다(prepare:false·max 1 — 한 연결만 쓴다). */
export function pgOptions(t: string | PgTarget, onQuery?: (q: string, p: unknown[]) => void): [string | undefined, postgres.Options<Record<string, postgres.PostgresType>>] {
  const base = { prepare: false, max: 1, onnotice: () => {}, ...(onQuery ? { debug: (_c: number, q: string, p: unknown[]) => onQuery(q, p) } : {}) };
  if (typeof t === "string") return [t, base];
  return [undefined, { ...base, host: t.host, port: t.port, user: t.user, password: t.password, database: t.database,
    ssl: t.host === "localhost" || t.host === "127.0.0.1" ? false : "require",
    connection: { application_name: "whub-migrate" } }];
}

/** 옛 DB 에서 SQL 하나를 읽기 전용으로(관리 API). 결과 첫 줄의 열들을 돌려준다. 자료는 메모리로만 받는다. */
export async function cliReadOnlyQuery(ref: string, sqlText: string): Promise<Record<string, unknown>> {
  if (!/^[a-z0-9]{20}$/.test(ref)) throw new Error("프로젝트 번호(ref) 모양이 아닙니다.");
  const dir = await Deno.makeTempDir({ prefix: "whub-sql-" });
  const file = `${dir}/extract.sql`;
  try {
    await Deno.writeTextFile(file, sqlText); // 자료 없는 SQL 만
    const r = await cli(["db", "query", "--read-only", `--remote=${ref}`, "-o", "json", "-f", file]);
    if (r.code !== 0) throw new Error(`supabase CLI 읽기 전용 질의가 실패했습니다(종료 ${r.code}): ${errHead(r.err)}`);
    const i = r.out.indexOf("{");
    const j = JSON.parse(r.out.slice(i)) as { rows?: Record<string, unknown>[] };
    if (!j.rows?.length) throw new Error("supabase CLI 결과에 줄이 없습니다.");
    return j.rows[0];
  } finally {
    await Deno.remove(dir, { recursive: true }).catch(() => {});
  }
}
