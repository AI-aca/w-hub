// 항목 116 전수 대조에서 남은 것 서버 시험.
// 71·25·92: 생기부 목록에서만 숨기기·다시 보이기(0030 admission.profiles.diag_hidden_at · areas/admission/diaghide.ts).
//   ① 권한: 열람 403 · 맡지 않은 센터 404 · 값 검사 400 · 입시 칸 번호(ver) 충돌 409 · 같은 값이면 바꾸지 않음 · 끝낸 등록은 숨기기 409 · 감사 기록
//   ② 빠지는 곳: 일괄 진단 대상(admPending) · 홈 '생기부 · 진단할 학생'(homeData) — 목록(admList)은 줄을 그대로 주고 diag_hidden 표시(화면이 생기부 목록에서만 거름)
//   ③ 그대로인 곳: 자소서·면접 목록(admEssayList·admIqList) · 학생 링크(stuHome)
//   ④ 숨긴 학생 표(admRecordListHidden): 입력 이상 · 센터 범위 · 다시 보이면 표에서 빠지고 ②가 돌아옴
// 167: 지원·합격 [학생 정보] 표의 연락처(admContacts): 입력 이상 · 센터 범위 · 끝낸 학생은 '끝낸 학생도 보기'일 때만 · 목록(admList)에는 연락처가 없음
// 자료는 모두 지어낸 가상 자료. 로컬 Postgres(db_reset 후). AI 는 부르지 않는다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { testPort } from "../local/ports.mjs";
import { race, watch } from "./race.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8096), STORE_PORT = testPort("WHUB_TEST_STORE_PORT", 8097);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const store = serveStorage(STORE_PORT);
Deno.env.set("SUPABASE_URL", store.url);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", FAKE_KEY);
serveJwks(JWKS_PORT);
const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

type J = Record<string, unknown>;
type R = { status: number; json: J };
async function call(body: J): Promise<R> {
  const res = await handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() as J };
}
const login = async (email: string, name = email) => {
  const r = await call({ action: "login", credential: await googleToken({ email, name }) });
  eq(r.status, 200, `로그인 ${email}: ${JSON.stringify(r.json)}`);
  return String(r.json.token);
};
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}, ws = "weiz") => call({ action, token, ws, ...b });
const ok200 = (r: R) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const code = (r: R) => [r.status, r.json.code];
const T: Record<string, string> = {}, S: Record<string, string> = {}, K: Record<string, number> = {};
let HOME = 0, OTHER = 0, LINK = "";
const ver = async (k: string) => Number((await sql`select ver from admission.profiles where track_id = ${K[k]}`)[0]?.ver ?? 0);
const hide = (tk: string, k: string, hidden: unknown, v: unknown) => W(tk, "admRecordListHide", { track_id: K[k], hidden, ver: v });
const rowsOf = (j: J) => j.rows as J[];
const tracks = (rs: J[]) => rs.map((r) => Number(r.track_id));
/** 일괄 진단 대상(admPending)에 이 학생 생기부가 있는지 */
const pending = async (k: string) => (ok200(await W(T.ad, "admPending")).items as J[]).some((i) => i.student_id === S[k]);
/** 홈 '생기부 · 진단할 학생' 수와 '관리 중' 수 */
const homeAdm = async () => {
  const h = ok200(await call({ action: "homeData", token: T.ad, ws: "weiz" }));
  const todo = (h.todos as J[]).find((x) => x.key === "admission");
  return { n: Number(todo?.total ?? 0), names: ((todo?.items ?? []) as J[]).map((i) => String(i.text)) };
};
let HOME0 = 0; // 숨기기 전 홈 '진단할 학생' 수(이 학생 포함)
/** 홈 '진단할 학생'에 이 학생이 있는가: 수로 확인(같은 DB 에 다른 시험 학생이 많으면 홈은 앞 몇 명 이름만 보임 — CI 는 여러 시험 파일을 한 DB 에서 돌림) + 이름이 다 보일 때는 이름도 */
const inHome = async (want: boolean, m: string, othersHidden = 0) => {
  const h = await homeAdm();
  eq(h.n, HOME0 - (want ? 0 : 1) - othersHidden, `${m}: 수`);
  if (h.names.length === h.n) eq(h.names.includes("가상숨김갑"), want, `${m}: 이름`);
};

