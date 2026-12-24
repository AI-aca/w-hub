// 옮겨 오기(기존 DB → W-HUB) 공통 틀.
// 한 작업(Job)은 SQL 조각 몇 개다. 두 DB 주소로 직접 접속해 실행한다(로컬 시험·CI·실서버 모두 run.ts 하나).
// 원본은 읽기 전용 트랜잭션으로 읽기만 한다. W-HUB 쪽은 한 트랜잭션이며, 대조가 어긋나면 예외로 전부 되돌린다.
//
// 개인정보가 DB 로그에 남지 않게(4-D 검수 H-1, 실서버 log_statement=ddl · log_min_error_statement=error):
//   - 옛 자료(이름 등)는 SQL 글자 안에 넣지 않는다. 임시 표를 만드는 문장(DDL)과 자료 넣기를 따로 보내고, 자료는 매개변수($1)로만 보낸다.
//   - 그 뒤 문장들은 자료가 없는 SQL 이며 임시 표 _in 에서 읽는다(오래 걸려 auto_explain 에 걸려도 자료 값이 없다).
//   - plpgsql 작업(job.plpgsql)은 넣기 전체를 DO 한 덩어리로 돌리고, 오류가 나면 값(DETAIL·'Failing row contains …')을 떼고 다시 낸다.
//   - 예전 'SQL 편집기에 붙일 스크립트'(target-sql·plan-sql)는 자료를 SQL 글자로 보내므로 없앴다.

export interface Job {
  id: string;
  /** 사람이 읽는 출처(프로젝트·표) */
  source: string;
  /** 사람이 읽는 대상(W-HUB 표) */
  target: string;
  /** 원본에서 실행. 열 하나(data)에 {"rows": [...], "check": {...}} 를 돌려준다. check 에는 반드시 rows(옮길 줄 수)가 있다. */
  extract: string;
  /** W-HUB 에서 실행. 임시 표 _in(d jsonb) 의 d->'rows'(옵션은 d->'opts')를 읽어 넣는다. 다시 돌려도 같은 결과여야 한다.
   *  plpgsql 가 true 면 plpgsql 문장 목록(DO 안에 들어감, 변수 v_n·v_m·v_rec 사용 가능), 아니면 SQL 문장 목록. */
  load: string;
  plpgsql?: boolean;
  /** W-HUB 에서 실행. extract 의 check 와 같은 키를 가진 jsonb 한 값을 돌려준다. */
  checkTarget: string;
  /** (선택) 미리 보기: 임시 표 _in 을 읽는 SELECT 한 문장(jsonb 한 값). 쓰지 않는다(읽기 전용으로 바꾼 뒤 실행). */
  plan?: string;
  /** (선택) 넣은 뒤 결과 요약 SELECT(jsonb 한 값). 실행 기록(detail.report)과 결과에 나온다. */
  report?: string;
  /** (선택) 되돌리기: plpgsql 문장 목록. 결과는 임시 표 _undo(r jsonb) 에 한 줄 넣는다. 자료가 없는 SQL 이다. */
  undo?: string;
  /** (선택) 실서버로 보이는 곳(cli:<ref> 또는 localhost 가 아닌 주소)에 '넣기'(run --apply)·'되돌리기'(undo --apply)를 할 때
   *  명령 줄에 --live-ok=<이 글자> 를 함께 넘겨야만 돈다(6-7: 시험 DB 에서만 쓰는 프로그램 — 실제 옮기기는 원장님 승인 뒤 총괄이 한다). */
  liveConfirm?: string;
  /** (선택) true 면 실서버로 보이는 곳에 넣기·되돌리기를 할 때 배포 도구(tools/deploy.mjs)와 같은 두 가지가 꼭 있어야 한다:
   *  --confirm-prod=<W-HUB 프로젝트 ref> · --approval="<승인 근거>". 승인 글은 실행 기록(core.migration_runs detail.approval)에 남는다. */
  prodConfirm?: boolean;
  /** (선택) 원본을 읽은 바로 뒤 줄마다 칸을 더한다(줄 수는 그대로 — 대조값 check 는 원본 칸으로 만든 그대로).
   *  옛 글자 칸 안의 JSON 풀기·파일 이름 풀기처럼 W-HUB 의 TS 함수로 해야 같은 결과가 나는 일에 쓴다(6-12). 더한 칸은 전수 대조가 원본에서 다시 만들어 견준다 */
  derive?: (rows: Record<string, unknown>[]) => void;
}

