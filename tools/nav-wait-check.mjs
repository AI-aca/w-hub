#!/usr/bin/env node
// 기다린 뒤의 일이 '누른 때의 화면'을 따르는지 보는 검사(틀109). 화면 코드(web/src)를 구문 나무로 읽는다.
//   nav-after-wait  저장 · 받기를 기다린(await · then · 타이머) 뒤에 주소를 바꾸는 곳은 onlyHere()(shared/core/route.ts)를 거쳐야 한다
//                   — 기다리는 사이 다른 화면으로 옮겨 글을 쓰던 분이 끌려가고 이어 친 글이 사라졌다.
//   node tools/nav-wait-check.mjs          검사     --list  기다린 뒤 옮기는 곳 전체와 판정     --self  표본(tools/nav-wait-samples)으로 검사 스스로 확인
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
// 구문 나무: 이미 쓰는 Playwright 안의 해석기(타입 적힌 코드를 그대로 읽음 — 새로 까는 것 없음)
const PARSER = join(ROOT, "node_modules/playwright/lib/transform/babelBundle.js");
if (!existsSync(PARSER)) { console.error("nav-wait-check: 해석기(playwright 안의 babelBundle.js)를 찾지 못했습니다. Playwright 판을 올렸으면 이 도구의 PARSER 자리를 고치세요."); process.exit(1); }
const { babelParse, traverse } = createRequire(import.meta.url)(PARSER);

/** 그대로 두는 곳: 파일 · 함수 → 까닭. 늘릴 때는 까닭을 꼭 적는다(쓰지 않게 되면 이 검사가 알린다) */
const LEAVE = {
  "main.ts start": "로그인 뒤 첫 그리기: 앞 화면이 없다",
  "main.ts reloadMe": "내 권한을 새로 받아 보던 화면을 다시 그림: 주소가 그대로라 옮기지 않는다",
  "main.ts dropStale": "권한이 바뀌어 받아 둔 자료를 버리는 일: 쓰던 글 · 보내는 저장이 없을 때까지 기다린 뒤에만 한다",
  "main.ts logout": "로그아웃: 어느 화면에서든 끝내야 한다",
  "areas/diag/sessions.ts thisPc": "로그아웃하고 응시 화면으로 바꾸는 단추: 로그인이 이미 끝나 어느 화면에도 남을 수 없다",
  "areas/admission/materials.ts open": "파일 받기 · 새 창이 막혔을 때의 파일 열기: 사이트 안의 화면 옮김이 아니다",
  "areas/admission/stumore.ts view": "새 창이 막혔을 때의 파일 열기: 사이트 안의 화면 옮김이 아니다",
};
/** 사람이 답한 물음: 그 답(단추)을 누른 직후라 다른 화면에 있을 수 없다 */
const ASKED = /^(ask|choose|conflictAsk)\(/;
const LATER = /^(setTimeout|after|every|requestAnimationFrame)$/;

const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.ts$/.test(f) && !/\.d\.ts$/.test(f) ? [p] : []; });