Deno.test({ name: "준비: 영역 켜기(시험 DB 만)·계정(열람·입력·센터 1만 입력·관리)·가상 학생 셋(생기부 파일만·다른 센터·끝냄)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const C: Record<string, number> = {};
  for (const c of ok200(await call({ action: "me", token: T.owner })).centers as J[]) C[`${c.workspace_id}:${c.name}`] = Number(c.id);
  const weiz = Object.entries(C).filter(([k]) => k.startsWith("weiz:")).map(([, v]) => v);
  HOME = weiz[0]; OTHER = weiz[1];
  const m = (role: string, cids: number[] | null = null) => ({ workspace_id: "weiz", area: "admission", role, center_ids: cids });
  for (const [u, ms] of [["vw", [m("viewer")]], ["ed", [m("editor")]], ["eso", [m("editor", [HOME])]], ["ad", [m("admin")]]] as [string, J[]][]) {
    await login(`h${u}@test.kr`, `숨김${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `h${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`h${u}@test.kr`, `숨김${u}`);
  }
  await sql`update core.workspace_areas set ready = true where area = 'admission'`;
  for (const [k, c] of [["갑", HOME], ["남", OTHER], ["끝", HOME]] as [string, number][]) {
    S[k] = String(ok200(await W(T.owner, "studentSave", { name: `가상숨김${k}`, center_id: c, school_name: "가상중학교" })).id);
    ok200(await W(T.owner, "studentTrackSave", { student_id: S[k], school_year: 2028 }));
    K[k] = Number((await sql`select id::int as id from people.student_tracks where student_id = ${S[k]} and track = 'sci'`)[0].id);
    // 생기부를 올렸고(글자로 바꿈) 진단은 없음 → 일괄 진단 대상 · 홈 '진단할 학생'
    await sql`insert into admission.record_files (student_id, stage, file_name, parsed_text) values (${S[k]}, 'B', '가상.pdf', '가상 생기부 글 ' || (select name || ' ' || school_name from people.students where id = ${S[k]}::uuid))`;
  }
  LINK = String(ok200(await W(T.ed, "admLink", { track_id: K["갑"] })).token);
  ok200(await W(T.ad, "admHide", { track_id: K["끝"], hidden: true, track_ver: Number((await sql`select ver from people.student_tracks where id = ${K["끝"]}`)[0].ver) }));
  ok(await pending("갑"), "숨기기 전: 일괄 진단 대상");
  HOME0 = (await homeAdm()).n;
  ok(HOME0 >= 1, "숨기기 전: 홈 '진단할 학생' 있음");
  await inHome(true, "숨기기 전: 홈 '진단할 학생'");
}});

Deno.test({ name: "① 숨기기 권한·검사: 열람 403 · 맡지 않은 센터 404 · 값 400 · ver 409 · 같은 값 그대로 · 끝낸 등록 409 · 기록", ...opts, fn: async () => {
  eq((await hide(T.vw, "갑", true, 0)).status, 403, "열람은 못 함");
  eq(code(await hide(T.eso, "남", true, 0)), [404, "not_found"], "맡지 않은 센터");
  eq((await hide(T.ed, "갑", "yes", 0)).status, 400, "숨길지 고르지 않음");
  eq(code(await hide(T.ed, "끝", true, await ver("끝"))), [409, "done"], "끝낸 등록은 숨기지 않음(이미 생기부 목록에 없음)");
  const v0 = await ver("갑");
  eq(code(await hide(T.ed, "갑", true, v0 + 5)), [409, "conflict"], "입시 칸 번호가 다르면 덮어쓰지 않음");
  const r = ok200(await hide(T.eso, "갑", true, v0));
  eq([r.hidden, r.ver], [true, v0 + 1], "센터 1만 맡은 입력 계정도 자기 센터 학생은 숨김");
  ok((await sql`select diag_hidden_at from admission.profiles where track_id = ${K["갑"]}`)[0].diag_hidden_at instanceof Date, "숨긴 때가 남음");
  eq(ok200(await hide(T.ed, "갑", true, v0 + 1)).unchanged, true, "이미 숨김 → 바꾸지 않음");
  eq(await ver("갑"), v0 + 1, "번호도 그대로");
  const reg = (ok200(await W(T.vw, "admStudent", { student_id: S["갑"] })).regs as J[])[0];
  eq([reg.diag_hidden, reg.ver], [true, v0 + 1], "학생 화면(admStudent)도 숨김·번호를 알려 줌 — [생기부] 탭 머리 단추가 씀");
  const [lg] = await sql`select email, detail from core.audit_log where action = '생기부 목록에서 숨기기' order by id desc limit 1`;
  eq([lg.email, lg.detail.track_id], ["heso@test.kr", K["갑"]], "기록: 누가·어느 등록 줄");
}});

