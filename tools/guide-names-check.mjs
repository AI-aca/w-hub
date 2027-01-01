#!/usr/bin/env node
// 사용 안내 이름 검사: 안내 글에 [이름] 으로 적은 단추·칸·화면 이름이 지금 화면 글자에 있는지 견준다(화면 이름을 바꾸고 안내를 안 고치면 빨강).
//   node tools/guide-names-check.mjs          검사
//   node tools/guide-names-check.mjs --self   걸리는 표본은 걸리고 정상 표본은 안 걸리는지 확인
// 규칙
//   ① 안내 글의 [이름] 은 안내 글 밖 화면 글자 토막(tools/ui-text.mjs) 하나와 같아야 한다. 수(1·N)와 ${…} 자리는 서로 같은 것으로 보고, 앞뒤 화살표(←·▶)는 뺀다.
//   ② '왼쪽 목록의 [이름]' 은 왼쪽 목록 이름(메뉴마다 화면 목록을 적은 파일의 글자)이어야 한다 — 다른 곳에 같은 글자가 있어도 왼쪽 목록에 없으면 빨강.
//   코드가 이어 붙여 만드는 이름은 MADE 에 그 이름과 만드는 파일·글자를 적는다(그 글자가 없어지면 빨강).
// 못 보는 것: 권한·상태에 따라 실제로 보이는지, 그 이름이 안내가 말한 바로 그 화면에 있는지(화면을 눌러 보는 것은 tests/e2e/guide.spec.ts).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { shownText } from "./ui-text.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
/** 안내 글 파일 */
const GUIDE = /^web\/src\/(?:shell\/guide\/content\w*|areas\/(?:\w+\/)+(?:guide|guide_text|foreign_guide|help))\.ts$/;
/** 왼쪽 목록 이름이 적힌 파일 */
const LEFT = /^web\/src\/(?:areas\/\w+\/view|areas\/admission\/tabs|areas\/scores\/naesin\/view|shell\/layout)\.ts$/;
/** 코드가 이어 붙여 만드는 이름: 이름 → [만드는 파일, 그 파일에 있어야 하는 글자] */
const MADE = {
  "← 모의고사 목록": ["web/src/areas/students/stutabs.ts", '← ${name} 목록`'],
  "← 내신 목록": ["web/src/areas/students/stutabs.ts", '← ${name} 목록`'],
  "생기부로 만든 질문": ["web/src/areas/admission/iqview.ts", "${josa(IQ_KO[x], \"으로\")} 만든 질문"],
  "자소서로 만든 질문": ["web/src/areas/admission/iqview.ts", "${josa(IQ_KO[x], \"으로\")} 만든 질문"],
  "1학기 중간": ["web/src/shell/naesin.ts", "${s}학기 ${p}"],
};
const norm = (s) => s.replace(/◇/g, "0").replace(/\d+|\bN(?=[가-힣])/g, "0").replace(/^[←◀\s]+|[▶\s]+$/g, "").trim();

/** files = [[경로, 원본]] → 어긋난 곳 글 목록 */
function check(files, made = MADE) {
  const seg = files.map(([f, src]) => [f, shownText(src)]);
  const shown = new Set(seg.filter(([f]) => !GUIDE.test(f)).flatMap(([, L]) => L.map((x) => norm(x.t.replace(/◇$/, "")))));
  const left = new Set(seg.filter(([f]) => LEFT.test(f)).flatMap(([, L]) => L.map((x) => norm(x.t))));
  const errs = [], src = new Map(files);
  for (const [name, [file, has]] of Object.entries(made)) if (!src.get(file)?.includes(has)) errs.push(`tools/guide-names-check.mjs MADE: '${name}' 을 만들던 글자(${has})가 ${file} 에 없습니다 → 지금 화면 이름을 확인해 안내 글과 MADE 를 고치세요.`);
  for (const [f, L] of seg) {
    if (!GUIDE.test(f)) continue;
    for (const x of L) {
      for (const [, name] of x.t.matchAll(/\[([^[\]]{1,40})\]/g)) {
        if (/^[◇\s]*$/.test(name) || made[name] || shown.has(norm(name))) continue;
        errs.push(`${f}:${x.line} [${name}] — 화면에 이 이름이 없습니다 → 지금 화면의 단추·칸 이름으로 고치세요.`);
      }
      for (const [, name] of x.t.matchAll(/왼쪽 목록[^[\].]{0,30}\[([^[\]]{1,40})\]/g)) {
        if (/◇/.test(name) || left.has(norm(name))) continue;
        errs.push(`${f}:${x.line} 왼쪽 목록의 [${name}] — 왼쪽 목록에 이 이름이 없습니다 → 지금 왼쪽 목록 이름으로 고치세요.`);
      }
    }
  }
  return errs;
}

if (process.argv.includes("--self")) {
  const UI = [["web/src/areas/class/view.ts", 'const S = [{ label: "평가" }, { label: "진도·계획" }];'],
    ["web/src/areas/class/plan.ts", 'html`<button>진도</button><button>+ ${n}줄</button><button>${n}명 넣기</button><button>다음 학생 ▶</button>` // <button>옛 이름</button>']];
  const made = { "← 가상 목록": ["web/src/areas/class/plan.ts", "명 넣기"] };
  const cases = [["왼쪽 목록의 [평가]를 누르고 [진도]를 누릅니다.", 0], ["[+ 1줄]을 누르고 [N명 넣기]를 누릅니다. [다음 학생]으로 넘깁니다. [← 가상 목록]", 0], ["[${x}]를 누릅니다.", 0],
    ["[평가 대시보드]를 누릅니다.", 1], ["[옛 이름]을 누릅니다.", 1], ["왼쪽 목록의 [진도]를 누릅니다.", 1], ["왼쪽 목록의 [없는 화면]을 누릅니다.", 2]];
  let bad = 0;
  for (const [text, want] of cases) for (const g of ["web/src/shell/guide/content.ts", "web/src/areas/class/guide_text.ts"]) {
    const n = check([...UI, [g, `const a = \`${text}\`;`]], made).length;
    if (n !== want) { console.error(`표본 실패: ${text} → ${n}건(기대 ${want})`); bad++; }
  }
  if (check(UI, { "가": ["web/src/areas/class/plan.ts", "없는 글자"] }).length !== 1) { console.error("표본 실패: MADE 가 낡으면 걸려야 함"); bad++; }
  console.log(bad ? `사용 안내 이름 표본 실패 ${bad}건` : `사용 안내 이름 표본 ${cases.length * 2 + 1}개 모두 기대대로`);
  process.exit(bad ? 1 : 0);
}
const files = walk(join(ROOT, "web/src")).map((p) => relative(ROOT, p).split(sep).join("/")).filter((f) => f.endsWith(".ts")).map((f) => [f, readFileSync(join(ROOT, f), "utf8")]);
const errs = check(files);
for (const e of errs) console.error("✗ " + e);
if (errs.length) { console.error(`사용 안내 이름 검사 실패 ${errs.length}건`); process.exit(1); }
console.log(`사용 안내 이름 검사 통과(안내 글 파일 ${files.filter(([f]) => GUIDE.test(f)).length}개)`);
