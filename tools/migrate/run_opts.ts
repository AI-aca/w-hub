// 옮겨 오기 실행기(run.ts)의 명령 줄 옵션 읽기 — 작업 옵션(--new-students·--years·--school-years·--gifted·--same-center·--fill-school 등). 쓰는 법은 run.ts 머리말.
// 틀리면 접속하기 전에 멈춘다(아무것도 하지 않음).
import { assertTargetRef, WHUB_REFS } from "./cli.ts";

/** --new-students 값 검사: mock_exams 는 학년도 숫자만, naesin_results 는 weiz·yonsei·none 만(none 은 혼자). 틀리면 아무것도 하지 않고 멈춤 */
export function newStudentsOpt(id: string, raw: string): (number | string)[] {
  const v = raw.split(",").map((x) => x.trim()).filter(Boolean);
  if (!v.length) throw new Error("--new-students 에 값이 없습니다.");
  if (id === "mock_exams") {
    const bad = v.filter((x) => !/^\d{4}$/.test(x));
    if (bad.length) throw new Error(`mock_exams 의 --new-students 는 학년도 숫자만 받습니다(예: --new-students=2028,2027). 알 수 없는 값: ${bad.join(", ")}`);
    return v.map(Number);
  }
  if (id === "naesin_results") {
    const bad = v.filter((x) => !["weiz", "yonsei", "none"].includes(x));
    if (bad.length) throw new Error(`naesin_results 의 --new-students 는 weiz · yonsei · none 만 받습니다(예: --new-students=weiz,yonsei). 알 수 없는 값: ${bad.join(", ")}`);
    if (v.includes("none") && v.length > 1) throw new Error("naesin_results 의 --new-students=none 은 다른 값과 같이 쓸 수 없습니다(none = 새 학생을 만들지 않음).");
    return v;
  }
  throw new Error(`작업 ${id} 에는 --new-students 옵션이 없습니다.`);
}

/** --years 파일(record): {"years": {"<옛 학생 번호>": 2028, …}} 또는 그 안쪽 모양만. 학년도는 2000~2100 정수만, 틀리면 아무것도 하지 않고 멈춤 */
export function yearsOpt(raw: unknown): Record<string, number> {
  const v = (raw && typeof raw === "object" && "years" in (raw as object) ? (raw as { years: unknown }).years : raw) as Record<string, unknown>;
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("--years 파일은 {\"years\": {\"<옛 학생 번호>\": 학년도}} 모양이어야 합니다.");
  const out: Record<string, number> = {};
  for (const [k, y] of Object.entries(v)) {
    if (!/^[A-Za-z0-9-]{1,64}$/.test(k)) throw new Error("--years 파일의 열쇠는 옛 학생 번호(영문·숫자·-)여야 합니다.");
    if (!Number.isInteger(y) || (y as number) < 2000 || (y as number) > 2100) throw new Error(`--years 파일의 학년도는 2000~2100 정수여야 합니다(번호 ${k.slice(0, 8)}…).`);
    out[k] = y as number;
  }
  return out;
}

/** --decide 파일(ysie): {"decide": [{"old_id": "<옛 학생 번호>", "to": "new" | "skip" | "<W-HUB 학생 번호>"}]}. 번호만 받는다(이름 없음). 틀리면 아무것도 하지 않고 멈춤 */
export function decideOpt(raw: unknown): { old_id: string; to: string }[] {
  const v = (raw as { decide?: unknown } | null)?.decide;
  if (!Array.isArray(v) || !v.length) throw new Error('--decide 파일은 {"decide": [{"old_id": "<옛 학생 번호>", "to": "new"}]} 모양이어야 합니다.');
  const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, seen = new Set<string>();
  return v.map((x, i) => {
    const { old_id, to } = (x ?? {}) as { old_id?: unknown; to?: unknown };
    if (typeof old_id !== "string" || !uuid.test(old_id)) throw new Error(`--decide 파일 ${i + 1}번째 줄의 old_id 가 옛 학생 번호 모양이 아닙니다.`);
    if (typeof to !== "string" || !(to === "new" || to === "skip" || uuid.test(to))) throw new Error(`--decide 파일 ${i + 1}번째 줄의 to 는 new · skip · W-HUB 학생 번호 가운데 하나여야 합니다.`);
    if (seen.has(old_id)) throw new Error(`--decide 파일 ${i + 1}번째 줄의 옛 학생이 두 번 나옵니다.`);
    seen.add(old_id);
    return { old_id, to };
  });
}

/** --school-years(sci): 옮길 입시 학년도(지난 학년도 범위). "2026,2027" 또는 "2026-2027". 프로그램이 정하지 않는다 — 넣기는 이것이 꼭 있어야 함 */
export function schoolYearsOpt(v: string): number[] {
  const m = v.match(/^(20\d{2})-(20\d{2})$/);
  const ys = m ? Array.from({ length: Math.max(0, Number(m[2]) - Number(m[1]) + 1) }, (_, i) => Number(m[1]) + i) : v.split(",").map((x) => Number(x.trim()));
  if (!ys.length || ys.length > 20 || ys.some((y) => !Number.isInteger(y) || y < 2000 || y > 2100)) throw new Error("--school-years 는 2026,2027 또는 2026-2027 모양이어야 합니다(학년도 2000~2100, 20개까지).");
  return [...new Set(ys)].sort();
}

