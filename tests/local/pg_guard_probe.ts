// db_guard.spec.ts 가 부르는 시험용 작은 프로그램: 환경 변수가 아니라 글자로 준 주소(또는 설정)로 postgres 클라이언트를 만들고 한 번 질의한다.
//   tests/local/deno.json 이 "postgres" 를 pg_guard.ts 로 돌리므로, 바깥 주소면 첫 접속 전에 3 으로 끝나야 한다(#169 검수 Rv169 지적 2).
//   socket <호스트> <포트> = 호스트·포트는 이 PC 로 두고 접속 함수(socket)가 그 호스트로 붙게(호스트 확인을 비켜 가는 꼴, #169 확인 검수 N3)
//   default <포트> [write] = 시험 파일 59개의 꼴 그대로 `Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:<포트>/postgres"` 로 붙어
//     붙은 서버의 포트를 알린다(PROBE_PORT=…). write 면 그 DB 에 표 probe_wrote 를 만들고 한 줄 넣는다(#169 두 번째 확인 검수 새 1 — 표지 본 DB 와 쓰는 DB 가 어긋나는지)
//   path <파이프 이름> [호스트] = 접속 길을 그 파이프로 준 설정(포트는 표지를 본 DB 의 것 그대로)
//   쓰는 법: deno run -A pg_guard_probe.ts url <주소> | host <호스트> <포트> | socket <호스트> <포트> | path <이름> [호스트] | default <포트> [write]
import net from "node:net";
import postgres from "postgres";

const [kind, a, b] = Deno.args;
if (kind === "default") {
  const s = postgres(Deno.env.get("SUPABASE_DB_URL") ?? `postgres://postgres@localhost:${a}/postgres`, { max: 1, connect_timeout: 3, onnotice: () => {} });
  try {
    const [r] = await s`select current_setting('port') as p`;
    if (b === "write") await s.unsafe("create table if not exists probe_wrote(id int); insert into probe_wrote values (1)");
    // PROBE_PORT = 붙은 쪽(클라이언트가 실제로 연결한 포트 — 질의가 됐으므로 그 포트에 붙은 것). 서버 안 포트(current_setting)는 따로 적는다:
    //   CI 는 시험 DB 를 컨테이너에서 5433→5432 로 이어 서버 안 포트가 5432 라 그것으로는 어느 포트로 붙었는지 가를 수 없다(ae6d896 CI)
    const port = (s.options as unknown as { port?: number[] }).port?.[0];
    console.log(`PROBE_PORT=${port} PROBE_SERVER_PORT=${r.p}`);
  } catch (e) { console.log(`PROBE_FAILED: ${e instanceof Error ? e.message : e}`); } finally { await s.end({ timeout: 1 }); }
  Deno.exit(0);
}
const sql = kind === "url" ? postgres(a, { max: 1, connect_timeout: 3, onnotice: () => {} })
  : kind === "socket" ? postgres({ host: "localhost", port: 5433, socket: () => net.connect(Number(b), a), max: 1, connect_timeout: 3, onnotice: () => {} })
  : kind === "path" ? postgres({ host: b ?? "localhost", port: Number(Deno.env.get("PGPORT")), path: a, max: 1, connect_timeout: 3, onnotice: () => {} } as Parameters<typeof postgres>[0])
  : postgres({ host: a, port: Number(b), max: 1, connect_timeout: 3, onnotice: () => {} });
try { await sql`select 1`; console.log("PROBE_CONNECTED"); } catch (e) { console.log(`PROBE_FAILED: ${e instanceof Error ? e.message : e}`); } finally { await sql.end({ timeout: 1 }); }