Deno.test({ name: "② 숨긴 줄이 빠지는 곳(일괄 진단 대상·홈 '진단할 학생') · 목록은 줄을 그대로 주고 표시만 · ③ 자소서·면접 목록과 학생 링크는 그대로", ...opts, fn: async () => {
  ok(!await pending("갑"), "일괄 진단 대상에서 빠짐");
  ok(await pending("남"), "다른 학생은 그대로");
  await inHome(false, "홈 '진단할 학생'에서 빠짐");
  const row = rowsOf(ok200(await W(T.ed, "admList"))).find((r) => Number(r.track_id) === K["갑"]);
  eq(row?.diag_hidden, true, "목록 줄은 있고 숨김 표시(생기부 목록에서만 화면이 거름)");
  eq(rowsOf(ok200(await W(T.ed, "admList"))).find((r) => Number(r.track_id) === K["남"])?.diag_hidden, false);
  ok(tracks(rowsOf(ok200(await W(T.ed, "admEssayList")))).includes(K["갑"]), "자소서 목록 그대로");
  ok(tracks(rowsOf(ok200(await W(T.ed, "admIqList")))).includes(K["갑"]), "면접 목록 그대로");
  eq((await call({ action: "stuHome", link: LINK })).status, 200, "학생 링크 그대로 열림");
  eq(ok200(await W(T.ed, "admLink", { track_id: K["갑"] })).token, LINK, "링크 복사도 그대로(같은 값)");
}});

Deno.test({ name: "④ 숨긴 학생 표: 입력 이상 · 센터 범위 · 다시 보이면 표에서 빠지고 일괄 진단·홈이 돌아옴 · 기록", ...opts, fn: async () => {
  ok200(await hide(T.ad, "남", true, await ver("남")));
  eq((await W(T.vw, "admRecordListHidden")).status, 403, "열람은 못 봄");
  const all = rowsOf(ok200(await W(T.ed, "admRecordListHidden")));
  eq(tracks(all), [K["남"], K["갑"]], "숨긴 때 최근 것부터");
  eq([all[1].name, all[1].school_year, all[1].track_status], ["가상숨김갑", 2028, "active"], "이름·입시 학년도·등록 상태");
  ok(typeof all[1].hidden_at === "string" && Number(all[1].ver) > 0, "숨긴 때·입시 칸 번호(다시 보이기에 씀)");
  eq(tracks(rowsOf(ok200(await W(T.eso, "admRecordListHidden")))), [K["갑"]], "맡은 센터 학생만");
  const r = ok200(await hide(T.ed, "갑", false, all[1].ver));
  eq(r.hidden, false, "다시 보이기");
  eq(tracks(rowsOf(ok200(await W(T.ed, "admRecordListHidden")))), [K["남"]], "표에서 빠짐");
  ok(await pending("갑"), "일괄 진단 대상으로 돌아옴");
  await inHome(true, "홈 '진단할 학생'으로 돌아옴", 1); // 이 시험 첫 줄에서 '남'도 숨김
  eq(rowsOf(ok200(await W(T.ed, "admList"))).find((r) => Number(r.track_id) === K["갑"])?.diag_hidden, false);
  const [lg] = await sql`select email from core.audit_log where action = '생기부 목록에 다시 보이기' order by id desc limit 1`;
  eq(lg.email, "hed@test.kr", "기록");
}});

