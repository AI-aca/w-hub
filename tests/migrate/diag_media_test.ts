// 온라인 진단 옛 미디어 올리기(diag_media.ts · diag_media_cli.ts · storage_rest.ts) 시험 — DB 없음. 저장소는 가짜(tests/server/fake_storage.ts, 이 PC 안 localhost).
//   ① 짝짓기: 이름 하나 → 그 줄 · 같은 이름 여럿은 크기·md5 로만 가림 · 이름이 바뀐 파일은 md5 가 하나로 맞을 때만 · 애매하면 잇지 않고 알림
//   ② 화면 올리기와 같은 규칙(30MB · 머리 바이트 종류 · 확장자와 같은 종류)
//   ③ 실제 저장소 길(REST)로 시험 → 올리기 → 다시(같음) → 덮지 않음 → 한 파일 실패해도 끝까지 → 대조 → DB 넣기 전 확인(없는 수·크기 다른 수) → 되돌리기(쓰는 것은 남김)
//   ④ 명령 줄(diag_media_cli.ts)을 따로 띄워 plan · run · run --apply · compare 끝 코드와 출력(키·주소가 출력에 없음) · 실서버 확인 글자
// 자료는 모두 지어낸 것(tests/migrate/diag_kit.ts).
//   cd tests/migrate && deno test -A diag_media_test.ts
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { parseDiag } from "../../tools/migrate/diag_sheet.ts";
import {
  attachIds, checkPlan, compareMedia, type LocalFile, md5Bytes, mediaPlan, MIGRATED_PATH_RE, missingMedia, missingText, type PlanItem, restStore, ruleOf, scanMedia,
  sha256Bytes, undoMedia, uploadPlan,
} from "../../tools/migrate/diag_media.ts";
import { LIVE_OK, storeFrom } from "../../tools/migrate/diag_source.ts";
import { ensurePrivate } from "../../tools/migrate/storage_rest.ts";
import { MEDIA_BUCKET } from "../../supabase/functions/api/lib/bank_media_rules.ts";
import { FAKE_KEY, serveStorage } from "../server/fake_storage.ts";
import { fakeFs, fakeMediaRoot, fakeSource, magic } from "./diag_kit.ts";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const port = () => { const l = Deno.listen({ port: 0 }); const p = (l.addr as Deno.NetAddr).port; l.close(); return p; };
const bytes = (name: string, t: string) => new Uint8Array([...magic(name), ...new TextEncoder().encode(t)]);
const local = async (folder: string, name: string, t: string, box: "image" | "audio" = "image"): Promise<LocalFile> => {
  const b = bytes(name, t);
  return { folder, backup: false, box, name, path: `R/${folder}/${name}`, bytes: b.length, sha256: await sha256Bytes(b), md5: md5Bytes(b) };
};

/** 가상 받은 폴더 → 옮길 줄 · 계획(diag_test 의 mediaSetup 과 같은 꼴) */
async function setup() {
  const src = fakeSource(1);
  const { files, manifest } = fakeMediaRoot(src);
  const fs = fakeFs(files, ["R/System_Assets", "R/A_가상 빈 폴더"]);
  const scan = await scanMedia("R", fs), att = attachIds(scan.files, manifest);
  for (const f of [...src.folders, ...src.backups]) Object.assign(f, att.folders.get(f.folder) ?? { images: [], audios: [] });
  src.brand = att.brand;
  const parsed = parseDiag(src);
  return { files, fs, manifest, scan, att, parsed, plan: mediaPlan(parsed.records, scan.files) };
}