/** --center-alias(ysie): 작업공간 B 센터에 더할 옛 이름(옛 사이트의 센터 글자 하나). 앞뒤 빈칸 없이 40자까지(DB 의 옛 이름 목록과 같은 규칙) */
export function centerAliasOpt(v: string): string {
  if (!v || v !== v.trim() || v.length > 40 || /\p{Cc}/u.test(v)) throw new Error("--center-alias 는 앞뒤 빈칸 없는 센터 옛 이름 하나(40자까지)여야 합니다. 아무것도 하지 않았습니다.");
  return v;
}

/** 명령 줄 옵션 → 작업 옵션 */
export async function optsOf(args: string[], id: string): Promise<Record<string, unknown>> {
  const val = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const o: Record<string, unknown> = {};
  const ns = val("new-students");
  // 숫자 = 학년도(mock_exams), 글자 = 작업공간(naesin_results: weiz·yonsei·none)
  if (ns !== undefined) o.new_students = newStudentsOpt(id, ns);
  if (args.includes("--allow-shrink")) o.allow_shrink = true;
  const d = val("decide");
  if (d !== undefined) {
    if (id !== "mock_exams" && id !== "ysie") throw new Error(`작업 ${id} 에는 --decide 옵션이 없습니다.`);
    const raw = JSON.parse(await Deno.readTextFile(d));
    o.decide = id === "ysie" ? decideOpt(raw) : raw.decide ?? [];
  }
  const y = val("years");
  if (y !== undefined) {
    if (id !== "record") throw new Error(`작업 ${id} 에는 --years 옵션이 없습니다.`);
    o.years = yearsOpt(JSON.parse(await Deno.readTextFile(y)));
  }
  const sy = val("school-years");
  if (sy !== undefined) {
    if (id !== "sci" && id !== "ysie") throw new Error(`작업 ${id} 에는 --school-years 옵션이 없습니다.`);
    o.school_years = schoolYearsOpt(sy);
  }
  const gf = val("gifted");
  if (gf !== undefined) {
    if (id !== "sci") throw new Error(`작업 ${id} 에는 --gifted 옵션이 없습니다.`);
    if (gf !== "skip" && gf !== "column") throw new Error("--gifted 는 skip 또는 column 이어야 합니다.");
    o.gifted = gf;
  }
  const sc = val("same-center");
  if (sc !== undefined) {
    if (id !== "record" && id !== "sci" && id !== "ysie") throw new Error(`작업 ${id} 에는 --same-center 옵션이 없습니다.`);
    if (sc !== "link" && sc !== "stop") throw new Error("--same-center 는 link 또는 stop 이어야 합니다.");
    o.same_center = sc;
  }
  const ca = val("center-alias");
  if (ca !== undefined) {
    if (id !== "ysie") throw new Error(`작업 ${id} 에는 --center-alias 옵션이 없습니다.`);
    o.center_alias = centerAliasOpt(ca);
  }
  if (args.includes("--fill-school")) {
    if (id !== "record" && id !== "sci" && id !== "ysie") throw new Error(`작업 ${id} 에는 --fill-school 옵션이 없습니다.`);
    if (o.same_center !== "link") throw new Error("--fill-school 은 --same-center=link 와 함께 씁니다(학교로 잇지 못한 학생만 채움).");
    o.fill_school = true;
  }
  return o;
}

/** 실서버로 보이는 곳인지: cli:<ref> 이거나 주소의 호스트가 내 컴퓨터(localhost·127.0.0.1·::1)가 아님(run.ts 가 다시 내보냄) */
export function looksLive(target: string): boolean {
  if (target.startsWith("cli:")) return true;
  try { return !["localhost", "127.0.0.1", "[::1]", "::1"].includes(new globalThis.URL(target).hostname); } catch { return true; }
}
/** --approval=<승인 근거>(200자까지). 없으면 빈 글 */
export function approvalOf(args: string[]): string {
  const v = (args.find((a) => a.startsWith("--approval="))?.slice(11) ?? "").trim();
  if (v.length > 200) throw new Error("--approval 은 200자까지입니다. 아무것도 하지 않았습니다.");
  return v;
}
/** 배포 도구와 같은 두 가지(--confirm-prod=<넣는 곳 ref> · --approval=<승인 근거>)가 모두 있어야 한다. 접속하기 전에 본다.
 *  넣는 곳을 주소로 주면(ref 를 모름) W-HUB ref 와 견준다. 옛 DB·모르는 곳은 앞에서 그 까닭으로 멈춘다.
 *  쓰는 곳: job.prodConfirm 인 작업(run.ts) · 저장소에 올리고 지우기(record_files_copy.ts · diag_media_cli.ts) */
export function assertProdMark(what: string, target: string, args: string[]): void {
  const cliRef = target.startsWith("cli:") && target !== "cli:unknown" ? target.slice(4) : "";
  if (cliRef) assertTargetRef(cliRef);
  const ref = cliRef || WHUB_REFS[0];
  const got = args.find((a) => a.startsWith("--confirm-prod="))?.slice(15);
  const stop = (why: string) => new Error(`넣는 곳이 실서버로 보입니다. ${why} ${what} 을(를) 실제로 넣거나 되돌리려면 원장님 승인 뒤 --confirm-prod=${ref} 와 --approval="<승인 근거>" 를 함께 넘기세요. 아무것도 하지 않았습니다.`);
  if (got === undefined) throw stop("--confirm-prod 가 없습니다.");
  if (got !== ref) throw stop("--confirm-prod 값이 넣는 곳과 다릅니다.");
  const why = approvalOf(args);
  if (!why || /^<.*>$/.test(why)) throw stop("--approval(승인 근거)이 비었습니다.");
}
