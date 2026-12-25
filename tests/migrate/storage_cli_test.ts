// 저장소 CLI 길(tools/migrate/storage_cli.ts, --storage=cli) 시험 — 시험 DB + 가짜 supabase CLI(store_kit.ts). 가상 자료만, 실서버에 닿지 않음.
//   ① 받기·크기·목록·올리기·지우기·저장소 만들기가 storage_rest.ts 와 같은 결과 · 덮지 않음 · 옛 사이트에는 쓰지 않음(CLI 를 부르기 전에 멈춤)
//   ② CLI 가 키·경로를 흘리며 실패해도 오류 글에 남지 않음 · 임시 폴더를 남기지 않음
//   ③ 온라인 진단 그림·듣기 명령 줄: 승인 표시가 하나라도 없으면 CLI 를 부르기 전에 멈춤 → 올리기 → 대조 → DB 넣기 → 되돌리기
// 입시 PDF 명령 줄(record_files_copy.ts --storage=cli)은 record_test.ts.
//   cd tests/migrate && WHUB_TEST_SLOT=1 deno test -A storage_cli_test.ts
import "../local/guard_first.ts"; // 맨 앞: 시험 DB 지킴이
import { deepStrictEqual, ok, rejects, throws } from "node:assert";
import postgres from "postgres";
import { fakeMediaRoot, fakeSource } from "./diag_kit.ts";
import { leftTemp, PROD_OK, REF, SRC, storeKit } from "./store_kit.ts";
import { PAIR_JOB } from "../../tools/migrate/diag_media_db.ts";
import { LIVE_OK } from "../../tools/migrate/diag_source.ts";
import { copyFiles } from "../../tools/migrate/record_files_copy.ts";
import { RECORD_BUCKET } from "../../supabase/functions/api/lib/admission_scope.ts";
import { approveStore, cliMakeBucket, cliStore, cliWidenBucket, wantsCli } from "../../tools/migrate/storage_cli.ts";
import { bucketInfo, ensurePrivate, getFile, listAll, listLevel, putFile, removeFiles, sizeOf } from "../../tools/migrate/storage_rest.ts";
import { MEDIA_BUCKET } from "../../supabase/functions/api/lib/bank_media_rules.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const bytes = (s: string) => new TextEncoder().encode(s);
const count = async (q: string) => Number((await sql.unsafe(q))[0].n);

