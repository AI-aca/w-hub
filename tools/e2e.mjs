#!/usr/bin/env node
// 화면 시험 띄우기(npm run test:e2e, 항목 117): Windows 에서는 TMPDIR·TEMP·TMP 를 사용자 임시 폴더 아래 whub-e2e-… 로 돌린 뒤 Playwright 를 띄운다.
//   Playwright 는 설정 파일을 따로 읽는 프로세스에서 돌려, 설정 안에서 바꾼 환경은 시험 일꾼(브라우저 프로필·첨부)에게 가지 않는다 — 그래서 띄우기 전에 바꾼다.
//   이미 whub- 폴더(tools/verify.sh 의 whub-slotN-…)를 가리키면 그대로 쓴다. 여기서 만든 폴더는 끝나면 지운다. 리눅스(CI)는 바꾸지 않는다. 뒤에 붙인 인자는 그대로 넘긴다.
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { useWhubTmp } from "./tmp.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const before = process.env.TEMP;
const dir = process.platform === "win32" ? useWhubTmp("e2e") : "";
const made = !!dir && dir !== before; // 여기서 새로 만든 폴더만 끝에 지운다(verify.sh 가 준 폴더는 verify.sh 가 지움)
const cli = fileURLToPath(new URL("../node_modules/@playwright/test/cli.js", import.meta.url));
const r = spawnSync(process.execPath, [cli, "test", "-c", "tests/e2e/playwright.config.ts", ...process.argv.slice(2)], { cwd: ROOT, stdio: "inherit", env: process.env });
if (made) rmSync(dir, { recursive: true, force: true });
process.exit(r.status ?? 1);
