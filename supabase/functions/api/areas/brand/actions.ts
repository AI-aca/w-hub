// 로고 자리(항목 117 넷째, docs/화면_기준.md 4-9): 작업공간마다 top(위 띠) · doc(밝은 바탕 큰 로고 — 로그인·출력물 머리) · icon(브라우저 탭) · banner(온라인 진단 성적표 인쇄 쪽마다 오른쪽 아래, 0036).
//   brandGet  — 로그인 없이(로그인 화면에도 로고가 뜬다). 로고 내용만 주고 다른 것은 아무것도 주지 않는다.
//               로그인 없이는 로그인 화면에 쓰는 자리(doc)만 준다. 위 띠(top)·탭 그림(icon)은 로그인한 사람(token)에게만(#158 검수 낮음 1 — 로그인 없는 큰 응답을 줄임).
//               have = { "작업공간/자리": 판 } 을 받으면 판이 같은 것은 내용을 빼고 판만 준다(브라우저가 기억한 것을 다시 받지 않게).
//   brandSave · brandClear — 원장만(관리 메뉴), 변경 기록(core.audit_log)에 남김.
//   센터별 출력물 로고(0029, 총괄 결정 2): center(센터 번호)를 주면 그 센터 줄(출력물 로고 doc 자리만, 그 작업공간의 센터만). 빼면 작업공간 공통.
//     brandGet 은 로그인한 사람에게 공통 + 그 사람이 들어갈 수 있는 작업공간의 센터 것을 한 번에 준다(화면이 센터 → 공통 → 글자 차례로 고름, web shared/core/brand.ts paperLogo).
//     원장에게는 지난 센터(운영 중이 아닌 센터 — me 의 센터 목록에 없는 것) 목록도 준다(관리 설정에서 지난 센터에도 로고를 올리게, #181 검수 5).
// 받는 종류는 PNG·WebP 둘 — 이름이 아니라 파일 머리 바이트로 본다(SVG·다른 종류는 거절). 크기는 400KB 까지.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { type Me, requireUser } from "../../lib/auth.ts";
import { accessMap } from "../../lib/perm.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, str } from "../../lib/util.ts";

type B = Record<string, unknown>;
export const SLOTS = ["top", "doc", "icon", "banner"] as const;
export const MAX_BYTES = 400 * 1024;
const SLOT_KO: Record<string, string> = { top: "위 띠", doc: "큰 로고", icon: "탭 그림", banner: "성적표 배너" };

async function wsOf(tx: Tx, raw: unknown): Promise<string> {
  const ws = typeof raw === "string" ? str(raw, 20) : "";
  if (!ws) fail("작업공간이 없습니다.");
  const [w] = await tx`select id from core.workspaces where id = ${ws}`;
  if (!w) fail("없는 작업공간입니다.");
  return ws;
}
/** 센터(없으면 null = 공통). 센터 로고는 출력물 로고(doc) 자리만, 그 작업공간의 센터만 */
async function centerOf(tx: Tx, ws: string, slot: string, raw: unknown): Promise<number | null> {
  if (raw === undefined || raw === null || raw === "") return null;
  const c = Number(raw);
  if (!Number.isSafeInteger(c) || c <= 0) fail("센터를 다시 골라 주세요.");
  if (slot !== "doc") fail("센터별 로고는 출력물 로고 자리만 있습니다.");
  const [x] = await tx`select name from org.centers where id = ${c} and workspace_id = ${ws}`;
  if (!x) fail("이 작업공간의 센터가 아닙니다.", 400, "brand_center");
  return c;
}
function slotOf(raw: unknown): string {
  const s = typeof raw === "string" ? raw : "";
  if (!(SLOTS as readonly string[]).includes(s)) fail("로고 자리가 올바르지 않습니다.");
  return s;
}

