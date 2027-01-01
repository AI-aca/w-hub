#!/usr/bin/env node
// 시험용 가짜 supabase CLI(실서버에 닿지 않음). tools/migrate/conn.ts 가 WHUB_SUPABASE_CLI 로 이것을 부른다.
//   db dump --dry-run --remote=<ref>               → 진짜 CLI 처럼 PG* 변수가 든 스크립트를 표준 출력에(FAKE_PG_HOST·FAKE_PG_PORT·FAKE_PG_DB·FAKE_PG_PASSWORD)
//   db query --read-only --remote=<ref> -o json -f <파일> → 로컬 DB(FAKE_SRC_URL)에서 읽기 전용으로 돌려 진짜 CLI 와 같은 JSON 모양으로
//   FAKE_STORE=1 이면 저장소도 흉내(storage cp · rm, seed buckets — store_kit.ts): 프로젝트마다 로컬 DB 의 스키마 "fs_<ref>" 의 objects(내용 포함)·buckets 를 쓰고,
//     질의 속 storage.objects·storage.buckets 도 그 스키마로 읽는다. 실제 CLI 3.4.0 과 맞춰 본 동작: 하나 올리기는 덮지 않음(409) · 'C:/…' 경로는 거절 · 받기는 새 파일에만 · 쓰기(cp 올리기 · rm · seed buckets)는 --yes 필요(묻지 못하는 실행이라 멈춤 — 12-25 실서버에서 본 글)
// 받은 인자를 FAKE_CLI_LOG 파일에 한 줄씩 남긴다(시험이 '어떤 명령을 불렀는지' 확인).
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import postgres from "postgres";

