// 온라인 진단 미디어 올리기 — 실제 시험 DB + 가짜 저장소(tests/server/fake_storage.ts)로 명령 줄 끝까지. 가상 자료만.
//   WHUB_TEST_SLOT=1 bash -c 'source tests/local/slot.sh && bash tests/local/db_reset.sh' && cd tests/migrate && WHUB_TEST_SLOT=1 deno test -A diag_media_db_test.ts
// ① diag_media_cli run --apply → DB·저장소 양쪽에 짝 표시 · 다시 돌리면 같음(이어 올림)
// ② diag.ts run --apply 가 실제로 넣음: 같은 내용 두 파일(드라이브 ID 없음)은 한 줄 — bank.media.storage_path 하나뿐에 걸리지 않음 ·
//    이름은 .png 인데 속은 JPEG 인 로고는 brand/logo.jpg · image/jpeg 로 DB 줄도 그 경로
// ③ 짝 표시가 다르면 diag.ts run --apply · 미디어 undo 모두 아무것도 하지 않고 멈춤 · 저장소만 처음인 다른 DB 로 run --apply 도 멈춤
// ④ diag.ts undo --apply → 미디어 undo(시험: 지울 수 먼저, 받은 폴더에 없는 내용은 남김) → undo --apply(잠금 안에서) → 빈 DB
// 끝나면 옮긴 줄·짝 표시를 지워 빈 DB 로 돌려 둔다. 임시 폴더도 지운다.
import "../local/guard_first.ts"; // 맨 앞: 시험 DB 지킴이
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import postgres from "postgres";
import { FAKE_KEY, serveStorage } from "../server/fake_storage.ts";
import { fakeMediaRoot, fakeSource, magic } from "./diag_kit.ts";
import { PAIR_JOB } from "../../tools/migrate/diag_media_db.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
const T = { sanitizeResources: false, sanitizeOps: false };
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const port = () => { const l = Deno.listen({ port: 0 }); const p = (l.addr as Deno.NetAddr).port; l.close(); return p; };
const count = async (q: string) => Number((await sql.unsafe(q))[0].n);
const tool = (f: string) => new globalThis.URL(`../../tools/migrate/${f}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

Deno.test("미디어 올리기 → 짝 표시 → diag.ts 넣기(같은 내용 한 줄 · 실제 종류) → 짝 다름은 멈춤 → 되돌리기", T, async () => {
  strictEqual(await count("select count(*) as n from bank.media"), 0, "빈 시험 DB 에서 시작");
  const src = fakeSource(1), enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
  const { files, manifest } = fakeMediaRoot(src);
  // 같은 내용 두 파일(짝표에 없음 → 드라이브 ID 없음)과, 이름은 .png 인데 속은 JPEG 인 로고
  const first = src.folders[0].folder, img = `R/${first}/이미지창고/가상_0.png`;
  files.set(`R/${first}/이미지창고/가상_0_사본.png`, files.get(img)!);
  const man = manifest.filter((m) => !(m.folder === first && m.name === "가상_0.png"));
  files.set("R/academy_logo.png", new Uint8Array([...magic("x.jpg"), ...new TextEncoder().encode("가상 로고 JPEG")]));
  for (const [list, dir] of [[src.folders, "R"], [src.backups, "R/백업"]] as const) {
    for (const f of list) { files.set(`${dir}/${f.folder}/통합DB_가상.json`, enc(f.bank)); files.set(`${dir}/${f.folder}/학생DB_가상.json`, enc(f.students)); }
  }
  files.set("S/설정.json", enc(src.settings));
  files.set("S/짝표.json", enc(man));
  const tmp = await Deno.makeTempDir({ prefix: "whub-diag-media-db-" });
  const S = serveStorage(port());
  const env = { TARGET_STORAGE_URL: S.url, TARGET_STORAGE_KEY: FAKE_KEY };
  const run = async (f: string, args: string[], withSrc = true) => {
    const o = await new Deno.Command(Deno.execPath(), {
      args: ["run", "-A", tool(f), ...args, `--target=${URL}`, ...(withSrc ? [`--source=${tmp}/R`, `--settings=${tmp}/S/설정.json`, `--manifest=${tmp}/S/짝표.json`] : [`--source=${tmp}/R`])],
      env, clearEnv: false,
    }).output();
    const out = new TextDecoder().decode(o.stdout) + new TextDecoder().decode(o.stderr);
    ok(!out.includes(FAKE_KEY), "출력에 서비스 키");
    ok(!out.includes("가상_"), `출력에 파일 이름: ${out.slice(0, 400)}`);
    return { code: o.code, out };
  };
  const pairDb = async () => (await sql`select fp from core.migration_rows where job = ${PAIR_JOB} and key = 'pair'`)[0]?.fp ?? null;
  const pairSt = () => [...S.files.keys()].filter((k) => k.startsWith("bank-media/whub-pair/")).map((k) => k.slice("bank-media/whub-pair/".length, -4));
  try {
    for (const [p, b] of files) { const full = `${tmp}/${p}`; await Deno.mkdir(full.slice(0, full.lastIndexOf("/")), { recursive: true }); await Deno.writeFile(full, b); }
    // ① 올리기: 짝 표시가 양쪽에 같은 값으로
    const up = await run("diag_media_cli.ts", ["run", "--apply"]);
    eq(up.code, 0, up.out);
    ok(up.out.includes("짝 표시: DB·저장소 양쪽에 새로 남김"), up.out);
    ok(up.out.includes(`"확장자와_실제_종류가_달라_실제_종류로_올림": 1`), up.out);
    const fp = await pairDb();
    ok(/^[0-9a-f]{32}$/.test(String(fp)));
    eq(pairSt(), [fp]);
    ok(S.files.has("bank-media/brand/logo.jpg") && !S.files.has("bank-media/brand/logo.png"), "로고는 실제 종류 확장자로");
    const again = await run("diag_media_cli.ts", ["run", "--apply"]);
    eq(again.code, 0, again.out);
    ok(again.out.includes("짝 표시: DB·저장소가 같음(이어 올림)") && again.out.includes(`"올림": 0`), again.out);
    eq((await run("diag_media_cli.ts", ["compare"])).code, 0);
    // ② DB 줄 넣기: 같은 내용 두 파일은 한 줄, 로고 줄은 실제 종류의 경로·mime
    const ins = await run("diag.ts", ["run", "--apply"]);
    eq(ins.code, 0, ins.out);
    ok(ins.out.includes("모두 있음"), ins.out);
    const nId = await count("select count(*) as n from bank.media where kind <> 'brand' and legacy_drive_id is null");
    eq(nId, 1, "드라이브 ID 없는 같은 내용 두 파일 → 한 줄");
    eq(await count("select count(*) as n from bank.media") , await count("select count(distinct storage_path) as n from bank.media"));
    const logo = await sql`select storage_path, mime from bank.media where kind = 'brand' and file_name = 'academy_logo.png'`;
    eq([logo[0].storage_path, logo[0].mime], ["brand/logo.jpg", "image/jpeg"]);
    eq((await run("diag.ts", ["compare"])).code, 0);
    // ③ 짝 표시가 다르면: 넣기·지우기 모두 멈춤(DB 에 다른 값)
    await sql`update core.migration_rows set fp = ${"f".repeat(32)} where job = ${PAIR_JOB} and key = 'pair'`;
    const bad1 = await run("diag.ts", ["run", "--apply"]);
    eq(bad1.code, 1, bad1.out);
    ok(bad1.out.includes("짝 표시가 다릅니다"), bad1.out);
    const bad2 = await run("diag_media_cli.ts", ["undo", "--apply"], false);
    eq(bad2.code, 1, bad2.out);
    ok(bad2.out.includes("짝 표시가 다릅니다"), bad2.out);
    // DB 쪽 표시가 없고 저장소에만 있음(다른 DB 와 짝지은 저장소) + 이미 옮긴 파일 있음 → run --apply 도 멈춤
    await sql`delete from core.migration_rows where job = ${PAIR_JOB}`;
    const bad3 = await run("diag_media_cli.ts", ["run", "--apply"]);
    eq(bad3.code, 1, bad3.out);
    ok(bad3.out.includes("짝 표시가 다릅니다"), bad3.out);
    await sql`insert into core.migration_rows (job, key, fp) values (${PAIR_JOB}, 'pair', ${fp})`;
    const n = [...S.files.keys()].filter((k) => !k.startsWith("bank-media/whub-pair/")).length;
    eq(S.files.size, n + 1, "멈춘 동안 저장소는 그대로");
    // ④ DB 줄 되돌리기 → 미디어 되돌리기(시험: 지울 수 먼저 · 받은 폴더에 없는 내용은 남김) → 실제
    eq((await run("diag.ts", ["undo", "--apply"], false)).code, 0);
    eq(await count("select count(*) as n from bank.media"), 0);
    eq(await count("select count(*) as n from bank.papers"), 0);
    eq(await count("select count(*) as n from core.migration_rows where job like 'diag\\_%'"), 0, "DB 쪽 옮긴 줄 장부 0(짝 표시는 남음)");
    S.files.set("bank-media/cat_9/img/n-0000000000000000.png", new Uint8Array([...magic("a.png"), 1, 2, 3]));
    const u0 = await run("diag_media_cli.ts", ["undo"], false);
    eq(u0.code, 0, u0.out);
    ok(u0.out.includes(`지울 파일 ${n}개`) && u0.out.includes(`"kept_no_local": 1`) && u0.out.includes(`"would_remove": ${n}`), u0.out);
    eq(S.files.size, n + 2, "시험은 지우지 않음");
    const u1 = await run("diag_media_cli.ts", ["undo", "--apply"], false);
    eq(u1.code, 0, u1.out);
    ok(u1.out.includes(`"removed": ${n}`) && u1.out.includes(`"kept_now_in_use": 0`), u1.out);
    eq([...S.files.keys()].sort(), ["bank-media/cat_9/img/n-0000000000000000.png", `bank-media/whub-pair/${fp}.png`].sort(), "받은 폴더에 없는 것·짝 표시만 남음");
  } finally {
    await S.close();
    await Deno.remove(tmp, { recursive: true });
    // 빈 DB 로: 옮긴 줄(diag_*)·짝 표시. 표마다 가상 자료만 있는 시험 DB(guard_first 가 확인)
    await sql`delete from core.migration_rows where job = ${PAIR_JOB}`;
    await sql.end();
  }
});