/** 파일 머리 바이트로 종류와 가로·세로를 읽는다. PNG·WebP 가 아니면 null */
export function sniff(b: Uint8Array): { mime: "image/png" | "image/webp"; w: number; h: number } | null {
  const u32be = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const ascii = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  if (b.length >= 24 && b[0] === 0x89 && ascii(1, 3) === "PNG" && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a && ascii(12, 4) === "IHDR") {
    return { mime: "image/png", w: u32be(16), h: u32be(20) };
  }
  if (b.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const kind = ascii(12, 4);
    if (kind === "VP8X") return { mime: "image/webp", w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (kind === "VP8L" && b[20] === 0x2f) {
      const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { mime: "image/webp", w: 1 + (v & 0x3fff), h: 1 + ((v >>> 14) & 0x3fff) };
    }
    if (kind === "VP8 " && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return { mime: "image/webp", w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff };
  }
  return null;
}

function decode(raw: unknown): Uint8Array {
  const s = typeof raw === "string" ? raw.replace(/^data:[^,]*,/, "") : "";
  // 크기는 풀기 전에 먼저 본다(큰 글을 풀어 보지 않게) — 글자 수로 400KB 를 넘으면 크기 거절, 모양이 base64 가 아니면 파일 거절
  if (s.length > Math.ceil((MAX_BYTES * 4) / 3) + 8) fail(`로고 파일은 ${MAX_BYTES / 1024}KB 까지입니다.`, 400, "brand_size");
  if (!s || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) fail(`로고 파일은 PNG·WebP, ${MAX_BYTES / 1024}KB 까지입니다.`, 400, "brand_file");
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export default [
  defineAction({
    name: "brandGet", who: "public",
    run: async ({ tx, body }) => {
      const have = body.have && typeof body.have === "object" && !Array.isArray(body.have) ? body.have as B : {};
      // 열쇠가 맞으면(승인된 계정) 모든 자리, 아니면(없음·만료) 로그인 화면 자리만 — 오류로 끊지 않는다(로그인 화면은 열쇠 없이 부른다)
      let me: Me | null = null;
      if (body.token) { try { me = await requireUser(tx, body.token); } catch { me = null; } }
      const slots = me ? [...SLOTS] : ["doc"];
      // 센터 줄은 그 사람이 들어갈 수 있는 작업공간 것만(#181 검수 3 — 응답·브라우저 기억이 남의 작업공간 센터 수만큼 커지지 않게). 공통 줄은 앞과 같다
      const mine = me ? Object.keys(await accessMap(tx, me)) : [];
      const rows = await tx`select workspace_id, slot, center_id::int as center_id, mime, width, height, (extract(epoch from updated_at) * 1000)::bigint::text as v,
                                   translate(encode(data, 'base64'), E'\n', '') as b64
                            from core.brand_assets where slot in ${tx(slots)} and (center_id is null or workspace_id = any(${mine}))
                            order by workspace_id, slot, center_id nulls first`;
      const past = me?.is_owner
        ? await tx`select id::int as id, workspace_id as ws, name from org.centers where not (active and kind = 'current') order by workspace_id, sort, name`
        : [];
      return {
        ok: true,
        ...(me?.is_owner ? { past_centers: past } : {}),
        items: rows.map((r) => {
          const key = `${r.workspace_id}/${r.slot}${r.center_id ? `/${r.center_id}` : ""}`;
          const same = have[key] === r.v;
          return { ws: r.workspace_id, slot: r.slot, ...(r.center_id ? { center: r.center_id } : {}), v: r.v, mime: r.mime, w: r.width, h: r.height, ...(same ? {} : { b64: r.b64 }) };
        }),
      };
    },
  }),

  defineAction({
    name: "brandSave", who: "owner",
    run: async ({ tx, body, me }) => {
      const ws = await wsOf(tx, body.ws);
      const slot = slotOf(body.slot);
      const center = await centerOf(tx, ws, slot, body.center);
      const data = decode(body.data);
      if (data.length > MAX_BYTES) fail(`로고 파일은 ${MAX_BYTES / 1024}KB 까지입니다(지금 ${Math.ceil(data.length / 1024)}KB).`, 400, "brand_size");
      const k = sniff(data) ?? fail("로고는 PNG·WebP 그림만 받습니다(SVG·다른 종류는 받지 않음).", 400, "brand_type");
      if (k.w < 1 || k.h < 1 || k.w > 4000 || k.h > 4000) fail("로고 그림의 가로·세로를 읽지 못했습니다. 다른 파일로 올려 주세요.", 400, "brand_type");
      await tx`insert into core.brand_assets (workspace_id, slot, center_id, mime, data, width, height, updated_by)
               values (${ws}, ${slot}, ${center}, ${k.mime}, ${data}, ${k.w}, ${k.h}, ${me.email})
               on conflict (workspace_id, slot, (coalesce(center_id, 0))) do update set mime = excluded.mime, data = excluded.data, width = excluded.width,
                 height = excluded.height, updated_at = now(), updated_by = excluded.updated_by`;
      await log(tx, me.email, "brandSave", { slot, slot_ko: SLOT_KO[slot], ...(center ? { center_id: center } : {}), mime: k.mime, bytes: data.length, w: k.w, h: k.h }, ws);
      return { ok: true };
    },
  }),

  defineAction({
    name: "brandClear", who: "owner",
    run: async ({ tx, body, me }) => {
      const ws = await wsOf(tx, body.ws);
      const slot = slotOf(body.slot);
      const center = await centerOf(tx, ws, slot, body.center);
      const gone = await tx`delete from core.brand_assets where workspace_id = ${ws} and slot = ${slot} and coalesce(center_id, 0) = ${center ?? 0} returning slot`;
      if (gone.length) await log(tx, me.email, "brandClear", { slot, slot_ko: SLOT_KO[slot], ...(center ? { center_id: center } : {}) }, ws);
      return { ok: true, cleared: gone.length > 0 };
    },
  }),
];
