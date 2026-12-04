// 모든 서버 요청은 여기서 정의한다. 권한 검사는 액션마다 손으로 쓰지 않고 선언(who)으로 한다.
//   who: "public"  로그인 없이(설정·로그인)
//        "user"    로그인한 승인 계정
//        "owner"   원장만(계정·권한·로그·명부 관리)
//        { area, need }  작업공간(body.ws)의 그 영역에 need 이상 권한(area 가 배열이면 그중 하나)
import type { Tx } from "./db.ts";
import { db } from "./db.ts";
import { type Me, requireOwner, requireUser } from "./auth.ts";
import { type AreaAccess, type Need, requireArea } from "./perm.ts";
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
}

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
  return await db(async (tx) => {
    if (a.who === "public") return await a.run({ tx, body, ctx, me: NOBODY, ws: "", access: null });
    const me = await requireUser(tx, body.token);
    if (a.who === "user") return await a.run({ tx, body, ctx, me, ws: "", access: null });
    if (a.who === "owner") {
      requireOwner(me);
      return await a.run({ tx, body, ctx, me, ws: str(body.ws, 20), access: null });
    }
    const ws = str(body.ws, 20);
    if (!ws) fail("작업공간이 없습니다.");
    const access = await requireArea(tx, me, ws, a.who.area, a.who.need);
    // 아직 켜지 않은 영역(core.workspace_areas.ready = false)은 화면 메뉴뿐 아니라 서버도 원장만 쓰게 한다(영역 켜기 전 운영 변화 0).
    // 영역을 여럿 주면 그중 하나라도 켜져 있으면 통과. 켜져 있는 영역의 동작은 그대로.
    if (!me.is_owner) {
      const areas = Array.isArray(a.who.area) ? a.who.area : [a.who.area];
      const [r] = await tx`select exists (select 1 from core.workspace_areas where workspace_id = ${ws} and area = any(${areas}) and ready) as ok`;
      if (!r.ok) fail("아직 열지 않은 영역입니다. 원장님이 영역을 켠 뒤에 쓸 수 있습니다.", 403, "area_closed");
    }
    return await a.run({ tx, body, ctx, me, ws, access });
  });
}
