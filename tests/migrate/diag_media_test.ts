// 온라인 진단 옛 미디어 올리기(diag_media.ts · diag_media_cli.ts · storage_rest.ts) 시험 — DB 없음. 저장소는 가짜(tests/server/fake_storage.ts, 이 PC 안 localhost).
//   ① 짝짓기: 이름 하나 → 그 줄(md5 없는 짝표는 그 이름이 폴더에 하나뿐일 때만 — 대소문자만 다른 이름이 있으면 애매) · NFC · 이름이 바뀐 파일은 md5 하나일 때만
//   ② 화면 올리기와 같은 규칙(30MB · 머리 바이트 종류) · 확장자와 실제 종류가 다르면 실제 종류의 확장자·mime 으로(경로·DB 종류가 같은 함수)
//   ③ 실제 저장소 길(REST)로 시험 → 올리기 → 다시(같음) → 덮지 않음 → 한 파일 실패해도 끝까지 → 대조 → DB 넣기 전 확인(크기·sha256) → 되돌리기
//      (쓰는 것·받은 폴더에 없는 것은 남김, 잠금 안에서 다시 읽은 쓰는 경로도 남김)
//   ④ 명령 줄(diag_media_cli.ts)을 따로 띄워 plan · run(시험) · compare 끝 코드 · 출력에 키·파일 이름 없음(목록 파일에만) · run --apply 는 --target 없으면 멈춤
//   ⑤ 짝 표시 판정(pairVerdict) · 30MB 넘는 파일은 읽지 않음
//   ⑥ 짝표 만들기(diag_manifest.ts): 드라이브 목록(폴더 줄 · path 줄 · 쪽 나눔) → 짝표 · 옛 파일 ↔ 새 저장소 파일 표 · 멈추는 경우 · 명령 줄(덮지 않음)이 만든 짝표로 올리기 계획까지
// DB 가 있어야 하는 run --apply · undo · diag.ts 넣기 끝까지는 diag_media_db_test.ts. 자료는 모두 지어낸 것(tests/migrate/diag_kit.ts).
//   cd tests/migrate && deno test -A diag_media_test.ts
import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert";
import { brandKey, parseDiag } from "../../tools/migrate/diag_sheet.ts";
import {
  attachIds, checkPlan, compareMedia, type LocalFile, md5Bytes, mediaPlan, mediaTarget, memoryStore, MIGRATED_PATH_RE, missingMedia, missingText, pairVerdict,
  type PlanItem, realMime, restStore, ruleOf, scanMedia, sha256Bytes, undoMedia, uploadPlan,
} from "../../tools/migrate/diag_media.ts";
import { make, manifestOf } from "../../tools/migrate/diag_manifest.ts";
import { LIVE_OK, storeFrom } from "../../tools/migrate/diag_source.ts";
import { ensurePrivate } from "../../tools/migrate/storage_rest.ts";
import { MEDIA_BUCKET, sniff } from "../../supabase/functions/api/lib/bank_media_rules.ts";
import { FAKE_KEY, serveStorage } from "../server/fake_storage.ts";
import { fakeFs, fakeMediaRoot, fakeSource, magic } from "./diag_kit.ts";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const port = () => { const l = Deno.listen({ port: 0 }); const p = (l.addr as Deno.NetAddr).port; l.close(); return p; };
const bytes = (name: string, t: string) => new Uint8Array([...magic(name), ...new TextEncoder().encode(t)]);
const local = async (folder: string, name: string, t: string, box: "image" | "audio" = "image"): Promise<LocalFile> => {
  const b = bytes(name, t);
  return { folder, backup: false, box, name, path: `R/${folder}/${name}`, bytes: b.length, sha256: await sha256Bytes(b), md5: md5Bytes(b), mime: sniff(b) };
};

/** 가상 받은 폴더 → 옮길 줄 · 계획(diag_test 의 mediaSetup 과 같은 꼴). change 로 받은 파일을 바꿔 볼 수 있다 */
async function setup(change?: (files: Map<string, Uint8Array>) => void) {
  const src = fakeSource(1);
  const { files, manifest } = fakeMediaRoot(src);
  change?.(files);
  const fs = fakeFs(files, ["R/System_Assets", "R/A_가상 빈 폴더"]);
  const scan = await scanMedia("R", fs), att = attachIds(scan.files, manifest);
  for (const f of [...src.folders, ...src.backups]) Object.assign(f, att.folders.get(f.folder) ?? { images: [], audios: [] });
  src.brand = att.brand;
  const parsed = parseDiag(src);
  return { files, fs, manifest, scan, att, parsed, plan: mediaPlan(parsed.records, scan.files) };
}