Deno.test("① 짝짓기: 이름 하나 · 같은 이름 여럿은 크기·md5 로만 · 이름이 바뀐 파일은 md5 하나일 때만 · 애매하면 잇지 않음", async () => {
  const a = await local("A_가상", "image.png", "가상 첫 그림"), b = await local("A_가상", "image (1).png", "가상 둘째 그림");
  const c = await local("A_가상", "고유.png", "가상 셋째 그림");
  // 옛 사이트는 올린 사람의 파일 이름을 그대로 써서 드라이브 한 폴더에 'image.png' 가 둘(붙여 넣은 그림) — 내려받으면 하나는 이름이 바뀜
  const m = [
    { folder: "A_가상", box: "image" as const, name: "image.png", drive_id: "idA" },
    { folder: "A_가상", box: "image" as const, name: "image.png", drive_id: "idB" },
    { folder: "A_가상", box: "image" as const, name: "고유.png", drive_id: "idC" },
  ];
  // 크기·md5 가 없는 짝표: 같은 이름 둘은 애매, 이름이 바뀐 파일은 짝 없음, 고유 이름만 이음
  const r1 = attachIds([a, b, c], m);
  eq(r1.folders.get("A_가상")!.images.map((x) => x.drive_id), ["", "", "idC"]);
  eq([r1.ambiguous, r1.unmatched, r1.no_id, r1.unused], [["A_가상/image/image.png"], ["A_가상/image/image (1).png"], 2, 2]);
  // md5 가 있으면: 이름이 같은 둘은 md5 로 가리고, 이름이 바뀐 파일은 md5 하나로 이음
  const m2 = [{ ...m[0], md5: a.md5, bytes: a.bytes }, { ...m[1], md5: b.md5.toUpperCase() }, m[2]];
  const r2 = attachIds([a, b, c], m2);
  eq(r2.folders.get("A_가상")!.images.map((x) => x.drive_id), ["idA", "idB", "idC"]);
  eq([r2.ambiguous, r2.unmatched, r2.no_id, r2.unused], [[], [], 0, 0]);
  // 짝표 크기가 다르면 그 줄은 후보가 아님 → 짝 없음
  eq(attachIds([c], [{ ...m[2], bytes: c.bytes + 1 }]).unmatched, ["A_가상/image/고유.png"]);
  // 같은 내용 두 파일(다른 이름)이 md5 로 한 줄을 가리키면 둘 다 애매
  const d = await local("A_가상", "사본.png", "가상 셋째 그림");
  const r3 = attachIds([c, d].map((x) => ({ ...x, name: x.name === "고유.png" ? "다른이름.png" : x.name })), [{ ...m[2], md5: c.md5 }]);
  eq([r3.ambiguous.length, r3.no_id, r3.unused], [2, 2, 1]);
  // 다른 폴더의 같은 md5 줄은 후보가 아님
  eq(attachIds([b], [{ folder: "B_다른", box: "image", name: "x.png", drive_id: "idX", md5: b.md5 }]).unmatched.length, 1);
  // 짝표가 없으면 모두 짝 없음(로고·배너는 세지 않음)
  const logo = { ...(await local("", "academy_logo.png", "가상 로고")), box: "brand" as const };
  const r4 = attachIds([a, logo], []);
  eq([r4.no_id, r4.unmatched, r4.brand.length], [1, ["A_가상/image/image.png"], 1]);
});

Deno.test("② 화면 올리기와 같은 규칙: 30MB · 머리 바이트 종류 · 확장자와 같은 종류(로고·배너는 그림 규칙)", () => {
  const it = (kind: PlanItem["kind"], mime: string): PlanItem => ({ key: "m:가상", kind, path: "p/img/x.png", mime, bytes: 0, sha256: "", local: "L" });
  eq(ruleOf(it("image", "image/png"), bytes("a.png", "가상")), null);
  eq(ruleOf(it("audio", "audio/mpeg"), bytes("a.mp3", "가상")), null);
  eq(ruleOf(it("image", "image/png"), new Uint8Array(MEDIA_BUCKET.maxBytes + 1))?.why, "too_big");
  eq(ruleOf(it("image", "image/svg+xml"), new TextEncoder().encode("<svg></svg>"))?.why, "bad_type");
  eq(ruleOf(it("audio", "audio/mpeg"), bytes("a.png", "가상"))?.why, "bad_type", "소리 자리에 그림");
  // 옛 사이트 로고·배너는 늘 academy_logo.png 이름(API script.gs LOGO_SAVE) — 내용이 JPEG 이면 확장자 다름
  const r = ruleOf(it("brand", "image/png"), bytes("a.jpg", "가상 로고"));
  eq([r?.why, r?.detail], ["ext_mismatch", "이름 확장자는 image/png, 실제 내용은 image/jpeg"]);
  eq(ruleOf(it("brand", "image/png"), bytes("a.mp3", "가상"))?.why, "bad_type", "로고 자리에 소리");
});