// 같은 입시 칸 번호(ver)로 두 창이 같은 순간 숨기기 → 하나만 바꾸고 다른 하나는 409(500·멈춤 없음). 3회: 다른 저장 동작 시험(admission_sci_test)과 같은 횟수
Deno.test({ name: "동시 저장(틀): 두 창이 같은 번호로 숨기기 → 하나만 · 다시 보이기 둘 → 하나만", ...opts, fn: async () => {
  for (const hidden of [true, false]) {
    await race(["admRecordListHide"], { rounds: 3, statuses: [200, 409],
      setup: async () => {
        const v = await ver("갑");
        if (!!(await sql`select diag_hidden_at from admission.profiles where track_id = ${K["갑"]}`)[0]?.diag_hidden_at === hidden) ok200(await hide(T.ad, "갑", !hidden, v));
        return await ver("갑");
      },
      calls: [T.ed, T.ad].map((tk) => (v: number) => hide(tk, "갑", hidden, v)),
      check: async () => { eq(!!(await sql`select diag_hidden_at from admission.profiles where track_id = ${K["갑"]}`)[0].diag_hidden_at, hidden); } });
  }
}});

Deno.test({ name: "⑤ 167 학생 정보 연락처: 열람 403 · 입력은 연락처 · 센터 범위 · 끝낸 등록은 끝낸 학생도 보기일 때만 · 목록에는 연락처 없음", ...opts, fn: async () => {
  const sv = async (k: string, sp: string, pp: string) => {
    const s = ok200(await W(T.owner, "studentGet", { id: S[k] })).student as J;
    ok200(await W(T.owner, "studentSave", { id: S[k], ver: s.ver, name: s.name, center_id: s.center_id, school_name: s.school_name, student_phone: sp, parent_phone: pp }));
  };
  await sv("갑", "010-0000-1111", "010-0000-2222");
  await sv("남", "010-0000-3333", "");
  await sv("끝", "010-0000-4444", "010-0000-5555");
  eq((await W(T.vw, "admContacts")).status, 403, "열람에게는 연락처를 보내지 않음");
  const m = (j: J) => Object.fromEntries(rowsOf(j).filter((r) => Object.values(K).includes(Number(r.track_id))).map((r) => [Number(r.track_id), [r.parent_phone, r.student_phone]]));
  eq(m(ok200(await W(T.ed, "admContacts"))), { [K["갑"]]: ["010-0000-2222", "010-0000-1111"], [K["남"]]: ["", "010-0000-3333"] }, "입력: 관리 중 학생의 학부모·학생 연락처(끝낸 등록은 빠짐)");
  eq(m(ok200(await W(T.ed, "admContacts", { include_done: true })))[K["끝"]], ["010-0000-5555", "010-0000-4444"], "끝낸 학생도 보기");
  eq(Object.keys(m(ok200(await W(T.eso, "admContacts")))).map(Number), [K["갑"]], "맡은 센터 학생만");
  const row = rowsOf(ok200(await W(T.vw, "admList"))).find((r) => Number(r.track_id) === K["갑"])!;
  ok(!("student_phone" in row) && !("parent_phone" in row) && !JSON.stringify(row).includes("010-0000"), "학생 목록에는 연락처가 없음(열람도 보는 목록)");
}});