Deno.test("① 짝짓기: md5 없는 짝표는 폴더에 그 이름이 하나뿐일 때만 · 대소문자만 다른 이름은 애매 · NFC · md5 로 가림 · 애매하면 잇지 않음", async () => {
  const a = await local("A_가상", "image.png", "가상 첫 그림"), b = await local("A_가상", "image (1).png", "가상 둘째 그림");
  const c = await local("A_가상", "고유.png", "가상 셋째 그림");
  // 옛 사이트는 올린 사람의 파일 이름을 그대로 써서 드라이브 한 폴더에 'image.png' 가 둘(붙여 넣은 그림) — 내려받으면 하나는 이름이 바뀜
  const m = [
    { folder: "A_가상", box: "image" as const, name: "image.png", drive_id: "idA" },
    { folder: "A_가상", box: "image" as const, name: "image.png", drive_id: "idB" },
    { folder: "A_가상", box: "image" as const, name: "고유.png", drive_id: "idC" },
  ];
  // 크기·md5 가 없는 짝표: 같은 이름 둘은 애매, 이름이 바뀐 파일은 짝 없음, 고유 이름만 이음(이름만으로 이은 수로 따로)
  const r1 = attachIds([a, b, c], m);
  eq(r1.folders.get("A_가상")!.images.map((x) => x.drive_id), ["", "", "idC"]);
  eq([r1.ambiguous, r1.unmatched, r1.no_id, r1.unused, r1.name_only], [["A_가상/image/image.png"], ["A_가상/image/image (1).png"], 2, 2, ["A_가상/image/고유.png"]]);
  // md5 가 있으면: 이름이 같은 둘은 md5 로 가리고, 이름이 바뀐 파일은 md5 하나로 이음(이름만으로 이은 것 아님)
  const m2 = [{ ...m[0], md5: a.md5, bytes: a.bytes }, { ...m[1], md5: b.md5.toUpperCase() }, { ...m[2], md5: c.md5 }];
  const r2 = attachIds([a, b, c], m2);
  eq(r2.folders.get("A_가상")!.images.map((x) => x.drive_id), ["idA", "idB", "idC"]);
  eq([r2.ambiguous, r2.unmatched, r2.no_id, r2.unused, r2.name_only], [[], [], 0, 0, []]);
  // 대소문자만 다른 이름(받은 파일 둘 · 짝표 한 줄, md5 없음) → 이름만으로는 잇지 않고 애매
  const up = await local("A_가상", "Photo.png", "가상 큰 이름"), low = await local("A_가상", "photo.png", "가상 작은 이름");
  const r5 = attachIds([up, low], [{ folder: "A_가상", box: "image", name: "Photo.png", drive_id: "idP" }]);
  eq([r5.ambiguous, r5.name_only, r5.no_id], [["A_가상/image/Photo.png"], [], 2]);
  // 짝표에 대소문자만 다른 줄이 둘이어도 애매(받은 파일은 하나)
  eq(attachIds([up], [{ folder: "A_가상", box: "image", name: "Photo.png", drive_id: "idP" }, { folder: "A_가상", box: "image", name: "PHOTO.png", drive_id: "idQ" }]).ambiguous.length, 1);
  // NFC: 받은 이름이 자모로 풀린 꼴(NFD)이어도 같은 이름으로 견준다
  const nfd = await local("A_가상", "고유.png".normalize("NFD"), "가상 셋째 그림");
  eq(attachIds([nfd], [m[2]]).folders.get("A_가상")!.images[0].drive_id, "idC");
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

Deno.test("①-2 이름이 같은 그림: md5 가 없어도 크기로 가름 · 내려받으며 '(1)' 이 붙어도 이음 · 크기까지 같으면 애매", async () => {
  const F = "A_가상", a = await local(F, "batch_6.png", "가상 옛 판"), b = await local(F, "batch_6(1).png", "가상 새 판 — 더 긴 내용");
  const row = (drive_id: string, bytes?: number, name = "batch_6.png") => ({ folder: F, box: "image" as const, name, drive_id, ...(bytes == null ? {} : { bytes }) });
  const ids = (r: ReturnType<typeof attachIds>) => r.folders.get(F)!.images.map((x) => x.drive_id);
  // 드라이브 목록(이름·크기만 있음)의 같은 이름 둘 → 차례와 상관없이 크기로
  for (const m of [[row("idA", a.bytes), row("idB", b.bytes)], [row("idB", b.bytes), row("idA", a.bytes)]]) {
    const r = attachIds([a, b], m);
    eq([ids(r), r.ambiguous, r.unmatched, r.unused, r.name_only, r.by_size], [["idA", "idB"], [], [], 0, [], [`${F}/image/batch_6.png`, `${F}/image/batch_6(1).png`]]);
  }
  for (const name of ["batch_6 (1).png", "BATCH_6 (2).png"]) eq(ids(attachIds([a, { ...b, name }], [row("idA", a.bytes), row("idB", b.bytes)])), ["idA", "idB"]);
  // 크기까지 같은 둘은 짐작하지 않음(짝표에 둘 · 받은 파일이 둘)
  eq(attachIds([a, b], [row("idA", a.bytes), row("idB", a.bytes)]).ambiguous, [`${F}/image/batch_6.png`]);
  const twin = { ...a, name: "batch_6(1).png" };
  eq([ids(attachIds([a, twin], [row("idA", a.bytes), row("idB", b.bytes)])), attachIds([a, twin], [row("idA", a.bytes), row("idB", b.bytes)]).ambiguous.length], [["", ""], 2]);
  // 짝표 한 줄에 크기가 없으면 그 줄일 수도 있으므로 잇지 않음
  eq(ids(attachIds([a, b], [row("idA", a.bytes), row("idB")])), ["", ""]);
  // 크기가 맞는 줄이 없으면 짝 없음, 이름 바탕이 다르면 크기만 같아도 잇지 않음
  eq(attachIds([b], [row("idA", a.bytes)]).unmatched.length, 1);
  eq(attachIds([b], [row("idX", b.bytes, "다른.png")]).unmatched.length, 1);
});

Deno.test("② 화면 올리기와 같은 규칙 · 확장자와 실제 종류가 다르면 실제 종류로(경로·mime 이 한 함수)", async () => {
  const it = (kind: PlanItem["kind"], mime: string): PlanItem => ({ key: "m:가상", kind, path: "p/img/x.png", mime, bytes: 0, sha256: "", local: "L" });
  eq(ruleOf(it("image", "image/png"), bytes("a.png", "가상")), null);
  eq(ruleOf(it("audio", "audio/mpeg"), bytes("a.mp3", "가상")), null);
  eq(ruleOf(it("image", "image/png"), new Uint8Array(MEDIA_BUCKET.maxBytes + 1))?.why, "too_big");
  eq(ruleOf(it("image", "image/svg+xml"), new TextEncoder().encode("<svg></svg>"))?.why, "bad_type");
  eq(ruleOf(it("audio", "audio/mpeg"), bytes("a.png", "가상"))?.why, "bad_type", "소리 자리에 그림");
  eq(ruleOf(it("brand", "image/png"), bytes("a.mp3", "가상"))?.why, "bad_type", "로고 자리에 소리");
  // 실제 종류: 허용 종류면 그것, 아니면 이름 확장자의 종류(화면 규칙은 그대로 — 허용 안 되는 것은 bad_type 으로 남음)
  eq(realMime("brand", null, "academy_logo.png", "image/jpeg"), "image/jpeg");
  eq(realMime("media", "audio", "a.mp3", "image/png"), "audio/mpeg", "소리 자리에 그림 머리 → 이름 종류(그리고 bad_type)");
  eq(realMime("image", null, "a.bmp", ""), "image/bmp");
  // 옛 사이트 로고는 늘 academy_logo.png 이름(API script.gs LOGO_SAVE) — 속이 JPEG 이면 brand/logo.jpg · image/jpeg
  eq(mediaTarget("brand", { name: "academy_logo.png", sha256: "a".repeat(64), mime: "image/jpeg" }), { path: "brand/logo.jpg", mime: "image/jpeg" });
  eq(mediaTarget("brand", { name: "academy_logo.png", sha256: "a".repeat(64) }), { path: "brand/logo.png", mime: "image/png" }, "mime 없으면 이름으로");
  eq(mediaTarget("media", { paper: "paper:cat_1", kind: "image", name: "a.jpeg", drive_id: "abc", mime: "image/jpeg" }).path, "cat_1/img/abc.jpeg", "종류가 같으면 이름 확장자 그대로");
  eq(mediaTarget("media", { paper: "paper:cat_1", kind: "image", name: "a.png", drive_id: "", sha256: "0123456789abcdef".repeat(4), mime: "image/gif" }).path, "cat_1/img/n-0123456789abcdef.gif");
  ok(ruleOf(it("brand", "image/jpeg"), bytes("a.jpg", "가상 로고")) === null);
  // 끝까지: 로고(.png)의 속을 JPEG 로, 그림 하나는 머리 바이트가 없는 글로 → 로고는 실제 종류로 올리고, 글은 목록으로
  let bad = "";
  const { fs, plan } = await setup((files) => {
    files.set("R/academy_logo.png", bytes("x.jpg", "가상 로고 JPEG"));
    bad = [...files.keys()].find((k) => k.includes("이미지창고"))!;
    files.set(bad, new TextEncoder().encode("가상 글 — 그림 아님"));
  });
  const logo = plan.items.find((i) => i.key === brandKey("academy_logo.png"))!;
  eq([logo.path, logo.mime], ["brand/logo.jpg", "image/jpeg"]);
  eq(plan.renamed, [brandKey("academy_logo.png")]);
  ok(/^brand:n-[0-9a-f]{8}$/.test(brandKey("academy_logo.png")) && brandKey("가상.png") === brandKey("가상.png".normalize("NFD")), "로고 key 에 이름 없음 · NFC/NFD 같음(검수 Rv284 6)");
  eq(plan.notes["확장자와 실제 종류가 달라 실제 종류로 올림"], 1);
  const issues = await checkPlan(plan, (p) => fs.readFile(p));
  eq(issues.map((x) => [x.local, x.why]), [[bad, "bad_type"]]);
  const store = memoryStore();
  const r = await uploadPlan(plan, store, (p) => fs.readFile(p));
  eq([r.put, r.skipped.length, r.failed], [plan.items.length - 1, 1, []]);
  eq(store.data.get("brand/logo.jpg")?.mime, "image/jpeg");
  eq((await compareMedia(plan, store)).missing.length, 1, "올리지 않은 글 파일은 대조에서 없음");
});

Deno.test("③ 실제 저장소 길(REST): 시험 → 올리기 → 같음 → 덮지 않음 → 한 파일 실패해도 끝까지 → 대조 → 넣기 전 확인 → 되돌리기", async () => {
  const S = serveStorage(port());
  try {
    const { fs, plan, parsed, scan } = await setup();
    const s = { url: S.url, key: FAKE_KEY }, store = restStore(s), read = (p: string) => fs.readFile(p);
    eq(await checkPlan(plan, read), [], "가상 파일은 모두 규칙을 지킴");
    const n = plan.items.length;
    // 저장소가 아직 없을 때: 넣기 전 확인은 모두 없음, 짝 표시도 없음
    const m0 = await missingMedia(parsed.records, store);
    eq([m0.ok, m0.total, m0.missing.brand], [false, n, 2]);
    ok(missingText(m0).includes("그림") && missingText(m0).includes("듣기 3개 없음") && missingText(m0).includes("로고/배너 2개 없음"), missingText(m0));
    eq(await store.pairs(), []);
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
    // 짝 표시(저장소 쪽): 옮기기 목록·대조에는 끼지 않음
    await store.pairPut("0".repeat(32));
    eq([await store.pairs(), (await store.list()).length], [["0".repeat(32)], n]);
    // 다시: 모두 같음(올리지 않음)
    eq((await uploadPlan(plan, store, read)).same, n);
    // 저장소의 한 파일이 다른 내용이면 덮지 않고 '다름', 대조도 다름, 넣기 전 확인은 다름
    const it = plan.items[0], key = `bank-media/${it.path}`, orig = S.files.get(key)!;
    S.files.set(key, new Uint8Array([1, 2, 3]));
    const again = await uploadPlan(plan, store, read);
    eq([again.conflict, again.same, S.files.get(key)!.length], [[it.key], n - 1, 3]);
    eq((await compareMedia(plan, store)).differ, [it.key]);
    const m1 = await missingMedia(parsed.records, store);
    eq([m1.ok, Object.values(m1.differ).reduce((a, x) => a + x, 0)], [false, 1]);
    // 크기는 같고 내용(sha256)만 다르면: 넣기 전 확인이 잡는다(검수 Rv284 — 크기만 보지 않음)
    const same = orig.slice();
    same[same.length - 1] ^= 1;
    S.files.set(key, same);
    const m2 = await missingMedia(parsed.records, store);
    eq([m2.ok, Object.values(m2.differ).reduce((a, x) => a + x, 0)], [false, 1]);
    ok(missingText(m2).includes("크기·지문 다름"), missingText(m2));
    // 한 파일이 빠지고 올리기에서 실패해도 나머지는 끝까지, 실패 수·오류 글(경로·키 없음)
    S.files.delete(key);
    S.files.delete(`bank-media/${plan.items[1].path}`);
    S.files.delete(`bank-media/${plan.items[2].path}`);
    const flaky = { ...store, put: (p: string, b: Uint8Array, mime: string) => (p === plan.items[1].path ? Promise.reject(new Error(`가상 실패 ${S.url}/${p} ${FAKE_KEY}`)) : store.put(p, b, mime)) };
    const r = await uploadPlan(plan, flaky, read, true, [s.key, s.url]);
    eq([r.put, r.failed, r.same], [2, [plan.items[1].key], n - 3]);
    ok(r.errors.length === 1 && !r.errors[0].includes(FAKE_KEY) && !r.errors[0].includes(plan.items[1].path) && !r.errors[0].includes("localhost"), r.errors[0]);
    eq((await uploadPlan(plan, store, read)).put, 1, "다시 돌리면 빠진 하나만");
    // 화면이 올린 파일(네 조각 위치)과 옮기기 모양의 남는 파일(받은 폴더에 없는 내용)
    S.files.set("bank-media/ws1/12/image/1700000000000_abcdefabcdef.png", bytes("a.png", "화면"));
    S.files.set("bank-media/cat_9/img/n-0000000000000000.png", bytes("a.png", "남는 것"));
    eq((await compareMedia(plan, store)).extra, ["cat_9/img/n-0000000000000000.png"], "화면이 올린 것은 대조에서 뺌");
    // 되돌리기: bank.media 가 가리키는 것(앞 두 계획)과 받은 폴더에 없는 내용(다시 올릴 수 없음)은 남기고, 화면이 올린 것·짝 표시는 그대로
    const inUse = new Set([plan.items[0].path, plan.items[1].path]);
    const localSha = new Set(scan.files.map((f) => f.sha256));
    let shown = -1;
    const u0 = await undoMedia(store, { inUse, local: localSha, apply: false, onPlan: (x) => { shown = x; } });
    eq([u0, shown], [{ listed: n + 1, kept_in_use: 2, kept_no_local: 1, would_remove: n - 2 }, n - 2]);
    eq(S.files.size, n + 3, "시험은 지우지 않음");
    // 지우는 동안 잠금 안에서 다시 읽은 쓰는 경로(그 사이 넣기가 하나를 쓰게 됨)는 남긴다
    const late = plan.items[3].path;
    const u1 = await undoMedia(store, { inUse, local: localSha, apply: true, locked: (fn) => fn(new Set([...inUse, late])) });
    eq(u1, { listed: n + 1, kept_in_use: 2, kept_no_local: 1, removed: n - 3, kept_now_in_use: 1 });
    eq([...S.files.keys()].sort(), [
      `bank-media/${plan.items[0].path}`, `bank-media/${plan.items[1].path}`, `bank-media/${late}`, "bank-media/cat_9/img/n-0000000000000000.png",
      "bank-media/ws1/12/image/1700000000000_abcdefabcdef.png", `bank-media/whub-pair/${"0".repeat(32)}.png`,
    ].sort());
  } finally { await S.close(); }
});

Deno.test("④ 명령 줄: plan · run(시험) · compare 끝 코드 · 출력에 키·파일 이름 없음(목록 파일에만) · run --apply 는 --target 필요 · 실서버는 확인 글자", async () => {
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
      ok(!out.includes("가상_"), `출력에 파일 이름: ${out}`);
      return { code: o.code, out };
    };
    const p = await run(["plan"], {});
    eq(p.code, 0, p.out);
    // 짝표에 있는데 받은 폴더에 없는 파일: 스스로 멈춤 · 이름을 하나하나 허락해야만 넘어감 · 화면에는 수만, 이름은 목록 파일에
    const heard = files.keys().filter((k) => k.includes("오디오창고")).toArray().slice(0, 2), names = heard.map((k) => { const s = k.split("/"); return `${s.at(-3)}/audio/${s.at(-1)}`; });
    for (const k of heard) await Deno.rename(`${tmp}/${k}`, `${tmp}/빼둠_${k.split("/").at(-3)}_${k.split("/").at(-1)}`);
    const lack = await run(["plan"], {});
    eq(lack.code, 1, lack.out);
    ok(lack.out.includes('"짝표에_있는데_없는_파일": 2'), lack.out);
    const lackList = await Deno.readTextFile(`${tmp}/R.diag-media-list.txt`);
    ok(names.every((n) => lackList.includes(n)), lackList);
    for (const extra of [[], [`--allow-missing=${names[0]}`], ["--accept-gaps", "--accept-ambiguous"]]) {
      const r = await run(["run", ...extra]);
      eq([r.code, S.files.size], [1, 0], r.out);
      ok(r.out.includes(`짝표에 있는데 받은 폴더에 없는 파일이 ${extra.length === 1 ? 1 : 2}개`), r.out);
    }
    const typo = await run(["run", ...names.map((n) => `--allow-missing=${n}`), "--allow-missing=A_없는/audio/x.mp3"]);
    eq(typo.code, 1, typo.out);
    ok(typo.out.includes("없는 파일이 아닙니다"), typo.out);
    eq((await run(["run", ...names.map((n) => `--allow-missing=${n}`)])).code, 0, "모두 이름으로 허락하면 돎");
    for (const k of heard) await Deno.rename(`${tmp}/빼둠_${k.split("/").at(-3)}_${k.split("/").at(-1)}`, `${tmp}/${k}`);
    eq((await run(["plan"], {})).code, 0, "다 갖추면 다시 통과");
    ok(p.out.includes(`"올릴_파일": ${plan.items.length}`), p.out);
    // 짝표에 md5 가 없어 모두 이름만으로 이음 → 그 수를 따로, 이름은 받은 폴더 옆 목록 파일에만
    const named = plan.items.filter((i) => i.kind !== "brand").length;
    ok(p.out.includes(`"이름만으로_이음": ${named}`), p.out);
    const listed = await Deno.readTextFile(`${tmp}/R.diag-media-list.txt`);
    ok(listed.includes(`이름만으로_이은_파일(${named})`) && listed.includes("가상_"), listed);
    // 파일 먼저: 저장소가 비어 있으면 diag.ts run --apply 는 DB 에 붙기 전에 멈춘다(대상 DB 는 닿을 수 없는 주소 — 붙으려 했다면 접속 오류가 남)
    const diag = cli.replace(/diag_media_cli\.ts$/, "diag.ts");
    const dcli = async (args: string[]) => {
      const o = await new Deno.Command(Deno.execPath(), { args: ["run", "-A", diag, ...args, `--source=${tmp}/R`, `--settings=${tmp}/S/설정.json`, `--manifest=${tmp}/S/짝표.json`, "--target=postgres://postgres@localhost:1/none"],
        env: { TARGET_STORAGE_URL: S.url, TARGET_STORAGE_KEY: FAKE_KEY }, clearEnv: false }).output();
      return { code: o.code, out: new TextDecoder().decode(o.stdout) + new TextDecoder().decode(o.stderr) };
    };
    // 시험 학년도는 짐작하지 않음: 안 주거나 해가 아니면 접속하기 전에 멈춤
    for (const y of [[], ["--school-year="], ["--school-year=26"], ["--school-year=2101"]]) {
      for (const c of [["plan"], ["run"], ["compare"]]) {
        if (c[0] !== "plan" && y.length) continue;
        const r = await dcli([...c, ...y]);
        eq(r.code, 1, r.out);
        ok(r.out.includes("--school-year=<연도>") && !/ECONNREFUSED|connect/i.test(r.out), r.out);
      }
    }
    // 파일이 없으면 DB 쪽도 같은 규칙으로 멈춤(시험 실행도)
    const one = heard[0], hide = `${tmp}/빼둠.mp3`;
    await Deno.rename(`${tmp}/${one}`, hide);
    const dl = await dcli(["run", "--school-year=2026"]);
    eq(dl.code, 1, dl.out);
    ok(dl.out.includes("짝표에 있는데 받은 폴더에 없는 파일이 1개") && !dl.out.includes("가상_") && !/ECONNREFUSED/.test(dl.out), dl.out);
    await Deno.rename(hide, `${tmp}/${one}`);
    const d0 = await new Deno.Command(Deno.execPath(), {
      args: ["run", "-A", diag, "run", "--apply", "--school-year=2026", `--source=${tmp}/R`, `--settings=${tmp}/S/설정.json`, `--manifest=${tmp}/S/짝표.json`, "--target=postgres://postgres@localhost:1/none"],
      env: { TARGET_STORAGE_URL: S.url, TARGET_STORAGE_KEY: FAKE_KEY }, clearEnv: false,
    }).output();
    const dout = new TextDecoder().decode(d0.stdout) + new TextDecoder().decode(d0.stderr);
    eq(d0.code, 1, dout);
    ok(dout.includes("저장소에 미디어 파일이 다 있지 않아 넣지 않았습니다") && dout.includes("듣기 3개 없음"), dout);
    ok(!/ECONNREFUSED|connect/i.test(dout), "DB 에 붙지 않아야 함");
    const dry = await run(["run"]);
    eq([dry.code, S.files.size], [0, 0], dry.out);
    ok(dry.out.includes(`"올릴_것": ${plan.items.length}`), dry.out);
    // run --apply 는 짝 표시를 위해 DB 가 있어야 함(없으면 아무것도 올리지 않고 멈춤)
    const noT = await run(["run", "--apply"]);
    eq([noT.code, S.files.size], [1, 0], noT.out);
    ok(noT.out.includes("--target"), noT.out);
    eq((await run(["compare"])).code, 1, "올리기 전 대조는 다름");
    // 실서버로 보이는 저장소: 확인 글자가 없으면 접속 전에 멈춤
    const live = await run(["run", "--apply", "--target=postgres://postgres@localhost:1/none"], { TARGET_STORAGE_URL: "https://storage.example.invalid", TARGET_STORAGE_KEY: FAKE_KEY });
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
    // 확인 글자가 맞아도 --confirm-prod 와 --approval 이 모두 있어야 함
    const full = [`--live-ok=${LIVE_OK}`, "--confirm-prod=bwohwhsrwasaykydjhkh", "--approval=시험-승인"];
    for (const drop of [1, 2]) await rejects(storeFrom(full.filter((_, i) => i !== drop), true), /실서버로 보입니다.*아무것도 하지 않았습니다/);
    eq((await storeFrom(full, true)).key, "fake-key-for-test");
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

Deno.test("⑤ 짝 표시 판정 · 30MB 넘는 파일은 읽지 않음", async () => {
  const A = "a".repeat(32), B = "b".repeat(32);
  eq(pairVerdict(A, [A], false, false), { ok: true, fp: A });
  eq(pairVerdict(null, [], true, true), { create: true, fp: null }, "양쪽 모두 처음");
  // 저장소에만 표시(앞서 DB 쓰기 전에 끊김 · 또는 다른 DB 와 짝지은 저장소): 확인 글자(--adopt-pair)가 그 값일 때만 이음(검수 Rv284 A2)
  const st1 = pairVerdict(null, [A], true, true);
  ok("stop" in st1 && st1.stop.includes(`--adopt-pair=${A}`), JSON.stringify(st1));
  eq(pairVerdict(null, [A], true, true, A), { create: true, fp: A }, "확인 글자가 같으면 이음");
  ok("stop" in pairVerdict(null, [A], true, true, B), "확인 글자가 다르면 멈춤");
  // 표시가 둘: 사람이 푸는 법(DB 표시와 같은 것만 남기기)을 안내(검수 Rv284 A1)
  const two = pairVerdict(A, [A, B], true, true);
  ok("stop" in two && two.stop.includes(`whub-pair/${A}.png 만 남기고`) && two.stop.includes(B), JSON.stringify(two));
  for (const [db, st, fresh, create] of [
    [null, [], true, false], [null, [], false, true], [A, [], true, true], [null, [A], false, true], [A, [B], true, true], [A, [A, B], true, true], [null, [A, B], true, true],
  ] as [string | null, string[], boolean, boolean][]) ok("stop" in pairVerdict(db, st, fresh, create), JSON.stringify([db, st, fresh, create]));
  // 한도를 넘는 파일: 크기만 보고 읽지 않음 → 지문 없음, 계획·올리기에서 too_big(올리지 않음)
  const files = new Map<string, Uint8Array>([["R/A_가상/이미지창고/큰.png", bytes("a.png", "가상 큰 그림")], ["R/A_가상/오디오창고/작은.mp3", bytes("a.mp3", "가상 소리")]]);
  const base = fakeFs(files), read: string[] = [];
  const fs = { ...base, readFile: (p: string) => { read.push(p); return base.readFile(p); }, size: (p: string) => Promise.resolve(p.includes("큰") ? MEDIA_BUCKET.maxBytes + 1 : files.get(p)!.length) };
  const scan = await scanMedia("R", fs);
  eq(read, ["R/A_가상/오디오창고/작은.mp3"]);
  const big = scan.files.find((f) => f.name === "큰.png")!;
  eq([big.bytes, big.sha256, big.mime], [MEDIA_BUCKET.maxBytes + 1, "", ""]);
  eq(scan.notes["한도(30MB)를 넘는 파일(읽지 않음)"], 1);
  const it: PlanItem = { key: "m:가상", kind: "image", path: "p/img/n-big1.png", mime: "image/png", bytes: big.bytes, sha256: "", local: big.path };
  const one = { items: [it], missing_local: [], notes: {}, renamed: [] };
  eq((await checkPlan(one, fs.readFile)).map((x) => x.why), ["too_big"]);
  const r = await uploadPlan(one, memoryStore(), fs.readFile);
  eq([r.skipped.map((x) => x.why), read.length], [["too_big"], 1], "올리기에서도 읽지 않음");
});

Deno.test("옮기기 경로 모양: 이 도구가 만드는 것만 맞고 화면 위치·짝 표시는 아님", () => {
  for (const p of ["cat_1/img/abc.png", "bak_2026_1/audio/n-0123456789abcdef.mp3", "brand/logo.png", "brand/other-0123456789abcdef.jpg", "cat_1/img/n-big31457281.png"]) ok(MIGRATED_PATH_RE.test(p), p);
  for (const p of ["ws1/12/image/1700000000000_abcdefabcdef.png", "cat_1/img/한글.png", "cat_1/img/a/b.png", "brand/logo", `whub-pair/${"0".repeat(32)}.png`]) ok(!MIGRATED_PATH_RE.test(p), p);
  strictEqual(md5Bytes(new TextEncoder().encode("abc")), "900150983cd24fb0d6963f7d28e17f72");
});

/** 가상 받은 폴더 → 드라이브 목록 꼴(폴더 줄 + 파일 줄, parents 로 이어짐). 이름·크기만(드라이브 목록에 지문이 없는 실제 꼴) */
function listingOf(files: Map<string, Uint8Array>, manifest: { folder: string; box: string; name: string; drive_id: string }[]) {
  const out: Record<string, unknown>[] = [], dirs = new Map<string, string>([["R", "root_0"]]);
  const dir = (p: string): string => {
    const had = dirs.get(p);
    if (had) return had;
    const i = p.lastIndexOf("/"), parent = dir(p.slice(0, i)), id = `dir_${dirs.size}`;
    dirs.set(p, id); out.push({ id, name: p.slice(i + 1), mimeType: "application/vnd.google-apps.folder", parents: [parent] });
    return id;
  };
  const left = [...manifest];
  for (const [p, b] of files) {
    const seg = p.split("/"), name = seg.at(-1)!, box = seg.at(-2) === "이미지창고" ? "image" : seg.at(-2) === "오디오창고" ? "audio" : "brand", folder = box === "brand" ? "" : seg.at(-3)!;
    const i = left.findIndex((m) => m.folder === folder && m.box === box && m.name === name);
    if (i < 0) continue;
    out.push({ id: left.splice(i, 1)[0].drive_id, name, mimeType: "image/png", size: String(b.length), parents: [dir(p.slice(0, p.lastIndexOf("/")))] });
  }
  return out;
}

Deno.test("⑥ 짝표 만들기: 드라이브 목록 → 짝표가 손으로 만든 것과 같음 · 표의 새 위치 = 올릴 위치 · 이름 같은 그림은 크기로 · 멈추는 경우 · 명령 줄은 덮지 않음", async () => {
  const { files, manifest, plan } = await setup();
  const src = fakeSource(1), enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
  for (const [list, dir] of [[src.folders, "R"], [src.backups, "R/백업"]] as const) {
    for (const f of list) { files.set(`${dir}/${f.folder}/통합DB_가상.json`, enc(f.bank)); files.set(`${dir}/${f.folder}/학생DB_가상.json`, enc(f.students)); }
  }
  const list = listingOf(files, manifest), short = (m: { folder: string; box: string; name: string; drive_id: string }) => [m.folder, m.box, m.name, m.drive_id].join("|");
  // 목록에 섞여 있을 법한 다른 줄: 시트 · 휴지통 · 루트 밖 · 창고 밖 · 두 번 적힌 줄
  const noise = [{ id: "sheet1", name: "통합DB_가상", mimeType: "application/vnd.google-apps.spreadsheet", parents: ["dir_1"] }, { ...list.at(-1), id: "gone1", trashed: true },
    { id: "far1", name: "x.png", size: 3, parents: ["elsewhere"] }, { id: "loose1", name: "메모.txt", size: 3, parents: ["root_0"] }, list.at(-1)!];
  const m1 = manifestOf({ files: [...list, ...noise] });
  eq(m1.rows.map(short).sort(), manifest.map(short).sort(), "짝표 = 손으로 만든 짝표");
  ok(m1.rows.every((r) => Number(r.bytes) > 0), "모두 크기가 적힘");
  eq(m1.notes, { "구글 문서·시트·바로가기(그림·듣기 아님)": 1, "휴지통에 있는 줄(뺌)": 1, "두 번 적힌 줄(하나로 봄)": 1, "루트 폴더 아래가 아닌 파일(뺌)": 1, "그림·듣기·로고 자리가 아닌 파일(뺌)": 1 });
  // 쪽이 나뉜 목록 · path 로 적은 목록(다른 칸 이름) · 맥에서 온 자모 분리 이름도 같은 짝표
  eq(manifestOf([{ files: list.slice(0, 5) }, { files: list.slice(5) }]).rows, m1.rows);
  const backs = new Set(src.backups.map((b) => b.folder)), dirName = { image: "이미지창고", audio: "오디오창고", brand: "" } as const;
  const flat = m1.rows.map((r) => ({ fileId: r.drive_id, fileSize: r.bytes, path: (r.box === "brand" ? r.name : `${backs.has(r.folder) ? "백업/" : ""}${r.folder}/${dirName[r.box]}/${r.name}`).normalize("NFD") }));
  eq(manifestOf(flat).rows, m1.rows);
  // 멈추는 경우(메시지에 파일 이름 없음)
  const folderRow = list.find((e) => e.mimeType === "application/vnd.google-apps.folder" && String(e.name).startsWith("A_"))!, two = structuredClone(list) as Record<string, unknown>[];
  two.push({ ...folderRow, id: "dirX", parents: ["root_9"] }, { id: "dirY", name: "이미지창고", mimeType: folderRow.mimeType, parents: ["dirX"] }, { id: "otherpic", name: "다른.png", size: 1, parents: ["dirY"] });
  for (const [bad, why] of [[two, /맨 위 폴더가 2개/], [[], /모양을 읽지 못/], ["x", /모양을 읽지 못/], [[{ name: "가상_a.png" }], /ID 나 이름이 없는/], [[{ id: "a1", name: "가상_a.png", size: "큼" }], /크기 칸/],
    [[{ id: "a1", name: "가상_a.png", size: 1 }, { id: "a1", name: "가상_b.png", size: 1 }], /같은 파일 ID/], [list.filter((e) => !String(e.mimeType).endsWith("folder")), /하나도 찾지 못/]] as [unknown, RegExp][]) {
    let msg = "";
    try { manifestOf(bad); } catch (e) { msg = (e as Error).message; }
    ok(why.test(msg) && msg.includes("아무것도 만들지 않았습니다") && !msg.includes("가상_"), msg);
  }
  eq(manifestOf(two, "root_0").rows, m1.rows, "루트를 정해 주면 그 아래만");
  // 이름이 같고 크기가 다른 그림 두 장(내려받을 때 '(1)' 이 붙음)은 크기로 갈라 옛 ID 를 붙임 · 목록에 없는 파일은 짝 없음
  const pic = manifest.find((m) => m.box === "image" && files.has(`R/${m.folder}/이미지창고/${m.name}`))!, at = `R/${pic.folder}/이미지창고`, home = list.find((e) => e.id === pic.drive_id)!.parents;
  const twinName = pic.name.replace(/(\.[^.]+)$/, "(1)$1"), twinBytes = bytes(pic.name, "크기가 다른 같은 이름 그림"), dup = files.get(`${at}/${pic.name}`)!;
  files.set(`${at}/${twinName}`, twinBytes); files.set(`${at}/가상_목록에없음.png`, bytes("a.png", "목록에 없는 그림")); files.set(`${at}/가상_같은내용.png`, dup);
  const listing = { files: [...list, { id: "twin_id_1", name: pic.name, size: twinBytes.length, parents: home }] };
  files.set("S/설정.json", enc(src.settings)); files.set("S/목록.json", enc(listing));
  const o = { source: "R", settings: "S/설정.json", listing: "S/목록.json" }, r = await make(o, fakeFs(files, ["R/System_Assets", "R/A_가상 빈 폴더"]));
  const row = (n: string) => r.pairs.find((p) => p.folder === pic.folder && !p.backup && p.name === n)!;
  eq([row(twinName).drive_id, row(twinName).how, row(pic.name).drive_id, row(pic.name).how], ["twin_id_1", "이름과 크기", pic.drive_id, "이름과 크기"]);
  eq([row("가상_목록에없음.png").drive_id, row("가상_목록에없음.png").how, r.ok, r.summary.목록에만_있는_파일], ["", "짝 없음", false, 0]);
  ok(row("가상_같은내용.png").path, "같은 내용 파일은 합쳐진 위치를 적음");
  ok(r.pairs.every((p) => p.bucket === MEDIA_BUCKET.id && p.path && (p.path.includes(p.drive_id) || p.how === "로고·배너")), "모든 파일의 새 위치가 정해지고, 이은 파일은 옛 ID 가 위치에 들어감");
  for (const it of plan.items.filter((i) => i.kind !== "brand")) ok(r.pairs.some((p) => p.path === it.path && p.sha256 === it.sha256), "표의 위치 = 올리기 계획의 위치");
  // 목록에 있는데 받지 않은 파일
  files.delete(`${at}/${twinName}`);
  eq((await make(o, fakeFs(files, []))).summary.목록에만_있는_파일, 1);
  files.set(`${at}/${twinName}`, twinBytes); files.delete(`${at}/가상_목록에없음.png`); files.delete(`${at}/가상_같은내용.png`);
  // 명령 줄: 결과 두 파일은 받은 폴더 옆 · 화면에 파일 이름 없음 · 다시 돌리면 덮지 않고 멈춤 · 만든 짝표로 올리기 계획이 그대로 돎
  const tmp = await Deno.makeTempDir({ prefix: "whub-diag-manifest-" });
  try {
    for (const [p, b] of files) { const full = `${tmp}/${p}`; await Deno.mkdir(full.slice(0, full.lastIndexOf("/")), { recursive: true }); await Deno.writeFile(full, b); }
    const run = async (tool: string, args: string[]) => {
      const c = await new Deno.Command(Deno.execPath(), { args: ["run", "-A", new URL(`../../tools/migrate/${tool}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"), ...args, `--source=${tmp}/R`, `--settings=${tmp}/S/설정.json`] }).output();
      return { code: c.code, out: new TextDecoder().decode(c.stdout) + new TextDecoder().decode(c.stderr) };
    };
    const a = await run("diag_manifest.ts", [`--listing=${tmp}/S/목록.json`]);
    ok(a.code === 0 && !a.out.includes("가상_") && a.out.includes("R.diag-manifest.json"), a.out);
    const made = JSON.parse(await Deno.readTextFile(`${tmp}/R.diag-manifest.json`));
    eq(made.length, manifest.length + 1);
    eq(JSON.parse(await Deno.readTextFile(`${tmp}/R.diag-pairs.json`)).length, manifest.length + 1);
    const again = await run("diag_manifest.ts", [`--listing=${tmp}/S/목록.json`]);
    ok(again.code === 1 && again.out.includes("이미 있습니다(덮지 않음)"), again.out);
    const p = await run("diag_media_cli.ts", ["plan", `--manifest=${tmp}/R.diag-manifest.json`]);
    ok(p.code === 0 && p.out.includes('"크기로_이음": 2') && p.out.includes('"짝_없음": 0'), p.out);
  } finally { await Deno.remove(tmp, { recursive: true }); }
});
