#!/usr/bin/env node
// 시험 서버(serve.ts, deno) 앞에 두는 작은 이음 프로그램(Windows 만). 켜는 스위치 = 환경 변수 WHUB_TEST_API_FRONT=1, 기본은 꺼짐(CI 는 쓰지 않는다).
//   까닭: 원장님 PC 의 Windows 에서는 TCP 연결을 닫는 프로그램이 가끔 10초쯤 통째로 멈춘다(2026-12-31 잼: 연결을 매번 닫는 셋 — node 손님 둘과 node 서버 — 이 같은 순간에 10초 멈췄고,
//   연결 하나를 계속 쓰는 것 · 소켓이 없는 것 · 파일만 쓰는 것은 멈추지 않음. deno 는 닫을 때 0.7초대 멈춤도 자주 있음). 무엇이 멈추게 하는지는 모름.
//   이 프로그램은 deno 가 닫는 연결을 줄여 멈춤을 덜 나게 할 뿐, 이 프로그램이나 브라우저가 멈추는 것은 막지 못한다.
//   브라우저 · 시험 코드의 연결은 이 프로그램이 받아 닫고, deno 와는 열어 둔 연결을 다시 쓴다. 요청 · 답은 고치지 않는다.
//   쓰는 법: serve.ts 가 띄운다(node api_front.mjs <밖 포트>=<안 포트> …). 부른 쪽이 끝나면(표준 입력이 닫히면) 같이 끝난다.
import http from "node:http";

const pairs = process.argv.slice(2).map((x) => x.split("=").map(Number));
if (!pairs.length || pairs.flat().some((p) => !(p > 0 && p < 65536))) { console.error("쓰는 법: node tests/local/api_front.mjs <밖 포트>=<안 포트> …"); process.exit(2); }
const HOP = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding"]);
/** 머리 줄에서 연결에 관한 것만 뺌(차례 · 되풀이 그대로) */
const clean = (raw) => raw.flatMap((x, i) => (i % 2 || HOP.has(x.toLowerCase()) ? [] : [x, raw[i + 1]]));
const agent = new http.Agent({ keepAlive: true, scheduling: "fifo" });

let left = pairs.length;
for (const [port, to] of pairs) {
  http.createServer((q, r) => {
    const body = []; // 다 받은 뒤 보낸다: 손님이 보내다 끊어도 안쪽 연결을 닫지 않게
    q.on("data", (b) => body.push(b)).on("end", () => {
      const data = Buffer.concat(body), headers = clean(q.rawHeaders).filter((_, i, a) => a[i - (i % 2)].toLowerCase() !== "content-length");
      if (data.length || !["GET", "HEAD"].includes(q.method)) headers.push("content-length", String(data.length));
      const up = http.request({ host: "127.0.0.1", port: to, method: q.method, path: q.url, headers, agent }, (a) => {
        r.writeHead(a.statusCode, clean(a.rawHeaders));
        a.on("data", (b) => r.write(b)).on("end", () => r.end()); // 손님이 먼저 끊어도 답을 끝까지 읽어 연결을 다시 쓴다
      });
      up.on("error", (e) => { console.error(`api_front.mjs: ${e.message}`); r.destroy(); });
      up.end(data);
    });
    q.on("error", () => {}); r.on("error", () => {});
  }).on("error", (e) => { console.error(`api_front.mjs: ${port} ${e.message}`); process.exit(1); })
    .listen(port, () => { if (!--left) console.log("ready"); });
}
process.stdin.on("end", () => process.exit(0)).on("error", () => process.exit(0)).resume();