Deno.test({ name: "⑥ 두 학년도에 관리 중인 학생(PR #195 검수 1): 숨기기는 관리 중 줄 모두를 한 번에 · 하나만 보내면 409 · 한 줄 번호가 틀리면 모두 되돌림 · 다시 보이기도 모두 · 다른 학생 줄을 섞으면 400", ...opts, fn: async () => {
  const sid = String(ok200(await W(T.owner, "studentSave", { name: "가상숨김쌍", center_id: HOME, school_name: "가상중학교" })).id);
  for (const y of [2028, 2029]) ok200(await W(T.owner, "studentTrackSave", { student_id: sid, school_year: y }));
  await sql`insert into admission.record_files (student_id, stage, file_name, parsed_text) values (${sid}, 'B', '가상.pdf', '가상 생기부 글 ' || (select name || ' ' || school_name from people.students where id = ${sid}::uuid))`;
  const ids = (await sql`select id::int as id from people.student_tracks where student_id = ${sid} and track = 'sci' order by school_year`).map((r) => Number(r.id));
  const vOf = async (id: number) => Number((await sql`select ver from admission.profiles where track_id = ${id}`)[0]?.ver ?? 0);
  const hid = async () => (await sql`select count(*)::int as n from admission.profiles where track_id = any(${ids}::bigint[]) and diag_hidden_at is not null`)[0].n as number;
  const H = (tk: string, hidden: boolean, tr: J[]) => W(tk, "admRecordListHide", { hidden, tracks: tr });
  const home0 = (await homeAdm()).n;
  eq(code(await W(T.ed, "admRecordListHide", { track_id: ids[0], hidden: true, ver: 0 })), [409, "conflict"], "한 줄만 숨기면 다른 학년도 줄이 목록에 대신 나오므로 거절");
  eq(await hid(), 0, "아무것도 바뀌지 않음");
  eq(code(await H(T.ed, true, [{ track_id: ids[0], ver: 0 }, { track_id: ids[1], ver: 7 }])), [409, "conflict"], "한 줄 번호가 틀림");
  eq(await hid(), 0, "앞 줄도 되돌림(한 트랜잭션)");
  eq((await H(T.ed, true, [{ track_id: ids[0], ver: 0 }, { track_id: K["갑"], ver: await ver("갑") }])).status, 400, "다른 학생 줄을 섞으면 거절");
  eq(await hid(), 0);
  const r = ok200(await H(T.ed, true, [{ track_id: ids[1], ver: 0 }, { track_id: ids[0], ver: 0 }]));
  eq([r.hidden, (r.tracks as J[]).map((t) => [t.track_id, t.ver])], [true, [[ids[0], 1], [ids[1], 1]]], "둘 다 숨김 · 줄마다 새 번호");
  eq(await hid(), 2);
  ok(!(ok200(await W(T.ad, "admPending")).items as J[]).some((i) => i.student_id === sid), "일괄 진단 대상에서 빠짐");
  eq((await homeAdm()).n, home0 - 1, "홈 '진단할 학생'에서 빠짐(학생 하나)");
  eq((ok200(await W(T.ed, "admStudent", { student_id: sid })).regs as J[]).map((g) => g.diag_hidden), [true, true], "학생 화면 두 줄 모두 숨김");
  const tbl = rowsOf(ok200(await W(T.ed, "admRecordListHidden"))).filter((x) => x.student_id === sid);
  eq(tbl.length, 2, "숨긴 학생 표에 두 줄");
  ok200(await H(T.ed, false, tbl.map((x) => ({ track_id: x.track_id, ver: x.ver }))));
  eq(await hid(), 0, "다시 보이기도 두 줄 모두");
  eq((await homeAdm()).n, home0, "홈 '진단할 학생'으로 돌아옴");
  eq([await vOf(ids[0]), await vOf(ids[1])], [2, 2]);
}});

Deno.test({ name: "⑦ 작업공간 B(PR #195 검수 10): 숨기기·다시 보이기 · 학생 화면 등록 줄에 ver·diag_hidden · 목록 표시", ...opts, fn: async () => {
  const C: Record<string, number> = {};
  for (const c of ok200(await call({ action: "me", token: T.owner })).centers as J[]) C[`${c.workspace_id}:${c.name}`] = Number(c.id);
  const yc = Object.entries(C).filter(([k]) => k.startsWith("yonsei:")).map(([, v]) => v)[0];
  const sid = String(ok200(await W(T.owner, "studentSave", { name: "가상숨김외", center_id: yc, school_name: "가상중학교" }, "yonsei")).id);
  ok200(await W(T.owner, "studentTrackSave", { student_id: sid, school_year: 2028 }, "yonsei"));
  const reg0 = (ok200(await W(T.owner, "admStudent", { student_id: sid }, "yonsei")).regs as J[])[0];
  eq([reg0.diag_hidden, reg0.ver], [false, 0], "B 등록 줄도 숨김·번호를 알려 줌(학생 화면 단추가 씀)");
  const r = ok200(await W(T.owner, "admRecordListHide", { hidden: true, tracks: [{ track_id: reg0.id, ver: 0 }] }, "yonsei"));
  eq(r.hidden, true);
  const row = rowsOf(ok200(await W(T.owner, "admList", { include_done: true }, "yonsei"))).find((x) => x.student_id === sid);
  eq(row?.diag_hidden, true, "B 목록 줄에 숨김 표시(생기부 목록이 거름)");
  eq((ok200(await W(T.owner, "admStudent", { student_id: sid }, "yonsei")).regs as J[])[0].diag_hidden, true);
  ok200(await W(T.owner, "admRecordListHide", { hidden: false, tracks: [{ track_id: reg0.id, ver: (r.tracks as J[])[0].ver }] }, "yonsei"));
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); } });