Deno.test("③ 실제 저장소 길(REST): 시험 → 올리기 → 같음 → 덮지 않음 → 한 파일 실패해도 끝까지 → 대조 → 넣기 전 확인 → 되돌리기", async () => {
  const S = serveStorage(port());
  try {
    const { fs, plan, parsed } = await setup();
    const s = { url: S.url, key: FAKE_KEY }, store = restStore(s), read = (p: string) => fs.readFile(p);
    eq(await checkPlan(plan, read), [], "가상 파일은 모두 규칙을 지킴");
    const n = plan.items.length;
    // 저장소가 아직 없을 때: 넣기 전 확인은 모두 없음
    const m0 = await missingMedia(parsed.records, store);
    eq([m0.ok, m0.total, m0.missing.brand], [false, n, 2]);
    ok(missingText(m0).includes("그림") && missingText(m0).includes("듣기 3개 없음") && missingText(m0).includes("로고/배너 2개 없음"), missingText(m0));
    // 시험(apply 아님): 셈만, 저장소에 아무것도 없음
    const dry = await uploadPlan(plan, store, read, false);
    eq([dry.put, dry.same, dry.failed.length, S.files.size], [n, 0, 0, 0]);
    await ensurePrivate(s, MEDIA_BUCKET);
    eq(S.buckets.get("bank-media")?.public, false, "비공개 저장소");
    const up = await uploadPlan(plan, store, read, true, [s.key, s.url]);
    eq([up.put, up.same, up.conflict, up.skipped, up.failed], [n, 0, [], [], []]);
    eq(S.files.size, n);
    ok([...S.files.keys()].every((k) => k.startsWith("bank-media/") && MIGRATED_PATH_RE.test(k.slice("bank-media/".length))));
    eq((await compareMedia(plan, store)).result, "같음");
    eq((await missingMedia(parsed.records, store)).ok, true);
    // 다시: 모두 같음(올리지 않음)
    eq((await uploadPlan(plan, store, read)).same, n);
    // 저장소의 한 파일이 다른 내용이면 덮지 않고 '다름', 대조도 다름, 넣기 전 확인은 크기 다름
    const it = plan.items[0], key = `bank-media/${it.path}`;
    S.files.set(key, new Uint8Array([1, 2, 3]));
    const again = await uploadPlan(plan, store, read);
    eq([again.conflict, again.same, S.files.get(key)!.length], [[it.key], n - 1, 3]);
    eq((await compareMedia(plan, store)).differ, [it.key]);
    const m1 = await missingMedia(parsed.records, store);
    eq([m1.ok, Object.values(m1.differ).reduce((a, x) => a + x, 0)], [false, 1]);
    // 한 파일이 빠지고 올리기에서 실패해도 나머지는 끝까지, 실패 수·오류 글(경로·키 없음)
    S.files.delete(key);
    S.files.delete(`bank-media/${plan.items[1].path}`);
    S.files.delete(`bank-media/${plan.items[2].path}`);
    const flaky = { ...store, put: (p: string, b: Uint8Array, mime: string) => (p === plan.items[1].path ? Promise.reject(new Error(`가상 실패 ${S.url}/${p} ${FAKE_KEY}`)) : store.put(p, b, mime)) };
    const r = await uploadPlan(plan, flaky, read, true, [s.key, s.url]);
    eq([r.put, r.failed, r.same], [2, [plan.items[1].key], n - 3]);
    ok(r.errors.length === 1 && !r.errors[0].includes(FAKE_KEY) && !r.errors[0].includes(plan.items[1].path) && !r.errors[0].includes("localhost"), r.errors[0]);
    eq((await uploadPlan(plan, store, read)).put, 1, "다시 돌리면 빠진 하나만");
    // 화면이 올린 파일(네 조각 위치)과 옮기기 모양의 남는 파일
    S.files.set("bank-media/ws1/12/image/1700000000000_abcdefabcdef.png", bytes("a.png", "화면"));
    S.files.set("bank-media/cat_9/img/n-0000000000000000.png", bytes("a.png", "남는 것"));
    eq((await compareMedia(plan, store)).extra, ["cat_9/img/n-0000000000000000.png"], "화면이 올린 것은 대조에서 뺌");
    // 되돌리기: bank.media 가 가리키는 것(앞 두 계획)은 남기고, 이 도구 모양의 나머지만. 화면이 올린 것은 그대로
    const inUse = new Set([plan.items[0].path, plan.items[1].path]);
    const u0 = await undoMedia(store, inUse, false);
    eq(u0, { listed: n + 1, kept_in_use: 2, would_remove: n - 1 });
    eq(S.files.size, n + 2, "시험은 지우지 않음");
    const u1 = await undoMedia(store, inUse, true);
    eq(u1, { listed: n + 1, kept_in_use: 2, removed: n - 1 });
    eq([...S.files.keys()].sort(), [`bank-media/${plan.items[0].path}`, `bank-media/${plan.items[1].path}`, "bank-media/ws1/12/image/1700000000000_abcdefabcdef.png"].sort());
  } finally { await S.close(); }
});

