// 원본 한글 시험지 작성기와 맞춰 보는 시험(tests/server/hwpx_ref_test.ts)의 기준 결과 만들기 — 원장님 PC 에서 사람이 돌린다(CI 는 돌리지 않음).
//   원본 작성기(파이썬)에는 기관 이름 글이 들어 있어 저장소에 넣지 않는다. 이 도구는 원본 폴더의 파일을 임시 폴더(whubTmp)에 복사해
//   tools/hwpx_ref/driver.py 로 가상 시험지(tests/server/hwpx_ref/cases.json)를 만들고, 머리·꼬리말을 뺀 본문 XML·수식 변환 결과만
//   tests/server/hwpx_ref/golden.json 에 적는다. 원본 폴더에는 아무것도 쓰지 않는다(파이썬 -B: 캐시 파일 없음). 끝나면 임시 폴더를 지운다.
//   쓰는 법: HWPX_REF_DIR=<원본 hwpx 폴더> HWPX_PY=<python.exe> node tools/hwpx_ref.mjs
//   cases.json 을 고치면 다시 돌린다(시험이 cases.json 지문으로 낡은 기준을 알아챈다).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { whubTmp } from "./tmp.mjs";

const ref = process.env.HWPX_REF_DIR, py = process.env.HWPX_PY;
if (!ref || !py) { console.error("HWPX_REF_DIR(원본 hwpx 폴더)와 HWPX_PY(파이썬)를 주세요."); process.exit(1); }
const casesPath = join("tests", "server", "hwpx_ref", "cases.json"), goldenPath = join("tests", "server", "hwpx_ref", "golden.json");
const tmp = whubTmp("hwpx-ref");
try {
  for (const f of ["hwpx_writer.py", "latex_hwp.py", "eq_measure.py", "server.py"]) cpSync(join(ref, f), join(tmp, f));
  cpSync(join(ref, "바탕"), join(tmp, "바탕"), { recursive: true });
  const out = join(tmp, "out.json");
  execFileSync(py, ["-I", "-B", join("tools", "hwpx_ref", "driver.py"), tmp, casesPath, out], { stdio: "inherit" });
  const g = JSON.parse(readFileSync(out, "utf8"));
  g.cases_sha = createHash("sha256").update(JSON.stringify(JSON.parse(readFileSync(casesPath, "utf8")))).digest("hex"); // 줄바꿈 차이와 상관없게 내용으로
  writeFileSync(goldenPath, JSON.stringify(g, null, 1) + "\n");
  console.log(`기준 결과 ${Object.keys(g).length - 1}개를 ${goldenPath} 에 적었습니다.`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