Deno.test("저장소 CLI 길: 받기·올리기·지우기 · 승인 없이는 멈춤 · 키가 나오지 않음", { sanitizeResources: false, sanitizeOps: false }, async (t) => {
  const K = await storeKit(sql, URL), t0 = leftTemp();
  for (const [k, v] of Object.entries(K.env)) Deno.env.set(k, v);
  const tmp = await Deno.makeTempDir({ prefix: "whub-clitest-" });
  const B = { id: "gasang", maxBytes: 1024 * 1024, mime: ["application/pdf", "image/png"] };
  try {
    await t.step("① 저장소가 없음 → 비공개로 만들기 → 올리기 → 받기 → 목록 → 지우기", async () => {
      const s = cliStore(`cli:${REF}`, "target");
      eq([s.key, s.url], ["", `cli:${REF}`], "키를 들고 있지 않음");
      eq([(await bucketInfo(s, B.id)).status, await getFile(s, B.id, "a.pdf"), await listAll(s, B.id)], [404, null, []]);
      approveStore(s, "시험", PROD_OK);
      await ensurePrivate(s, B);
      const b = await K.bucket(REF, B.id);
      eq([b.public, Number(b.file_size_limit), b.allowed_mime_types], [false, B.maxBytes, B.mime], "비공개 · 크기 한도 · 종류까지 서버 규칙대로");
      const odd = "가상 폴더/a (1)'&.pdf"; // 빈칸·괄호·한글·명령 줄에서 뜻이 있는 글자
      await putFile(s, B.id, "1/a.pdf", bytes("%PDF-1"));
      await putFile(s, B.id, odd, bytes("%PDF-22"));
      await putFile(s, B.id, "b.png", bytes("png"), "image/png");
      eq([...(await K.files(REF)).keys()].sort(), ["gasang/1/a.pdf", "gasang/b.png", `gasang/${odd}`].sort());
      // 새로 연 저장소로 다시 봄(적어 둔 목록이 아니라 실제)
      const s2 = cliStore(`cli:${REF}`, "target");
      approveStore(s2, "시험", PROD_OK);
      eq(new TextDecoder().decode((await getFile(s2, B.id, odd))!), "%PDF-22");
      eq([await sizeOf(s2, B.id, "1/a.pdf"), await sizeOf(s2, B.id, "없음.pdf")], [6, null]);
      eq((await listLevel(s2, B.id, "")).map((e) => [e.name, e.folder, e.size]).sort(), [["1", true, -1], ["b.png", false, 3], ["가상 폴더", true, -1]]);
      eq((await listAll(s2, B.id, "1")), ["1/a.pdf"]);
      // 덮지 않음: 목록에 있으면 부르지 않고, 목록을 읽은 뒤 생긴 파일이면 저장소가 거절
      await rejects(putFile(s2, B.id, "1/a.pdf", bytes("%PDF-다름")), /덮지 않음/);
      await K.put(REF, B.id, "late.pdf", bytes("먼저"));
      await rejects(putFile(s2, B.id, "late.pdf", bytes("%PDF-나중")), /already exists/);
      eq(new TextDecoder().decode((await K.files(REF)).get("gasang/late.pdf")), "먼저");
      // 주소를 깨는 글자는 다루지 않음(엉뚱한 파일을 건드리지 않게)
      for (const p of ["a%20.pdf", "a?b.pdf", "a#b.pdf", "../a.pdf", "/a.pdf", "a//b.pdf"]) await rejects(putFile(s2, B.id, p, bytes("x")), /다룰 수 없는/);
      eq(await removeFiles(s2, B.id, ["1/a.pdf", odd, "없음.pdf"]), 2, "정말 없어진 수");
      eq([await sizeOf(s2, B.id, "1/a.pdf"), (await K.files(REF)).size], [null, 2]);
      // 공개로 바뀌어 있으면 쓰지 않음
      await K.setPublic(REF, B.id, true);
      await rejects(ensurePrivate(s2, B), /공개로 되어 있어/);
      ok(!K.calls().some((c) => /--recursive| -r /.test(c)), "덮어쓰는 --recursive 는 쓰지 않음");
    });

    await t.step("① 승인(--confirm-prod · --approval)을 확인하지 않은 저장소에는 쓰지 않음 · CLI 를 부르기 전에 멈춤 · 확인(--yes)은 쓰기에만", async () => {
      const s = cliStore(`cli:${REF}`, "target"), n = K.calls().length, had = (await K.files(REF)).size;
      for (const args of [[], [PROD_OK[0]], [PROD_OK[1]], [PROD_OK[0], "--approval="], [PROD_OK[0], "--approval=<승인 근거>"], ["--confirm-prod=bwohwhsrwasaykydjhkh", PROD_OK[1]]]) {
        throws(() => approveStore(s, "시험", args), /실서버로 보입니다.*아무것도 하지 않았습니다/, args.join(" "));
        await rejects(putFile(s, B.id, "new.pdf", bytes("%PDF-1")), /승인.*아무것도 하지 않았습니다/);
        await rejects(removeFiles(s, B.id, ["late.pdf"]), /승인.*아무것도 하지 않았습니다/);
        await rejects(cliMakeBucket(s, { ...B, id: "gasang2" }), /승인.*아무것도 하지 않았습니다/);
      }
      eq([K.calls().length, (await K.files(REF)).size, await K.bucket(REF, "gasang2")], [n, had, undefined], "CLI 를 한 번도 부르지 않음");
      const src = cliStore(`cli:${SRC}`, "source");
      throws(() => approveStore(src, "시험", PROD_OK), /W-HUB.*만 됩니다/, "옛 사이트는 승인이 있어도 안 됨");
      // 쓰는 명령에는 모두 --yes, 읽는 명령(받기 · 질의)에는 하나도 없음
      const w = (c: string) => /^storage rm |^seed buckets /.test(c) || (/^storage cp /.test(c) && c.includes(" put.bin "));
      const all = K.calls();
      ok(all.filter(w).length > 3 && all.every((c) => w(c) === / --yes( |$)/.test(c)), all.filter((c) => w(c) !== / --yes( |$)/.test(c)).join("\n"));
    });

    await t.step("① 있는 저장소의 한도 넓히기: 18MB 통에 막힌 19MB 생기부가 넓힌 뒤 들어감 · 승인 없이는 안 됨 · 좁히지 않음 · 공개면 멈춤", async () => {
      const MB = 1024 * 1024, big = new Uint8Array(19 * MB).fill(32), R = RECORD_BUCKET, src = cliStore(`cli:${SRC}`, "source"), bare = cliStore(`cli:${REF}`, "target");
      big.set(bytes("%PDF-"));
      await K.put(SRC, "oldrec", "big.pdf", big);
      const dst = cliStore(`cli:${REF}`, "target");
      approveStore(dst, "시험", PROD_OK);
      await cliMakeBucket(dst, { ...R, maxBytes: 18 * MB });
      const pairs = [{ kind: "생기부", old_id: "gasang-1", from: ["oldrec", "big.pdf"] as [string, string], to: [R.id, "s/legacy.pdf"] as [string, string], size: big.length }];
      const a = await copyFiles(pairs, src, dst, true);
      eq([a.too_big, a.copied], [1, 0], "저장소 설정이 18MB 면 서버 규칙이 30MB 여도 건너뜀");
      await rejects(cliWidenBucket(bare, R), /승인.*아무것도 하지 않았습니다/);
      eq(Number((await K.bucket(REF, R.id)).file_size_limit), 18 * MB);
      eq(await cliWidenBucket(dst, R), [18 * MB, 30 * MB]);
      const now = await K.bucket(REF, R.id);
      eq([now.public, Number(now.file_size_limit), now.allowed_mime_types], [false, 30 * MB, R.mime]);
      const b = await copyFiles(pairs, src, dst, true);
      eq([b.too_big, b.copied, b.verified], [0, 1, 1]);
      eq([await cliWidenBucket(dst, R), await cliWidenBucket(dst, { ...R, maxBytes: 10 * MB })], [null, null], "이미 넓으면 그대로 · 좁히지 않음");
      eq(Number((await K.bucket(REF, R.id)).file_size_limit), 30 * MB);
      await K.setPublic(REF, R.id, true);
      await rejects(cliWidenBucket(dst, { ...R, maxBytes: 40 * MB }), /공개로 되어 있어/);
      await K.setPublic(REF, R.id, false);
      await rejects(cliWidenBucket(dst, { ...R, id: "nobucket" }), /없거나/);
      eq(await K.bucket(REF, "nobucket"), undefined, "없는 저장소를 만들지 않음");
      await K.drop(SRC, "oldrec", "big.pdf");
    });

    await t.step("① 옛 사이트 저장소는 받기만 · 진짜 옛 사이트 번호는 넣는 곳이 될 수 없음 · CLI 를 부르기 전에 멈춤", async () => {
      await K.put(SRC, "old", "x.pdf", bytes("%PDF-old"));
      const src = cliStore(`cli:${SRC}`, "source");
      eq(new TextDecoder().decode((await getFile(src, "old", "x.pdf"))!), "%PDF-old");
      const n = K.calls().length;
      await rejects(putFile(src, "old", "y.pdf", bytes("x")), /W-HUB.*만 됩니다/);
      await rejects(removeFiles(src, "old", ["x.pdf"]), /W-HUB.*만 됩니다/);
      for (const old of ["xphtctpbysbbdyjaxidh", "seuovjrvfcwvzphvvfga"]) throws(() => cliStore(`cli:${old}`, "target"), /기존 운영 사이트/);
      throws(() => cliStore(URL, "target"), /--target=cli:/);
      throws(() => wantsCli(["--storage=rest"]), /cli 만/);
      throws(() => wantsCli(["--storage"]), /cli 만/);
      eq([K.calls().length, (await K.files(SRC)).size], [n, 1]);
      Deno.env.delete("WHUB_SUPABASE_CLI");
      try { throws(() => cliStore(`cli:${SRC}`, "source"), /옛 사이트/); throws(() => cliStore(`cli:${REF}`, "target"), /W-HUB/); } finally { Deno.env.set("WHUB_SUPABASE_CLI", K.env.WHUB_SUPABASE_CLI); }
    });

    await t.step("② CLI 가 키·경로를 흘리며 실패해도 오류 글에 없음 · 못 받은 것을 '없음'으로 치지 않음 · 임시 폴더 0", async () => {
      const src = cliStore(`cli:${SRC}`, "source"), secret = "sb_secret_GasangGasang123", jwt = "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiZ2FzYW5nIn0.gasang-sign";
      Deno.env.set("FAKE_STORE_LEAK", `${secret} ${jwt}`);
      try {
        await rejects(getFile(src, "old", "x.pdf"), (e: Error) => /받지 못했습니다/.test(e.message) && ![secret, jwt, "eyJ", "x.pdf"].some((x) => e.message.includes(x)));
      } finally { Deno.env.delete("FAKE_STORE_LEAK"); }
      eq(leftTemp(), t0);
    });

    await t.step("③ 온라인 진단 명령 줄: 승인 표시가 모두 있어야 · 올리기 → 대조 → 넣기 → 되돌리기", async () => {
      eq(await count("select count(*) as n from bank.media"), 0, "빈 시험 DB 에서 시작");
      const src = fakeSource(1), enc = (v: unknown) => bytes(JSON.stringify(v)), { files, manifest } = fakeMediaRoot(src);
      for (const [list, dir] of [[src.folders, "R"], [src.backups, "R/백업"]] as const) {
        for (const f of list) { files.set(`${dir}/${f.folder}/통합DB_가상.json`, enc(f.bank)); files.set(`${dir}/${f.folder}/학생DB_가상.json`, enc(f.students)); }
      }
      files.set("S/설정.json", enc(src.settings));
      files.set("S/짝표.json", enc(manifest));
      for (const [p, b] of files) { const full = `${tmp}/${p}`; await Deno.mkdir(full.slice(0, full.lastIndexOf("/")), { recursive: true }); await Deno.writeFile(full, b); }
      const run = async (f: string, args: string[], target = `cli:${REF}`) => {
        const o = await new Deno.Command(Deno.execPath(), { args: ["run", "-A", new globalThis.URL(`../../tools/migrate/${f}`, import.meta.url).href, ...args, "--storage=cli", `--target=${target}`, `--source=${tmp}/R`,
          ...(args[0] === "undo" ? [] : [`--settings=${tmp}/S/설정.json`, `--manifest=${tmp}/S/짝표.json`]), ...(f === "diag.ts" && args[0] !== "undo" ? ["--school-year=2026"] : [])] }).output();
        const out = new TextDecoder().decode(o.stdout) + new TextDecoder().decode(o.stderr);
        ok(!out.includes(K.pass) && !out.includes("가상_"), `출력에 비밀번호·파일 이름: ${out.slice(0, 300)}`);
        return { code: o.code, out };
      };
      const LIVE = `--live-ok=${LIVE_OK}`, ALL = [LIVE, ...PROD_OK], n0 = K.calls().length;
      for (const cmd of ["run", "undo"]) {
        await Promise.all([[], [LIVE], PROD_OK, [LIVE, PROD_OK[0]], [LIVE, PROD_OK[1]], [LIVE, "--confirm-prod=bwohwhsrwasaykydjhkh", PROD_OK[1]]].map(async (more) => {
          const r = await run("diag_media_cli.ts", [cmd, "--apply", ...more]);
          ok(r.code === 1 && /실서버로 보입니다/.test(r.out) && /아무것도 하지 않았습니다/.test(r.out), `${cmd} ${more.join(" ")}: ${r.out}`);
        }));
      }
      const old = await run("diag_media_cli.ts", ["run", "--apply", ...ALL], "cli:seuovjrvfcwvzphvvfga");
      ok(old.code === 1 && /기존 운영 사이트/.test(old.out), old.out);
      eq([K.calls().length, await K.bucket(REF, MEDIA_BUCKET.id)], [n0, undefined], "CLI 를 한 번도 부르지 않음");

      const dry = await run("diag_media_cli.ts", ["run"]);
      ok(dry.code === 0 && dry.out.includes("올리기 시험(올리지 않음)"), dry.out);
      eq(await K.bucket(REF, MEDIA_BUCKET.id), undefined, "시험은 저장소도 만들지 않음");
      const up = await run("diag_media_cli.ts", ["run", "--apply", ...ALL]);
      eq(up.code, 0, up.out);
      const mine = async () => [...(await K.files(REF)).keys()].filter((k) => k.startsWith("bank-media/"));
      const all = await mine(), n = all.filter((k) => !k.includes("/whub-pair/")).length;
      ok(n > 0 && all.length === n + 1 && up.out.includes(`"올림": ${n}`), up.out);
      eq((await K.bucket(REF, MEDIA_BUCKET.id)).public, false);
      const [again, cmp] = await Promise.all([run("diag_media_cli.ts", ["run", "--apply", ...ALL]), run("diag_media_cli.ts", ["compare"])]);
      ok(again.code === 0 && again.out.includes(`"올림": 0`) && again.out.includes(`"같음": ${n}`), again.out);
      ok(cmp.code === 0 && cmp.out.includes(`"result": "같음"`), cmp.out);
      // 한 파일이 빠지면 DB 에 넣지 않음 → 다시 올리면 그 하나만
      const [b0, ...rest] = all.find((k) => !k.includes("/whub-pair/"))!.split("/");
      await K.drop(REF, b0, rest.join("/"));
      const lack = await run("diag.ts", ["run", "--apply", LIVE]);
      ok(lack.code === 1 && /다 있지 않아 넣지 않았습니다/.test(lack.out), lack.out);
      ok((await run("diag_media_cli.ts", ["run", "--apply", ...ALL])).out.includes(`"올림": 1`));
      const ins = await run("diag.ts", ["run", "--apply", LIVE]);
      ok(ins.code === 0 && ins.out.includes("모두 있음"), ins.out);
      ok(await count("select count(*) as n from bank.media") > 0);
      // 줄이 가리키는 동안에는 지울 것 0, 줄을 되돌린 뒤에는 모두
      const u0 = await run("diag_media_cli.ts", ["undo"]);
      ok(u0.code === 0 && u0.out.includes(`"would_remove": 0`), u0.out);
      eq((await run("diag.ts", ["undo", "--apply", LIVE])).code, 0);
      const u1 = await run("diag_media_cli.ts", ["undo", "--apply", ...ALL]);
      ok(u1.code === 0 && u1.out.includes(`"removed": ${n}`), u1.out);
      eq((await mine()).filter((k) => !k.includes("/whub-pair/")), [], "짝 표시만 남음");
      eq(leftTemp(), t0, "임시 폴더를 남기지 않음");
    });
  } finally {
    await sql`delete from core.migration_rows where job = ${PAIR_JOB}`;
    await K.close();
    await Deno.remove(tmp, { recursive: true });
    await sql.end();
  }
});