Deno.test("③-2 규칙을 어긴 파일은 올리지 않고 목록으로(다른 파일은 올림)", async () => {
  const { files, fs, plan } = await setup();
  const brand = plan.items.find((i) => i.kind === "brand")!;
  // 로고를 JPEG 내용으로 바꿈(이름은 .png) → 계획 지문도 새 내용으로
  const jpg = bytes("x.jpg", "가상 로고 JPEG");
  files.set(brand.local, jpg);
  const p2 = { ...plan, items: plan.items.map((i) => (i === brand ? { ...i, bytes: jpg.length, sha256: "" } : i)) };
  p2.items.find((i) => i.key === brand.key)!.sha256 = await sha256Bytes(jpg);
  const S = serveStorage(port());
  try {
    const store = restStore({ url: S.url, key: FAKE_KEY });
    eq((await checkPlan(p2, (p) => fs.readFile(p))).map((x) => [x.key, x.why]), [[brand.key, "ext_mismatch"]]);
    const r = await uploadPlan(p2, store, (p) => fs.readFile(p));
    eq([r.put, r.skipped.map((x) => x.key), r.failed], [plan.items.length - 1, [brand.key], []]);
    eq((await compareMedia(p2, store)).missing, [brand.key], "올리지 않았으니 대조는 없음");
  } finally { await S.close(); }
});