const args = process.argv.slice(2);
if (process.env.FAKE_CLI_LOG) appendFileSync(process.env.FAKE_CLI_LOG, args.join(" ") + "\n");
const store = process.env.FAKE_STORE === "1";
const ref = (args.find((a) => a.startsWith("--remote=")) ?? "").slice(9);
if (args[0] === "db" && args[1] === "dump" && args.includes("--dry-run") && process.env.FAKE_FAIL_LEAK) {
  // 실패하면서 표준 오류에 접속 주소·비밀번호를 내는 CLI 흉내(검수 M-1)
  const pw = process.env.FAKE_PG_PASSWORD ?? "";
  process.stderr.write(`Target: project ${ref}
Initialising login role...
failed to connect to postgresql://cli_login_postgres.${ref}:${pw}@aws-0.pooler.example.com:5432/postgres
hint: password ${pw} PGPASSWORD=${pw} password=${pw}
`);
  process.exitCode = 1;
} else if (args[0] === "db" && args[1] === "dump" && args.includes("--dry-run")) {
  process.stderr.write(`Target: project ${ref}\nInitialising login role...\nDRY RUN: *only* printing the pg_dump script to console.\n`);
  process.stdout.write(`#!/usr/bin/env bash\nset -euo pipefail\n\nexport PGHOST="${process.env.FAKE_PG_HOST ?? "localhost"}"\nexport PGPORT="${process.env.FAKE_PG_PORT ?? "5433"}"\n` +
    `export PGUSER="${process.env.FAKE_PG_USER ?? `cli_login_postgres.${ref}`}"\nexport PGPASSWORD="${process.env.FAKE_PG_PASSWORD ?? ""}"\nexport PGDATABASE="${process.env.FAKE_PG_DB ?? "postgres"}"\n\npg_dump --schema-only\n`);
} else if (args[0] === "db" && args[1] === "query" && args.includes("--read-only")) {
  const file = args[args.indexOf("-f") + 1];
  const sql = postgres(process.env.FAKE_SRC_URL, { prepare: false, max: 1, onnotice: () => {} });
  try {
    const rows = await sql.begin(async (tx) => { await tx`set transaction read only`; return await tx.unsafe(readFileSync(file, "utf8").replace(/\bstorage\.(objects|buckets)\b/g, (m, t) => (store ? `"fs_${ref}".${t}` : m))); });
    process.stderr.write(`Target: project ${ref}\n`);
    process.stdout.write(JSON.stringify({ boundary: "b", rows: [...rows], warning: "시험용" }, null, 2));
  } catch (e) {
    process.stderr.write(`ERROR: ${e.message}\n`);
    process.exitCode = 1;
  } finally {
    await sql.end();
  }
} else if (store && (args[0] === "storage" || (args[0] === "seed" && args[1] === "buckets"))) {
  const sql = postgres(process.env.FAKE_SRC_URL, { prepare: false, max: 1, onnotice: () => {} }), t = sql(`fs_${ref}`);
  const done = (o) => process.stdout.write(JSON.stringify({ ...o, message: "", target: { kind: "remote" } }) + "\n");
  const die = (message) => { process.stdout.write(JSON.stringify({ _tag: "Error", error: { code: "Fake", message } }) + "\n"); process.exitCode = 1; };
  const pos = args.slice(2).filter((a) => !a.startsWith("-")), ss = (u) => { const p = decodeURIComponent(u.slice("ss:///".length)), i = p.indexOf("/"); return [p.slice(0, i), p.slice(i + 1)]; };
  process.stderr.write(`Target: project ${ref}\n`);
  try {
    if (process.env.FAKE_STORE_LEAK) die(`Error status 500: apikey ${process.env.FAKE_STORE_LEAK} ${args.join(" ")}`); // 키·경로를 흘리며 실패하는 CLI 흉내
    else if (!args.includes("--experimental") || args.includes("-r") || args.includes("--recursive")) die("Unsupported flags");
    else if ((args[0] === "seed" || args[1] === "rm" || pos[1]?.startsWith("ss:///")) && !args.includes("--yes")) {
      die(`Confirmation required: ${args[0] === "seed" ? "Seed buckets" : args[1] === "rm" ? "Delete objects" : `Upload ${pos[0]} to ${pos[1]}`} (target: project ${ref}). This run can't ask because it is running in agent mode. Nothing was changed.`);
    } else if (args[0] === "seed") {
      const toml = readFileSync("supabase/config.toml", "utf8"), id = toml.match(/\[storage\.buckets\.([\w-]+)\]/)[1], one = toml.slice(toml.indexOf(`[storage.buckets.${id}]`));
      const had = (await sql`select 1 from ${t}.buckets where id = ${id}`).length; // 3.4.0: 이미 있으면 --yes 일 때 설정을 덮음(Updating Storage bucket)
      await sql`insert into ${t}.buckets values (${id}, ${/public = true/.test(one)}, ${Number(one.match(/file_size_limit = "(\d+)MiB"/)[1]) * 1024 * 1024}, ${JSON.parse(one.match(/allowed_mime_types = (\[.*\])/)[1])})
        on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types`;
      done(had ? { buckets_updated: [id] } : { buckets_created: [id] });
    } else if (args[1] === "rm") {
      const deleted = [];
      for (const [b, p] of pos.map(ss)) deleted.push(...(await sql`delete from ${t}.objects where bucket_id = ${b} and name = ${p} returning name`).map((r) => r.name));
      done({ deleted });
    } else if (args[1] === "cp" && pos.length === 2 && pos.filter((p) => p.startsWith("ss:///")).length === 1 && !pos.some((p) => /^[A-Za-z]:/.test(p))) {
      const up = pos[1].startsWith("ss:///"), [b, p] = ss(pos[up ? 1 : 0]);
      if (up) {
        const bytes = readFileSync(pos[0]), mime = (args.find((a) => a.startsWith("--content-type=")) ?? "").slice(15), [k] = await sql`select * from ${t}.buckets where id = ${b}`;
        if (!k) die('Error status 400: {"error":"Bucket not found"}');
        else if (bytes.length > Number(k.file_size_limit) || !k.allowed_mime_types.includes(mime)) die('Error status 400: {"error":"invalid"}');
        else if ((await sql`select 1 from ${t}.objects where bucket_id = ${b} and name = ${p}`).length) die('Error status 400: {"statusCode":"409","error":"Duplicate","message":"The resource already exists"}');
        else { await sql`insert into ${t}.objects values (${b}, ${p}, ${sql.json({ size: bytes.length, mimetype: mime })}, ${bytes})`; done({ uploaded: [{ from: pos[0], to: `/${b}/${p}` }], downloaded: [] }); }
      } else {
        const [o] = await sql`select bytes from ${t}.objects where bucket_id = ${b} and name = ${p}`;
        if (!o?.bytes) die('Error status 400: {"statusCode":"404","error":"not_found","message":"Object not found"}');
        else { writeFileSync(pos[1], o.bytes, { flag: "wx" }); done({ uploaded: [], downloaded: [{ from: `/${b}/${p}`, to: pos[1] }] }); }
      }
    } else die("Unsupported operation");
  } catch (e) { die(e.message); } finally { await sql.end(); }
} else {
  process.stderr.write(`가짜 CLI 가 모르는 명령: ${args.join(" ")}\n`);
  process.exitCode = 2;
}
