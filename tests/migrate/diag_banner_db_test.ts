// 온라인 진단 옮기기 — 성적표 배너(core.brand_assets 작업공간 공통 banner 자리, 0036)를 실제 시험 DB 에서 끝까지. 가상 자료·가상 그림만.
//   WHUB_TEST_SLOT=1 bash -c 'source tests/local/slot.sh && bash tests/local/db_reset.sh' && cd tests/migrate && WHUB_TEST_SLOT=1 deno test -A diag_banner_db_test.ts
// ① 처음: run --apply 가 배너 자리에 넣고 장부(job diag_banner)에 적음 · 대조 같음 · 다시 돌리면 같음 · undo 가 지움(다른 줄과 같은 방식)
// ② 원장님이 화면에서 먼저 올린 배너가 있으면: 덮지 않고 건너뜀(개수) · 그 배너 그대로 · 장부에 안 적음 · undo 도 그대로 둠
// ③ 옮긴 뒤 화면에서 배너를 바꾸면: 다시 돌려도 덮지 않고 건너뜀 · undo 는 바뀐 배너를 남김
// 끝나면 옮긴 줄·흉내 낸 배너를 지워 빈 DB 로 돌려 둔다.
import "../local/guard_first.ts"; // 맨 앞: 시험 DB 지킴이
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import postgres from "postgres";
import { sha256 } from "../../tools/migrate/diag_compare.ts";
import { projectDiag } from "../../tools/migrate/diag_project.ts";
import { type DiagSource, KINDS, parseDiag, type Records } from "../../tools/migrate/diag_sheet.ts";
import { planDiag, runDiag, undoDiag } from "../../tools/migrate/diag_store.ts";
import { sqlStore } from "../../tools/migrate/diag_store_sql.ts";
import { WS } from "../../tools/migrate/diag_sql_write.ts";
import { fakeSource } from "./diag_kit.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
const T = { sanitizeResources: false, sanitizeOps: false };
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const count = async (q: string) => Number((await sql.unsafe(q))[0].n);

/** 2×1 PNG 머리(로고 자리 규칙이 가로·세로를 읽는 곳까지) + 가상 꼬리 */
const png = (tail: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1, 8, 6, 0, 0, 0, tail]);
async function source(): Promise<DiagSource> {
  const src = fakeSource(3);
  const all = [...src.folders, ...src.backups].flatMap((f) => [...f.images, ...f.audios]);
  for (const m of [...all, ...src.brand]) m.sha256 = await sha256(`가상 ${m.drive_id} ${m.name}`);
  const b = png(1);
  src.brand[1] = { ...src.brand[1], name: "academy_banner.png", bytes: b.length, sha256: await sha256Bytes(b), data: b };
  return src;
}
async function sha256Bytes(b: Uint8Array) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", b as Uint8Array<ArrayBuffer>))].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const records = async (): Promise<Records> => projectDiag(parseDiag(await source()).records, "2026-12-18").records;
const banner = () => sql`select mime, width, height, data, updated_by from core.brand_assets where workspace_id = ${WS} and slot = 'banner' and center_id is null`;
const ledger = () => count("select count(*) as n from core.migration_rows where job = 'diag_banner'");
const kindOf = (p: { kinds: { kind: string; insert: number; update: number; same: number; remove: number; skip: number }[] }) => {
  const k = p.kinds.find((x) => x.kind === "banner")!;
  return [k.insert, k.update, k.same, k.remove, k.skip];
};

Deno.test("성적표 배너: 처음 넣기 · 화면에서 먼저 올린 배너는 덮지 않음 · 옮긴 뒤 바꾼 배너도 덮지 않음 · 되돌리기", T, async () => {
  const store = sqlStore(URL);
  try {
    eq((await banner()).length, 0, "빈 시험 DB 에서 시작");
    const rs = await records();
    eq(rs.banner.length, 1);
    ok(KINDS.includes("banner"));
    // ① 처음
    const r1 = await runDiag(store, rs, true);
    eq(kindOf(r1.plan), [1, 0, 0, 0, 0]);
    const [b1] = await banner();
    eq([b1.mime, b1.width, b1.height, [...b1.data], b1.updated_by], ["image/png", 2, 1, [...png(1)], "옛 자료(진단)"]);
    eq(await ledger(), 1);
    eq(kindOf((await runDiag(store, rs, true)).plan), [0, 0, 1, 0, 0], "다시 돌리면 같음");
    const u1 = await undoDiag(store, true);
    eq(u1.removed["성적표 배너"], 1);
    eq([(await banner()).length, await ledger()], [0, 0]);
    // ② 원장님이 화면에서 먼저 올린 배너(장부 밖)
    await sql`insert into core.brand_assets (workspace_id, slot, center_id, mime, data, width, height, updated_by) values (${WS}, 'banner', null, 'image/png', ${png(9)}, 2, 1, '원장 흉내')`;
    eq(kindOf(await planDiag(store, rs)), [0, 0, 0, 0, 1], "건너뜀으로 셈");
    const r2 = await runDiag(store, rs, true);
    eq([kindOf(r2.plan), r2.skipped_diff], [[0, 0, 0, 0, 1], 1]);
    const [b2] = await banner();
    eq([[...b2.data], b2.updated_by, await ledger()], [[...png(9)], "원장 흉내", 0], "화면 배너 그대로 · 장부에 안 적음");
    await undoDiag(store, true);
    eq((await banner())[0]?.updated_by, "원장 흉내", "되돌리기도 화면 배너는 그대로");
    await sql`delete from core.brand_assets where workspace_id = ${WS} and slot = 'banner'`;
    // ③ 옮긴 뒤 화면에서 바꿈
    await runDiag(store, rs, true);
    await sql`update core.brand_assets set data = ${png(7)}, updated_by = '원장 흉내' where workspace_id = ${WS} and slot = 'banner' and center_id is null`;
    const r3 = await runDiag(store, rs, true);
    eq(kindOf(r3.plan), [0, 0, 0, 0, 1]);
    eq([...(await banner())[0].data], [...png(7)], "바꾼 배너를 덮지 않음");
    const u3 = await undoDiag(store, true);
    eq(u3.kept_touched["성적표 배너"], 1);
    eq((await banner())[0]?.updated_by, "원장 흉내");
  } finally {
    // 빈 DB 로: 남긴 배너·장부(옮긴 줄은 undo 가 지웠고, 사람이 고친 것으로 남긴 줄은 여기서)
    await sql`delete from core.brand_assets where workspace_id = ${WS} and slot = 'banner'`;
    await sql`delete from core.migration_rows where job = 'diag_banner'`;
    await undoDiag(store, true);
    await sql`delete from core.migration_rows where job like 'diag\\_%'`;
    strictEqual(await count("select count(*) as n from bank.papers"), 0);
    await sql.end();
  }
});