Deno.test("④ 명령 줄: plan · run(시험) · run --apply · compare 끝 코드 · 출력에 키·주소 없음 · 실서버는 확인 글자", async () => {
  const { files, manifest, plan } = await setup();
  const src = fakeSource(1), enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
  for (const [list, dir] of [[src.folders, "R"], [src.backups, "R/백업"]] as const) {
    for (const f of list) { files.set(`${dir}/${f.folder}/통합DB_가상.json`, enc(f.bank)); files.set(`${dir}/${f.folder}/학생DB_가상.json`, enc(f.students)); }
  }
  files.set("S/설정.json", enc(src.settings));
  files.set("S/짝표.json", enc(manifest));
  const tmp = await Deno.makeTempDir({ prefix: "whub-diag-media-" });
  const S = serveStorage(port());
  try {
    for (const [p, b] of files) { const full = `${tmp}/${p}`; await Deno.mkdir(full.slice(0, full.lastIndexOf("/")), { recursive: true }); await Deno.writeFile(full, b); }
    const cli = new URL("../../tools/migrate/diag_media_cli.ts", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
    const run = async (args: string[], env: Record<string, string> = { TARGET_STORAGE_URL: S.url, TARGET_STORAGE_KEY: FAKE_KEY }) => {
      const o = await new Deno.Command(Deno.execPath(), { args: ["run", "-A", cli, ...args, `--source=${tmp}/R`, `--settings=${tmp}/S/설정.json`, `--manifest=${tmp}/S/짝표.json`], env, clearEnv: false }).output();
      const out = new TextDecoder().decode(o.stdout) + new TextDecoder().decode(o.stderr);
      ok(!out.includes(FAKE_KEY), "출력에 서비스 키");
      return { code: o.code, out };
    };
    const p = await run(["plan"], {});
    eq(p.code, 0, p.out);
    ok(p.out.includes(`"올릴_파일": ${plan.items.length}`), p.out);
    // 파일 먼저: 저장소가 비어 있으면 diag.ts run --apply 는 DB 에 붙기 전에 멈춘다(대상 DB 는 닿을 수 없는 주소 — 붙으려 했다면 접속 오류가 남)
    const diag = cli.replace(/diag_media_cli\.ts$/, "diag.ts");
    const d0 = await new Deno.Command(Deno.execPath(), {
      args: ["run", "-A", diag, "run", "--apply", `--source=${tmp}/R`, `--settings=${tmp}/S/설정.json`, `--manifest=${tmp}/S/짝표.json`, "--target=postgres://postgres@localhost:1/none"],
      env: { TARGET_STORAGE_URL: S.url, TARGET_STORAGE_KEY: FAKE_KEY }, clearEnv: false,
    }).output();
    const dout = new TextDecoder().decode(d0.stdout) + new TextDecoder().decode(d0.stderr);
    eq(d0.code, 1, dout);
    ok(dout.includes("저장소에 미디어 파일이 다 있지 않아 넣지 않았습니다") && dout.includes("듣기 3개 없음"), dout);
    ok(!/ECONNREFUSED|connect/i.test(dout), "DB 에 붙지 않아야 함");
    const dry = await run(["run"]);
    eq([dry.code, S.files.size], [0, 0], dry.out);
    ok(dry.out.includes(`"올릴_것": ${plan.items.length}`), dry.out);
    const ap = await run(["run", "--apply"]);
    eq([ap.code, S.files.size], [0, plan.items.length], ap.out);
    eq((await run(["compare"])).code, 0);
    S.files.delete(`bank-media/${plan.items[0].path}`);
    const c = await run(["compare"]);
    eq(c.code, 1, c.out);
    ok(c.out.includes(plan.items[0].key));
    // 실서버로 보이는 저장소: 확인 글자가 없으면 접속 전에 멈춤
    const live = await run(["run", "--apply"], { TARGET_STORAGE_URL: "https://storage.example.invalid", TARGET_STORAGE_KEY: FAKE_KEY });
    eq(live.code, 1);
    ok(live.out.includes("실서버로 보입니다"), live.out);
  } finally {
    await S.close();
    await Deno.remove(tmp, { recursive: true });
  }
});

Deno.test("④-2 저장소 확인 글자(storeFrom): 쓰기 + 실서버로 보이는 저장소·DB 는 LIVE_OK 가 있어야", async () => {
  Deno.env.set("TARGET_STORAGE_URL", "https://storage.example.invalid/");
  Deno.env.set("TARGET_STORAGE_KEY", "fake-key-for-test");
  try {
    eq((await storeFrom([], false)).url, "https://storage.example.invalid", "읽기는 확인 글자 없이");
    let msg = "";
    try { await storeFrom([], true); } catch (e) { msg = (e as Error).message; }
    ok(msg.includes("실서버로 보입니다"), msg);
    eq((await storeFrom([`--live-ok=${LIVE_OK}`], true)).key, "fake-key-for-test");
    Deno.env.set("TARGET_STORAGE_URL", "http://localhost:1");
    msg = "";
    try { await storeFrom([], true, ["postgres://db.example.invalid/x"]); } catch (e) { msg = (e as Error).message; }
    ok(msg.includes("실서버로 보입니다"), "DB 가 실서버로 보여도 멈춤");
    Deno.env.delete("TARGET_STORAGE_KEY");
    msg = "";
    try { await storeFrom([], false); } catch (e) { msg = (e as Error).message; }
    ok(msg.includes("TARGET_STORAGE_KEY 이 필요합니다"), msg);
  } finally {
    Deno.env.delete("TARGET_STORAGE_URL");
    Deno.env.delete("TARGET_STORAGE_KEY");
  }
});

Deno.test("옮기기 경로 모양: 이 도구가 만드는 것만 맞고 화면 위치는 아님", () => {
  for (const p of ["cat_1/img/abc.png", "bak_2026_1/audio/n-0123456789abcdef.mp3", "brand/logo.png", "brand/other-0123456789abcdef.jpg"]) ok(MIGRATED_PATH_RE.test(p), p);
  for (const p of ["ws1/12/image/1700000000000_abcdefabcdef.png", "cat_1/img/한글.png", "cat_1/img/a/b.png", "brand/logo"]) ok(!MIGRATED_PATH_RE.test(p), p);
  strictEqual(md5Bytes(new TextEncoder().encode("abc")), "900150983cd24fb0d6963f7d28e17f72");
});
