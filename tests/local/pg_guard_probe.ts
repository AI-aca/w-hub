// db_guard.spec.ts 가 부르는 시험용 작은 프로그램: 환경 변수가 아니라 글자로 준 주소(또는 설정)로 postgres 클라이언트를 만들고 한 번 질의한다.
//   tests/local/deno.json 이 "postgres" 를 pg_guard.ts 로 돌리므로, 바깥 주소면 첫 접속 전에 3 으로 끝나야 한다(#169 검수 Rv169 지적 2).
//   socket <호스트> <포트> = 호스트·포트는 이 PC 로 두고 접속 함수(socket)가 그 호스트로 붙게(호스트 확인을 비켜 가는 꼴, #169 확인 검수 N3)
//   쓰는 법: deno run -A pg_guard_probe.ts url <주소> | host <호스트> <포트> | socket <호스트> <포트>
import net from "node:net";
import postgres from "postgres";

const [kind, a, b] = Deno.args;
const sql = kind === "url" ? postgres(a, { max: 1, connect_timeout: 3, onnotice: () => {} })
  : kind === "socket" ? postgres({ host: "localhost", port: 5433, socket: () => net.connect(Number(b), a), max: 1, connect_timeout: 3, onnotice: () => {} })
  : postgres({ host: a, port: Number(b), max: 1, connect_timeout: 3, onnotice: () => {} });
try { await sql`select 1`; console.log("PROBE_CONNECTED"); } catch (e) { console.log(`PROBE_FAILED: ${e instanceof Error ? e.message : e}`); } finally { await sql.end({ timeout: 1 }); }
