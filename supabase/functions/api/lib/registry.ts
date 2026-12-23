// 모든 서버 요청은 여기서 정의한다. 권한 검사는 액션마다 손으로 쓰지 않고 선언(who)으로 한다.
//   who: "public"  로그인 없이(설정·로그인)
//        "user"    로그인한 승인 계정
//        "owner"   원장만(계정·권한·로그·명부 관리)
//        { area, need }  작업공간(body.ws)의 그 영역에 need 이상 권한(area 가 배열이면 그중 하나)
import type { Tx } from "./db.ts";
import { db } from "./db.ts";
import { type Me, requireOwner, requireUser } from "./auth.ts";
import { type AreaAccess, type Need, requireArea } from "./perm.ts";
import { areaOpen } from "./area_open.ts";
import { fail, str } from "./util.ts";

export interface Ctx { ip: string; ua: string }
export type Body = Record<string, unknown>;
export type Who = "public" | "user" | "owner" | { area: string | string[]; need: Need };

export interface Run {
  tx: Tx;
  body: Body;
  ctx: Ctx;
  me: Me;          // public 이면 빈 값
  ws: string;      // 영역 액션일 때 작업공간
  access: AreaAccess | null;
}

export interface Action {
  name: string;
  who: Who;
  /** true 면 트랜잭션 없이 run 을 부른다(로그인처럼 여러 트랜잭션이 필요할 때). tx 는 쓰지 않는다. */
  raw?: boolean;
  run: (r: Run) => Promise<unknown>;
  /** 있으면 run(트랜잭션 안) 이 끝나 DB 연결을 놓은 뒤, run 의 결과를 받아 부른다. 바깥 서비스를 기다리는 동안 DB 연결을 잡지 않게(5-D 검수 M-3). tx 는 쓰지 않는다. */
  after?: (prep: unknown, r: Run) => Promise<unknown>;
  /** 교착(40P01)·직렬화 실패(40001)로 거래가 깨지면 처음부터 다시 하는 횟수(기본 0). 거래는 통째로 되돌려지므로 다시 해도 반쯤 쓴 것이 남지 않는다.
   *  run 안에서 바깥 서비스를 부르지 않는 동작에만 준다(학생 응시 동작 — lib/diag_exam.ts) */
  retry?: number;
}
/** 다시 해도 되는 DB 오류: 교착 · 직렬화 실패 */
export const RETRY_CODES = new Set(["40P01", "40001"]);
const retryable = (e: unknown) => RETRY_CODES.has(String((e as { code?: unknown })?.code ?? ""));

const NOBODY: Me = { email: "", name: "", is_owner: false };

export function defineAction(a: Action): Action {
  if (!/^[a-z][a-zA-Z0-9]{1,40}$/.test(a.name)) throw new Error(`액션 이름 규칙 위반: ${a.name}`);
  return a;
}

export async function runAction(a: Action, body: Body, ctx: Ctx): Promise<unknown> {
  if (a.raw) {
    if (a.who !== "public") throw new Error("raw 액션은 public 만 가능");
    return await a.run({ tx: null as unknown as Tx, body, ctx, me: NOBODY, ws: "", access: null });
  }
  if (a.after) {
    const seen: { r?: Run } = {};
    const prep = await runAction({ ...a, after: undefined, run: (r) => { seen.r = r; return a.run(r); } }, body, ctx);
    return await a.after(prep, { ...seen.r!, tx: null as unknown as Tx });
  }
  for (let tries = 0; ; tries++) {
    try {
      return await inTx(a, body, ctx);
    } catch (e) {
      if (tries >= (a.retry ?? 0) || !retryable(e)) throw e;
      await new Promise((r) => setTimeout(r, (20 + Math.floor(Math.random() * 80)) * (tries + 1))); // 같이 깨진 상대와 다시 부딪히지 않게 조금 기다림
    }
  }
}

function inTx(a: Action, body: Body, ctx: Ctx): Promise<unknown> {
  return db(async (tx) => {
    if (a.who === "public") return await a.run({ tx, body, ctx, me: NOBODY, ws: "", access: null });
    const me = await requireUser(tx, body.token);
    if (a.who === "user") return await a.run({ tx, body, ctx, me, ws: "", access: null });
    if (a.who === "owner") {
      requireOwner(me);
      return await a.run({ tx, body, ctx, me, ws: str(body.ws, 20), access: null });
    }
    const ws = str(body.ws, 20);
    if (!ws) fail("작업공간이 없습니다.");
    // 권한(need 이상)과 열림(core.workspace_areas.ready, 원장은 안 봄)을 **같은 영역에서** 함께 확인한다(lib/area_open.ts 한 곳).
    // 영역을 여럿 주면 두 조건을 모두 만족하는 영역이 하나라도 있어야 통과하고, 그 영역의 권한(센터 범위)을 쓴다 —
    // 권한은 A 에만 있고 열린 것은 B 뿐이면 통과하지 않는다(PR #81 검수 R8kP 높음-1 과 같은 문제). 영역 하나인 액션의 동작은 그대로.
    // 아직 켜지 않은 영역은 화면 메뉴뿐 아니라 서버도 원장만 쓰게 한다(영역 켜기 전 운영 변화 0).
    const access = await areaOpen(tx, me, ws, a.who.area, a.who.need);
    if (!access) {
      await requireArea(tx, me, ws, a.who.area, a.who.need); // 권한이 없으면 전과 같은 '권한 없음' 오류
      fail("아직 열지 않은 영역입니다. 원장님이 영역을 켠 뒤에 쓸 수 있습니다.", 403, "area_closed");
    }
    return await a.run({ tx, body, ctx, me, ws, access });
  });
}