function scan(files, root) {
  const mods = new Map();
  for (const p of files) {
    const src = readFileSync(p, "utf8"), m = { f: relative(root, p).split(sep).join("/"), ast: babelParse(src, p, true), imp: new Map(), exp: new Map(), star: [] };
    m.T = (n) => src.slice(n.start, n.end).replace(/\s+/g, " ");
    mods.set(p, m);
  }
  const at = (from, s) => { if (!s.startsWith(".")) return; const b = resolve(dirname(from), s); return [b, `${b}.ts`, join(b, "index.ts")].find((c) => mods.has(c)); };
  for (const [p, m] of mods) {
    traverse(m.ast, { Program(x) { m.prog = x; x.stop(); } });
    for (const s of m.ast.program.body) {
      if (s.type === "ImportDeclaration") for (const x of s.specifiers) m.imp.set(x.local.name, { t: at(p, s.source.value), n: x.type === "ImportSpecifier" ? x.imported.name ?? x.imported.value : "*" });
      if (s.type === "ExportNamedDeclaration" && s.source) for (const x of s.specifiers) m.exp.set(x.exported.name, { t: at(p, s.source.value), n: x.local.name });
      if (s.type === "ExportAllDeclaration") m.star.push(at(p, s.source.value));
    }
  }
  const isFn = (n) => !!n && /Function|ObjectMethod/.test(n.type);
  const declFn = (b) => (isFn(b.node) ? b.node : b.node.type === "VariableDeclarator" && isFn(b.node.init) ? b.node.init : undefined);
  const exported = (p, n, deep = 0) => {
    const m = mods.get(p);
    if (!m || deep > 6) return;
    const r = m.exp.get(n) ?? m.imp.get(n);
    if (r) return exported(r.t, r.n, deep + 1);
    const b = m.prog.scope.bindings[n];
    if (b) return declFn(b.path);
    for (const s of m.star) { const x = exported(s, n, deep + 1); if (x) return x; }
  };
  /** 부르는 함수의 정의(이름 · import · 모듈 묶음 · 객체 안 함수) */
  const target = (p, x) => {
    const c = x.node.callee, m = mods.get(p);
    if (c.type === "Identifier") { const b = x.scope.getBinding(c.name); if (!b) return; if (b.kind !== "module") return declFn(b.path); const i = m.imp.get(c.name); return i && exported(i.t, i.n); }
    if (c.type !== "MemberExpression" || c.object.type !== "Identifier" || c.computed) return;
    const i = m.imp.get(c.object.name);
    if (i?.n === "*") return exported(i.t, c.property.name);
    const o = x.scope.getBinding(c.object.name)?.path.node.init, pr = o?.type === "ObjectExpression" && o.properties.find((y) => y.key?.name === c.property.name);
    return pr ? (isFn(pr) ? pr : isFn(pr.value) ? pr.value : undefined) : undefined;
  };
  const up = (x) => x.getFunctionParent();
  const nameOf = (g) => g?.node.id?.name ?? g?.node.key?.name ?? (g?.parent.type === "VariableDeclarator" || g?.parent.type === "ObjectProperty" ? (g.parent.id ?? g.parent.key).name : undefined);
  /** onlyHere() 가 돌려준 함수인가: const here = onlyHere() · 매개 변수 here: ReturnType<typeof onlyHere> */
  const isHere = (m, x, id) => {
    const b = id?.type === "Identifier" && x.scope.getBinding(id.name);
    if (!b) return false;
    const n = b.path.node, ty = b.identifier.typeAnnotation;
    return (n.type === "VariableDeclarator" && /^onlyHere\(/.test(n.init ? m.T(n.init) : "")) || (!!ty && /typeof onlyHere/.test(m.T(ty)));
  };
  const spots = [];
  for (const [p, m] of mods) traverse(m.ast, {
    AssignmentExpression(x) { if (/^(window\.)?location(\.(hash|href))?$/.test(m.T(x.node.left))) spots.push({ p, m, x, t: `${m.T(x.node.left)} =`, prim: true }); },
    CallExpression(x) {
      const t = m.T(x.node.callee), prim = /^(window\.)?location\.(assign|replace|reload)$/.test(t) || /^(window\.)?history\.(back|forward|go|pushState|replaceState)$/.test(t);
      spots.push({ p, m, x, t, prim, to: prim ? undefined : target(p, x) });
    },
  });
  /** 앞에서 기다린 것. null = 기다리지 않음 */
  const waited = (s) => {
    for (let g = up(s.x), pos = s.x.node.start; g; pos = g.node.start, g = up(g)) {
      const a = [];
      g.traverse({ Function(q) { q.skip(); }, AwaitExpression(q) { if (q.node.end <= pos) a.push(s.m.T(q.node.argument)); } });
      if (a.length) return a;
      const c = g.parent;
      if (c.type !== "CallExpression" || !c.arguments.includes(g.node)) return null;
      const t = s.m.T(c.callee);
      if (/\.(then|finally|catch)$/.test(t)) return [t.replace(/^void /, "")];
      if (LATER.test(t)) return [t];
      // 바로 불러 주는 도움 함수(run(async () => …) 등)는 바깥으로 이어 본다
    }
    return null;
  };
  /** onlyHere 를 거쳤는가: here(() => go()) 안이거나, 옮기는 함수에 here 를 넘김 */
  const guarded = (s) => {
    if (s.x.node.arguments?.some((a) => isHere(s.m, s.x, a))) return true;
    for (let g = up(s.x); g; g = up(g)) if (g.parent.type === "CallExpression" && g.parent.arguments.includes(g.node) && isHere(s.m, g.parentPath, g.parent.callee)) return true;
    return false;
  };
  // 조건만 바꿔 적는 keepQ · markQ 는 화면을 옮기지 않는다
  const quiet = (s) => ["keepQ", "markQ"].includes(nameOf(up(s.x)));
  const nav = new Set(), moves = (s) => !quiet(s) && (s.prim || nav.has(s.to));
  for (let more = true; more;) {
    more = false;
    for (const s of spots) {
      const g = up(s.x);
      if (!g || nav.has(g.node) || !nameOf(g) || !moves(s) || guarded(s) || waited(s)) continue;
      nav.add(g.node); more = true;
    }
  }
  const out = [];
  for (const s of spots) {
    if (!moves(s)) continue;
    const w = waited(s);
    if (!w) continue;
    let g = up(s.x);
    while (g && !nameOf(g)) g = up(g);
    const key = `${s.m.f} ${nameOf(g) ?? "-"}`;
    out.push({ f: s.m.f, line: s.x.node.loc.start.line, key, t: s.t, w: w.at(-1).slice(0, 70), verdict: guarded(s) ? "here" : ASKED.test(w.at(-1)) ? "ask" : LEAVE[key] ? "leave" : "bad" });
  }
  return out.sort((a, b) => a.f.localeCompare(b.f) || a.line - b.line);
}

const SAY = { here: "누른 화면에 있을 때만 옮김(onlyHere)", ask: "사람이 물음에 답한 직후라 그대로", leave: "그대로 둠", bad: "고쳐야 함" };
const report = (out) => out.filter((o) => o.verdict === "bad").map((o) => `[nav-after-wait] web/src/${o.f}:${o.line} ${o.t} ← ${o.w} 를 기다린 뒤 화면을 옮깁니다.`);

if (process.argv.includes("--self")) {
  const dir = join(ROOT, "tools/nav-wait-samples"), r = scan(walk(dir), dir), hit = new Set(r.filter((o) => o.verdict === "bad").map((o) => `${o.f}:${o.line}`)), errs = [];
  // 표본: 줄 끝에 '// 걸림' 이 있는 줄만 걸려야 한다
  for (const p of walk(dir)) readFileSync(p, "utf8").split("\n").forEach((l, i) => {
    const k = `${relative(dir, p).split(sep).join("/")}:${i + 1}`;
    if (/\/\/ 걸림\s*$/.test(l) !== hit.has(k)) errs.push(`${k} ${hit.has(k) ? "걸리면 안 되는데 걸림" : "걸려야 하는데 안 걸림"}: ${l.trim()}`);
  });
  if (!hit.size) errs.push("표본에서 하나도 걸리지 않음");
  if (errs.length) { console.error(`nav-wait-check --self 실패\n${errs.join("\n")}`); process.exit(1); }
  console.log(`nav-wait-check --self 통과(표본 ${hit.size}줄 걸림)`);
} else {
  const root = join(ROOT, "web/src"), r = scan(walk(root), root), errs = report(r);
  if (process.argv.includes("--list")) for (const o of r) console.log(`${o.f}:${o.line} | ${o.t} | ${o.w} | ${SAY[o.verdict]}${o.verdict === "leave" ? `: ${LEAVE[o.key]}` : ""}`);
  for (const k of Object.keys(LEAVE)) if (!r.some((o) => o.key === k)) errs.push(`[nav-after-wait] '${k}' 는 이제 기다린 뒤 옮기지 않습니다 → tools/nav-wait-check.mjs 의 LEAVE 에서 지우세요.`);
  if (errs.length) {
    console.error(`${errs.join("\n")}\n  왜: 기다리는 사이 다른 화면으로 옮겨 글을 쓰던 분이 끌려가 이어 친 글이 사라진다.\n  고치기: 누른 때 const here = onlyHere() 를 부르고 답이 온 뒤 here(() => go(…)) 로 옮긴다(shared/core/route.ts).`);
    process.exit(1);
  }
  console.log(`nav-wait-check 통과(기다린 뒤 옮기는 곳 ${r.length}: onlyHere ${r.filter((o) => o.verdict === "here").length} · 물음 직후 ${r.filter((o) => o.verdict === "ask").length} · 까닭 적고 둠 ${r.filter((o) => o.verdict === "leave").length})`);
}
