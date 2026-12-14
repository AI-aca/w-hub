// node tests/local/ports_free.mjs <포트...> → 모두 비었으면 0, 쓰는 중인 포트가 있으면 그 번호들을 찍고 1.
// 127.0.0.1 · 0.0.0.0 · ::1 에 잠깐 열어 본다(Windows 는 주소마다 따로 잡힐 수 있어서). ::1 이 없는 PC 는 건너뛴다.
import net from "node:net";
const tryListen = (port, host) => new Promise((ok) => {
  const s = net.createServer();
  s.once("error", (e) => ok(e.code === "EADDRNOTAVAIL" || e.code === "EAFNOSUPPORT"));
  s.listen({ port, host, exclusive: true }, () => s.close(() => ok(true)));
});
const busy = [];
for (const p of process.argv.slice(2).map(Number)) {
  for (const h of ["127.0.0.1", "0.0.0.0", "::1"]) if (!(await tryListen(p, h))) { busy.push(p); break; }
}
if (busy.length) { console.log(busy.join(" ")); process.exit(1); }
