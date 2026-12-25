// 로그인된 supabase CLI 부르기와, 그 곁에 늘 같이 쓰는 안전장치(넣는 곳·원본으로 쓸 수 있는 프로젝트, 비밀값 가리기, 읽기 전용 질의).
//   postgres 에 닿지 않는다 — DB 없는 도구·시험(storage_cli.ts · run_opts.ts 를 거쳐 diag_media.ts 등)도 가져온다. DB 접속은 conn.ts.
// CLI 는 WHUB_SUPABASE_CLI(시험용 가짜 CLI) 가 있으면 그것을, 없으면 `npx --yes supabase@3.4.0` 을 쓴다.
const decoder = new TextDecoder();

/** supabase CLI 부르기. cwd 를 주면 그 폴더에서(storage 명령은 내 PC 쪽 경로를 그 폴더 안의 이름으로 읽음 — storage_cli.ts) */
export async function runCli(args: string[], cwd?: string): Promise<{ out: string; err: string; code: number }> {
  const fake = Deno.env.get("WHUB_SUPABASE_CLI");
  const [cmd, pre] = fake ? ["node", [fake]]
    : Deno.build.os === "windows" ? ["cmd", ["/c", "npx", "--yes", "supabase@3.4.0"]] : ["npx", ["--yes", "supabase@3.4.0"]];
  const r = await new Deno.Command(cmd, { args: [...pre, ...args], stdout: "piped", stderr: "piped", stdin: "null", ...(cwd ? { cwd } : {}) }).output();
  return { out: decoder.decode(r.stdout), err: decoder.decode(r.stderr), code: r.code };
}
/** CLI 오류 글자 — 비밀번호가 섞일 수 없는 표준 오류의 앞 몇 줄만 */
/** 넣는 곳(대상)으로 쓸 수 있는 프로젝트는 W-HUB 하나뿐(코드에 고정, 검수 M-2). 옛 DB(옛 생기부 DB·과학고·외고 옛 DB 등)를 대상으로 주면
 *  CLI 를 부르기 전에(임시 역할도 만들지 않고) 거절한다. 시험(가짜 CLI)에서만 WHUB_TEST_TARGET_REF 를 더할 수 있다. */
export const WHUB_REFS = ["bwohwhsrwasaykydjhkh"];
export const OLD_REFS = ["xphtctpbysbbdyjaxidh", "seuovjrvfcwvzphvvfga"]; // 옛 생기부 DB · 과학고·외고 옛 DB — 원본(읽기)으로만
export function assertTargetRef(ref: string): void {
  const extra = Deno.env.get("WHUB_SUPABASE_CLI") ? (Deno.env.get("WHUB_TEST_TARGET_REF") ?? "") : "";
  if (OLD_REFS.includes(ref)) throw new Error(`프로젝트 ${ref} 은(는) 기존 운영 사이트 DB 라 넣는 곳(target)으로 쓸 수 없습니다(읽기만). target 은 W-HUB(${WHUB_REFS[0]})입니다.`);
  if (!WHUB_REFS.includes(ref) && ref !== extra) throw new Error(`넣는 곳(target)은 W-HUB(${WHUB_REFS[0]})만 됩니다. 받은 값: ${ref}`);
}
/** 파일을 받아 올 곳(원본 저장소)으로 쓸 수 있는 프로젝트는 옛 사이트뿐. 시험(가짜 CLI)에서만 다른 번호도 받는다 */
export function assertSourceRef(ref: string): void {
  if (!OLD_REFS.includes(ref) && !Deno.env.get("WHUB_SUPABASE_CLI")) throw new Error(`원본(source) 저장소는 옛 사이트(${OLD_REFS.join(" · ")})만 됩니다. 받은 값: ${ref}`);
}

/** 화면·오류에 나가는 글자에서 비밀값을 가린다(검수 M-1): 받은 비밀번호 값, 주소 속 '사용자:비밀번호@', password=·PGPASSWORD=·password 뒤 값, 저장소 키 모양(sb_secret_… · JWT) */
const secrets = new Set<string>();
export function rememberSecret(v: string | undefined): void { if (v && v.length >= 4) secrets.add(v); }
export function mask(text: string): string {
  let t = String(text ?? "");
  for (const s of secrets) t = t.split(s).join("***");
  return t.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]*@/gi, "$1***@")
    .replace(/\bsb_(?:secret|publishable)_[A-Za-z0-9_-]+/g, "***").replace(/\beyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+)*/g, "***")
    .replace(/(PGPASSWORD\s*[=:]\s*)("[^"]*"|'[^']*'|\S+)/gi, "$1***")
    .replace(/(password\s*[=:]\s*)("[^"]*"|'[^']*'|\S+)/gi, "$1***")
    .replace(/(password\s+)(?!authentication|for|is|was|must)("[^"]*"|'[^']*'|\S+)/gi, "$1***");
}
export const errHead = (e: string) => mask(e.split("\n").filter((l) => l.trim()).slice(0, 4).join(" / "));

/** 옛 DB 에서 SQL 하나를 읽기 전용으로(관리 API). 결과 첫 줄의 열들을 돌려준다. 자료는 메모리로만 받는다. */
export async function cliReadOnlyQuery(ref: string, sqlText: string): Promise<Record<string, unknown>> {
  if (!/^[a-z0-9]{20}$/.test(ref)) throw new Error("프로젝트 번호(ref) 모양이 아닙니다.");
  const dir = await Deno.makeTempDir({ prefix: "whub-sql-" });
  const file = `${dir}/extract.sql`;
  try {
    await Deno.writeTextFile(file, sqlText); // 자료 없는 SQL 만
    const r = await runCli(["db", "query", "--read-only", `--remote=${ref}`, "-o", "json", "-f", file]);
    if (r.code !== 0) throw new Error(`supabase CLI 읽기 전용 질의가 실패했습니다(종료 ${r.code}): ${errHead(r.err)}`);
    const i = r.out.indexOf("{");
    const j = JSON.parse(r.out.slice(i)) as { rows?: Record<string, unknown>[] };
    if (!j.rows?.length) throw new Error("supabase CLI 결과에 줄이 없습니다.");
    return j.rows[0];
  } finally {
    await Deno.remove(dir, { recursive: true }).catch(() => {});
  }
}
