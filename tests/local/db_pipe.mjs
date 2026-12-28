#!/usr/bin/env node
// 시험 DB 를 이름 있는 파이프로 잇는 작은 이음 프로그램(Windows 만). 켜는 스위치 = 환경 변수 WHUB_TEST_DB_PIPE=1, 기본은 꺼짐.
//   까닭: 원장님 PC 의 Windows 에서 deno 의 소켓이 한 번에 45ms 안팎 늦게 깨어나 DB 물음 하나가 70~120ms 걸린다(node 는 0.2ms). 파이프는 늦지 않다(2026-12-29 잼).
//   파이프로 받아 이 PC(127.0.0.1)의 그 포트로만 넘긴다. 이름에 포트가 들어(db_local.mjs pipeName) 지킴이가 그 자리 것인지 대조한다.
//   쓰는 법: node tests/local/db_pipe.mjs start|stop|run <포트> — 보통은 win_up.sh 가 부른다(setup:win · stop:win · win_up.sh pipe).
//   끄기는 그 포트 이름의 끄기 파이프로 알린다(프로세스 번호로 끄지 않는다 — 다른 자리 것이나 다른 프로그램을 끄지 않게).
import net from "node:net";
import { spawn } from "node:child_process";
import { pipeName } from "./db_local.mjs";

const [cmd, raw] = process.argv.slice(2);
const port = /^\d{1,5}$/.test(raw ?? "") ? Number(raw) : 0;
if (!["start", "stop", "run"].includes(cmd) || port < 1 || port > 65535) { console.error("쓰는 법: node tests/local/db_pipe.mjs start|stop|run <포트>"); process.exit(2); }
if (process.platform !== "win32") { console.error("db_pipe.mjs: Windows 에서만 씁니다."); process.exit(2); }
const NAME = pipeName(port), STOP = `${NAME}-stop`;
/** 그 이름의 파이프에 붙어 보기 */
const knock = (name) => new Promise((f) => { const c = net.connect(name); c.once("connect", () => { c.destroy(); f(true); }); c.once("error", () => f(false)); });
const until = async (want) => { for (let i = 0; i < 50; i++) { if (await knock(NAME) === want) return true; await new Promise((f) => setTimeout(f, 100)); } return false; };

if (cmd === "run") {
  const die = (e) => { console.error(`db_pipe.mjs: ${e.message}`); process.exit(1); };
  net.createServer((c) => {
    const s = net.connect({ host: "127.0.0.1", port, noDelay: true });
    c.on("error", () => s.destroy()); s.on("error", () => c.destroy());
    c.on("close", () => s.destroy()); s.on("close", () => c.end()); // end = DB 가 마지막에 보낸 글까지 넘긴 뒤 닫음
    c.pipe(s); s.pipe(c);
  }).on("error", die).listen(NAME);
  net.createServer(() => process.exit(0)).on("error", die).listen(STOP);
} else if (cmd === "stop") {
  if (await knock(STOP)) { await until(false); console.log(`시험 DB 파이프(${port})를 껐습니다.`); }
} else if (await knock(NAME)) {
  console.log(`시험 DB 파이프(${port})가 이미 켜져 있습니다.`);
} else {
  spawn(process.execPath, [import.meta.filename, "run", String(port)], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  if (await until(true)) console.log(`시험 DB 파이프(${port})를 켰습니다. WHUB_TEST_DB_PIPE=1 을 준 시험이 이것으로 잇습니다.`);
  else { console.error(`db_pipe.mjs: 시험 DB 파이프(${port})를 켜지 못했습니다. 시험은 소켓으로 돕니다.`); process.exitCode = 1; }
}
