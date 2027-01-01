// 저장소 CLI 길(tools/migrate/storage_cli.ts) 시험 도구: 가짜 supabase CLI(fake_supabase_cli.mjs, FAKE_STORE=1)가 쓸 옛 저장소·W-HUB 저장소 두 곳을
//   시험 DB 의 스키마 fs_<ref> 로 만들고, 가짜 CLI 로 접속할 임시 로그인 역할과 환경 변수를 준비한다. 가상 자료만. 끝나면 close() 로 지운다.
import type postgres from "postgres";

export const REF = "abcdefghijklmnopqrst"; // 시험용 W-HUB(가짜 CLI 에서만 허용)
export const SRC = "srcsrcsrcsrcsrcsrcsr"; // 시험용 옛 사이트
export const PROD_OK = [`--confirm-prod=${REF}`, "--approval=시험-승인"];

export async function storeKit(sql: postgres.Sql, url: string) {
  const u = new globalThis.URL(url), pass = "pw-" + crypto.randomUUID(), log = await Deno.makeTempFile({ prefix: "whub-fake-store-" });
  const drop = async () => {
    for (const r of [REF, SRC]) await sql.unsafe(`drop schema if exists "fs_${r}" cascade`);
    await sql.unsafe("drop role if exists cli_login_postgres");
  };
  await drop();
  await sql.unsafe(`create role cli_login_postgres login password '${pass}' valid until '${new Date(Date.now() + 30 * 60_000).toISOString()}'; grant postgres to cli_login_postgres`);
  for (const r of [REF, SRC]) {
    await sql.unsafe(`create schema "fs_${r}";
      create table "fs_${r}".buckets (id text primary key, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table "fs_${r}".objects (bucket_id text, name text, metadata jsonb, bytes bytea, primary key (bucket_id, name))`);
  }
  const env: Record<string, string> = {
    WHUB_SUPABASE_CLI: new globalThis.URL("fake_supabase_cli.mjs", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"), WHUB_TEST_TARGET_REF: REF,
    FAKE_STORE: "1", FAKE_SRC_URL: url, FAKE_CLI_LOG: log,
    FAKE_PG_HOST: u.hostname, FAKE_PG_PORT: u.port || "5432", FAKE_PG_DB: u.pathname.slice(1), FAKE_PG_USER: "cli_login_postgres", FAKE_PG_PASSWORD: pass,
  };
  const t = (r: string) => sql(`fs_${r}`);
  return {
    env, pass,
    /** 저장소에 바로 넣기(시험 준비) */
    put: async (r: string, bucket: string, path: string, bytes: Uint8Array) => {
      await sql`insert into ${t(r)}.objects values (${bucket}, ${path}, ${sql.json({ size: bytes.length })}, ${bytes}) on conflict (bucket_id, name) do update set metadata = excluded.metadata, bytes = excluded.bytes`;
    },
    /** 저장소 파일 전부('<저장소>/<위치>' → 내용) */
    files: async (r: string) => new Map((await sql`select bucket_id || '/' || name as k, bytes from ${t(r)}.objects order by 1`).map((x) => [x.k as string, new Uint8Array(x.bytes)])),
    drop: async (r: string, bucket: string, path: string) => { await sql`delete from ${t(r)}.objects where bucket_id = ${bucket} and name = ${path}`; },
    bucket: async (r: string, id: string) => (await sql`select * from ${t(r)}.buckets where id = ${id}`)[0],
    setPublic: async (r: string, id: string, v: boolean) => { await sql`update ${t(r)}.buckets set public = ${v} where id = ${id}`; },
    /** 가짜 CLI 가 받은 명령들 */
    calls: () => Deno.readTextFileSync(log).split("\n").filter(Boolean),
    close: async () => { await drop(); await Deno.remove(log); },
  };
}
/** 임시 폴더에 남은 저장소 폴더 수(whub-store-…) */
export const leftTemp = () => [...Deno.readDirSync(Deno.env.get("TEMP") ?? Deno.env.get("TMPDIR") ?? "/tmp")].filter((x) => x.name.startsWith("whub-store-")).length;