/** 원본 결과 풀기 + 작업의 derive(있으면) */
export function parseFor(job: Job, raw: unknown): ExtractResult {
  const r = parseExtract(raw);
  if (job.derive) {
    job.derive(r.rows as Record<string, unknown>[]);
    if (r.rows.length !== r.check.rows) throw new Error("derive 가 줄 수를 바꿨습니다.");
  }
  return r;
}

export interface ExtractResult {
  rows: unknown[];
  check: Record<string, number>;
}

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function parseExtract(raw: unknown): ExtractResult {
  const v = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!v || typeof v !== "object") throw new Error("extract 결과가 JSON 이 아닙니다.");
  const { rows, check } = v as { rows?: unknown; check?: unknown };
  if (!Array.isArray(rows)) throw new Error("extract 결과에 rows 배열이 없습니다.");
  if (!check || typeof check !== "object" || typeof (check as Record<string, unknown>).rows !== "number") {
    throw new Error("extract 결과 check 에 rows(숫자)가 없습니다.");
  }
  if ((check as Record<string, number>).rows !== rows.length) throw new Error("check.rows 와 rows 개수가 다릅니다.");
  return { rows, check: check as Record<string, number> };
}

/** 임시 표 _in 만들기(DDL — 자료 없음)와 자료 넣기(매개변수)는 반드시 따로 보낸다. */
export const IN_DDL = "create temp table _in(d jsonb) on commit drop";
export const IN_INSERT = "insert into _in values ($1::jsonb)";
/** _in 의 rows 를 한 번만 풀어 둔 임시 표 _rows(t = 줄 종류, x = 줄). 입시 작업(ROWS)이 줄을 고를 때마다 큰 자료(수십 MB)를 다시 풀지 않게 —
 *  줄마다 도는 하위 조회에서 다시 풀면 실제 크기에서 시간 한도로 멈췄다(12-09). 옛 번호(x->>'id')로 찾는 하위 조회가 색인을 타게 색인·통계를 둔다.
 *  자료(DDL 에 자료 없음)·결과는 _in 과 같다. run.ts 가 자료를 넣은 뒤(미리 보기는 읽기 전용으로 바꾸기 전에) 만든다. */
export const IN_ROWS = "create temp table _rows on commit drop as select x->>'t' as t, x from _in, jsonb_array_elements(d->'rows') as e(x); " +
  "create index on _rows (t, (x->>'id')); analyze _rows";

/** plpgsql 문장 목록을 DO 한 덩어리로 감싼다. 오류는 값 없이(상태 코드·표·제약 이름만) 다시 낸다. 직접 낸 오류(P0001)는 글자 그대로(개수만 담는다). */
export function plBlock(body: string): string {
  return `do $wh_pl$
declare v_n bigint; v_m bigint; v_rec record;
begin
${body.trim()}
exception when others then
  declare st text; msg text; con text; tbl text;
  begin
    get stacked diagnostics st = returned_sqlstate, msg = message_text, con = constraint_name, tbl = table_name;
    if st = 'P0001' then raise exception using message = msg, errcode = 'P0001'; end if;
    raise exception using errcode = st,
      message = format('옮기기 실패(%s) 표 %s · 제약 %s — 어긋난 값은 개인정보라 적지 않습니다', st, coalesce(nullif(tbl, ''), '-'), coalesce(nullif(con, ''), '-'));
  end;
end $wh_pl$`;
}

/** 되돌리기 SQL(트랜잭션 하나). 자료가 없으므로 W-HUB SQL 편집기에 붙여도 된다. 기본은 시험 실행(rollback). */
export function undoScript(job: Job, opt: { apply: boolean }): string {
  if (!job.undo) throw new Error(`작업 ${job.id} 에는 되돌리기가 없습니다.`);
  return [`-- W-HUB 옮겨 오기 되돌리기: ${job.id}`, `-- ${opt.apply ? "실제 되돌리기(commit)" : "시험 실행(rollback, 바뀌는 것 없음)"}`,
    "begin;", "create temp table _undo(r jsonb) on commit drop;", plBlock(job.undo) + ";", "select r as undo from _undo;",
    opt.apply ? "commit;" : "rollback;", ""].join("\n");
}
