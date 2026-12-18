// 화면 점수표 계산(항목 117 — 기준 A~G 를 기계로 잼). 측정값(tests/e2e/ui_probe.ts 가 모은 raw.json)을 받아 화면 하나에 100점을 매긴다.
//   기계 항목(계산식 하나): A 같은 모양 20 · B 되풀이 15 · C 이름·눌림 15 · D 정렬 15 · E 주된 단추 10 · F 빈 곳·간격 15 · T 글자 크기 10.
//   판단 항목(J1~J5)은 예/아니오 + 증거 사진 경로만(느낌 점수 없음). 적지 않은 칸은 미채점 → 합격 아님.
//   즉시 불합격: 가로 넘침 · 글자 잘림 · 머리와 칸 정렬 어긋남 · 글자 없는 누르는 것.
//   기준 숫자는 이 파일 맨 위 한 곳. 점수를 맞추려고 기준을 낮추지 않는다(바꾸려면 총괄·원장님 승인).
export const RULE = {
  PASS_TOTAL: 100, ITEM_MIN: 1, // 원장님(12-19): 100점 미만 화면은 보이지 않는다 — 1707·390 모두 기계 100점 + 즉시 불합격 0
  GAP_MAX: 96, GAP_MIN: 24, BLANK_RIGHT: 10, FONT_SIZES: 6, FONT_MIN: 11,
  // 모양 가짓수 상한(화면 하나 · 여러 화면 합친 것 모두): 단추 = 주된 단추 + 보통 단추, 나머지는 한 모양
  LIMIT: { btn: 2, "btn-row": 1, link: 1, select: 1, input: 1, "select-cell": 1, "input-cell": 1, chip: 1, "chip-btn": 1, tab: 1 },
  LONG_TEXT: /비고|메모|코멘트|안내|내용|사유/,
};
export const JUDGE = {
  J1: "같은 정보가 뜻으로도 두 번 나오지 않는다(B 보완 — 글자가 달라도 같은 뜻)",
  J2: "화면의 주된 일이 머리 오른쪽 주된 단추 하나로 있다(E 보완 — 주된 일이 무엇인가)",
  J3: "남은 빈 곳마다 까닭이 있다(F 보완)",
  J4: "원장님 말씀(표 가운데 정렬 · 묶음 이름은 줄과 구별 · 긴 안내 문장 금지 · 글자 없는 단추 금지 · 같은 정보 한 곳)에 어긋나지 않는다(G)",
  J5: "사진에 겹침·잘림·빈 상자·읽을 수 없는 글자가 없다",
};
const KEY = {
  btn: (c) => [c.h, c.radius, c.fs, c.fw, c.bg, c.color, c.border],
  "btn-row": (c) => [c.h, c.radius, c.fs, c.fw, c.bg, c.color, c.border],
  link: (c) => [c.fs, c.fw, c.color],
  select: (c) => [c.h, c.radius, c.fs, c.border],
  input: (c) => [c.h, c.radius, c.fs, c.border],
  "select-cell": (c) => [c.h, c.radius, c.fs],
  "input-cell": (c) => [c.h, c.radius, c.fs],
  chip: (c) => [c.h, c.radius, c.fs, c.fw],
  "chip-btn": (c) => [c.h, c.radius, c.fs],
  tab: (c) => [c.h, c.fs],
};
const kindOf = (c) => (c.kind === "link-row" ? "link" : c.kind);
const r1 = (n) => Math.round(n * 10) / 10;
const mode = (xs) => { const m = new Map(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1])[0]?.[0]; };

/** 종류마다 모양 가짓수(막힌 것은 빼고 센 뒤, 막힌 것이 열린 모양 가운데 하나와 같은 꼴인지 따로 봄) */
export function variants(controls) {
  const out = {};
  for (const c of controls) {
    const k = kindOf(c);
    if (!KEY[k]) continue;
    out[k] ??= { on: new Map(), off: [] };
    const key = KEY[k](c).join(" | ");
    if (c.dis) out[k].off.push({ key, c }); else out[k].on.set(key, [...(out[k].on.get(key) ?? []), c.sel]);
  }
  return out;
}

export function scoreScreen(name, p, judge = {}) {
  const v = [], instant = [];
  const add = (item, msg, list = []) => v.push({ item, msg, list: list.slice(0, 12) });
  // A 같은 모양(20): 종류 10개 × 1.5 + 표 5
  let A = 0;
  const vs = variants(p.controls);
  for (const k of Object.keys(RULE.LIMIT)) {
    const g = vs[k];
    if (!g) { A += 1.5; continue; }
    const n = g.on.size;
    const offBad = g.off.filter((o) => g.on.size && !g.on.has(o.key)); // 막힌 것 = 열린 것과 같은 꼴(흐림만 다름)
    if (n <= RULE.LIMIT[k] && !offBad.length) A += 1.5;
    if (n > RULE.LIMIT[k]) add("A", `${k} 모양 ${n}가지(상한 ${RULE.LIMIT[k]})`, [...g.on].map(([key, sels]) => `${key} ← ${sels.slice(0, 3).join(" / ")}${sels.length > 3 ? ` 외 ${sels.length - 3}` : ""}`));
    if (offBad.length) add("A", `${k} 막힌 것이 열린 것과 다른 꼴 ${offBad.length}개`, offBad.map((o) => `${o.key} ← ${o.c.sel}`));
  }
  let At = 5;
  for (const t of p.tables) {
    const tdSet = [...new Set(t.tdH)];
    if (tdSet.length > 1) { At -= 1; add("A", `표 줄 높이 ${tdSet.join("·")}px 섞임`, [t.sel]); }
    if (t.vlines === 0 && t.cols.length > 1) { At -= 2; add("A", "표에 칸 사이 세로 선 없음(규칙: 모든 표는 같은 옅은 세로 선 하나 — 총괄 결정 12-19)", [t.sel]); }
  }
  for (const t of p.tables) for (const col of t.cols) if (col.multi && !col.wrap && !RULE.LONG_TEXT.test(col.head)) { At -= 1; add("A", `표 칸 "${col.head}" 글이 두 줄로 쌓인 칸 ${col.multi}개(한 줄로)`, [t.sel]); }
  A += Math.max(0, At);
  // 왼쪽 목록 묶음 제목이 메뉴 줄과 구별되는가(원장님 12-14): 글자가 더 작고(0.9배 아래) 흐림(색이 다름) — A 에서 2점
  if (p.side?.grp && p.side?.item) {
    const g = p.side.grp, it = p.side.item;
    if (!(g.fs <= it.fs * 0.9 && g.color !== it.color)) { A = Math.max(0, A - 2); add("A", `왼쪽 묶음 제목이 줄과 구별 안 됨(제목 ${g.fs}px/${g.fw}/${g.color} · 줄 ${it.fs}px/${it.fw}/${it.color})`); }
  }
  for (const s of p.sets ?? []) { A = Math.max(0, A - 2); add("A", `나란한 같은 칸(${s.cls})의 속 구성이 다름`, [s.sel, ...s.sigs]); }
  // B 되풀이(15)
  let B = 15;
  const byText = new Map();
  for (const t of p.texts) byText.set(t.text, [...(byText.get(t.text) ?? []), t]);
  for (const [text, ts] of byText) {
    if (ts.length < 2 || ts.every((t) => t.on)) continue;
    B -= 3; add("B", `같은 글자 "${text}" ${ts.length}번`, ts.map((t) => `${t.zone}: ${t.sel}`));
  }
  const nums = new Map();
  for (const t of p.texts.filter((x) => x.zone === "head" || x.zone === "main")) {
    for (const m of t.text.matchAll(/(\d[\d,.]*)\s*(명|건|줄|칸|개)/g)) { const k = `${m[1]}${m[2]}`; nums.set(k, [...(nums.get(k) ?? []), t.sel]); }
  }
  for (const [k, sels] of nums) if (new Set(sels).size > 1) { B -= 1.5; add("B", `같은 수 "${k}" ${sels.length}번(같은 뜻인지 확인)`, sels); }
  const hr = new Map();
  for (const h of p.hrefs) hr.set(h.href, [...(hr.get(h.href) ?? []), h.sel]);
  for (const [h, sels] of hr) if (sels.length > 1) { B -= 3; add("B", `같은 곳(${h})으로 가는 것 ${sels.length}개`, sels); }
  if (p.crumb?.last && p.crumb.last === p.crumb.title) { B -= 3; add("B", `경로 마지막 마디 = 화면 제목 "${p.crumb.title}"`); }
  const op = new Map();
  for (const h of p.helps ?? []) if (h.opens) op.set(h.opens, [...(op.get(h.opens) ?? []), `${h.zone}: ${h.text}`]);
  for (const [o, l] of op) if (l.length > 1) { B -= 3; add("B", `같은 것을 여는 단추 ${l.length}개(연 것: ${o})`, l); }
  B = Math.max(0, B);
  // C 이름·눌림(15)
  let C = 15;
  if (p.nameless.length) { C -= 5 * p.nameless.length; instant.push(`글자 없는 누르는 것 ${p.nameless.length}개`); add("C", `글자 없는 누르는 것 ${p.nameless.length}개`, p.nameless.map((x) => `${x.zone}: ${x.sel} (보이는 글자 "${x.text}", 이름 "${x.aria}")`)); }
  if (p.looksPress.length) { C -= 5 * p.looksPress.length; add("C", `눌리지 않는데 눌리는 듯한 것 ${p.looksPress.length}개`, p.looksPress.map((x) => `${x.why}: ${x.sel}`)); }
  if (p.marks?.length) { C -= 3 * p.marks.length; add("C", `뜻을 알 수 없는 표시(범례·글자 이름표 없음) ${p.marks.length}개`, p.marks.map((x) => `${x.why}: ${x.sel}`)); }
  C = Math.max(0, C);
  // D 정렬(15)
  let D = 15;
  for (const t of p.tables) for (const c of t.cols) {
    const label = `${t.kind === "g" ? "입력 표" : "보기 표"} ${c.i + 1}번째 칸 "${c.head}"`;
    if (c.thAlign === "empty" && c.tdAlign) { D -= 3; add("D", `${label}: 머리 이름 없음`); }
    if (c.thAlign && c.thAlign !== "empty" && c.tdAlign && c.thAlign !== c.tdAlign) { instant.push(`${label} 머리 ${c.thAlign} ≠ 칸 ${c.tdAlign}`); D -= 3; add("D", `${label}: 머리 ${c.thAlign} · 칸 ${c.tdAlign}(어긋남)`); }
    if (c.tdMixed) { D -= 3; add("D", `${label}: 칸끼리 맞춤 섞임 ${JSON.stringify(c.tdMixed)}`); }
    const a = c.tdAlign || c.thAlign;
    if (a && a !== "center" && a !== "empty" && !c.wrap && !RULE.LONG_TEXT.test(c.head)) { D -= 3; add("D", `${label}: ${a}(기본은 가운데, 긴 글 칸만 왼쪽)`); }
  }
  D = Math.max(0, D);
  // E 주된 단추(10)
  let E = 0;
  if (p.pri.length <= 1) E += 5; else add("E", `머리의 채운 단추 ${p.pri.length}개(0 또는 1)`, p.pri.map((x) => x.sel));
  const far = p.pri.filter((x) => x.rightGap > p.w * 0.4);
  if (!p.priOut.length && !far.length) E += 5;
  if (p.priOut.length) add("E", `머리 밖 주된 단추 ${p.priOut.length}개`, p.priOut);
  if (far.length) add("E", "주된 단추가 머리 오른쪽에 있지 않음", far.map((x) => `${x.sel} 오른쪽에서 ${x.rightGap}px`));
  if (!p.pri.length && !(judge.E0 && judge.E0.ok === true && judge.E0.evidence)) { E = Math.max(0, E - 5); add("E", "머리에 주된 단추 없음(보기 전용 화면이면 판단 칸 E0 에 까닭을 적어 면제)"); }
  // F 빈 곳·간격(15)
  let F = 15;
  for (const t of p.tables) {
    const desk = p.w >= 768;
    if (desk && t.blankRight > RULE.BLANK_RIGHT && t.kind === "t") { F -= 5; add("F", `표 오른쪽 빈 폭 ${t.blankRight}%(상한 ${RULE.BLANK_RIGHT}%)`, [t.sel]); }
    const mx = Math.max(...t.gaps), mn = Math.min(...t.gaps);
    if (t.kind === "t" && t.gaps.length && mx > RULE.GAP_MAX) { F -= 5; add("F", `칸 사이 글자 간격 최대 ${mx}px(상한 ${RULE.GAP_MAX})`, [t.sel]); }
    if (t.kind === "t" && t.gaps.length && mn < RULE.GAP_MIN) { F -= 3; add("F", `칸 사이 글자 간격 최소 ${mn}px(하한 ${RULE.GAP_MIN})`, [t.sel]); }
  }
  for (const b of p.blanks) { F -= 5; add("F", `나란한 칸 아래 빈 곳 ${b.empty}px / ${b.of}px`, [`${b.sel} (in ${b.parent})`]); }
  F = Math.max(0, F);
  // T 글자 크기(10)
  let T = 0;
  const sizes = Object.keys(p.sizes).map(Number).sort((a, b) => a - b);
  if (sizes.length <= RULE.FONT_SIZES) T += 5; else add("T", `글자 크기 ${sizes.length}가지(상한 ${RULE.FONT_SIZES}): ${sizes.join(" · ")}px`);
  if (!p.small.length) T += 5; else add("T", `${RULE.FONT_MIN}px 이하 글자 ${p.small.length}곳`, p.small.map((x) => `${x.sel} ${x.px}px`));
  // 즉시 불합격
  if (p.overflowX > 1) instant.push(`가로 넘침 ${p.overflowX}px`);
  if (p.clipped.length) { instant.push(`글자 잘림 ${p.clipped.length}곳`); add("즉시", `글자 잘림 ${p.clipped.length}곳`, p.clipped.map((x) => `${x.sel} ${x.sw}/${x.cw}`)); }
  const items = { A: r1(A), B: r1(B), C: r1(C), D: r1(D), E: r1(E), F: r1(F), T: r1(T) };
  const MAX = { A: 20, B: 15, C: 15, D: 15, E: 10, F: 15, T: 10 };
  const total = r1(Object.values(items).reduce((a, b) => a + b, 0));
  const j = Object.fromEntries(Object.keys(JUDGE).map((k) => [k, judge[k] ?? null]));
  const unscored = Object.entries(j).filter(([, x]) => !x || typeof x.ok !== "boolean" || !x.evidence).map(([k]) => k);
  const judgeNo = Object.entries(j).filter(([, x]) => x && x.ok === false).map(([k]) => k);
  const low = Object.entries(items).filter(([k, x]) => x < MAX[k] * RULE.ITEM_MIN).map(([k]) => k);
  const verdict = instant.length ? "즉시 불합격" : unscored.length ? "판정 보류(미채점)" : total < RULE.PASS_TOTAL || low.length || judgeNo.length ? "불합격" : "합격";
  return { name, w: p.w, total, items, max: MAX, verdict, instant, unscored, judge: j, violations: v, shot: p.shot };
}

/** 여러 화면을 같이 넣으면: 같은 폭에서 종류마다 모양을 합쳐 가짓수를 다시 센다 · 표 머리·줄 높이·머리 꼴이 화면끼리 같은가 */
export function crossScreens(raw) {
  const byW = {};
  for (const [k, p] of Object.entries(raw)) (byW[p.w] ??= []).push([k.split("@")[0], p]);
  const out = [];
  for (const [w, list] of Object.entries(byW)) {
    if (list.length < 2) continue;
    const all = list.flatMap(([n, p]) => p.controls.map((c) => ({ ...c, sel: `${n}: ${c.sel}` })));
    const vs = variants(all);
    for (const k of Object.keys(RULE.LIMIT)) {
      const g = vs[k];
      if (g && g.on.size > RULE.LIMIT[k]) out.push({ w: Number(w), msg: `${k} 모양 ${g.on.size}가지(세 화면 합침, 상한 ${RULE.LIMIT[k]})`, list: [...g.on].map(([key, sels]) => `${key} ← ${[...new Set(sels.map((s) => s.split(":")[0]))].join("·")}`) });
    }
    const vls = list.flatMap(([n, p]) => p.tables.map((t) => `${n}: ${t.vlines > 0 ? `있음 ${t.vcolor}` : "없음"}`));
    if (new Set(vls.map((x) => x.split(": ")[1])).size > 1) out.push({ w: Number(w), msg: "표 칸 사이 세로 선이 표마다 다름(입력 표·보기 표 모두 한 가지)", list: vls });
    for (const kind of ["t", "g"]) {
      const ts = list.flatMap(([n, p]) => p.tables.filter((t) => t.kind === kind).map((t) => ({ n, th: t.thH, td: mode(t.tdH), st: t.thStyle, vl: t.vlines > 0 ? `있음 ${t.vcolor}` : "없음" })));
      for (const f of ["th", "td", "st", "vl"]) {
        if (!ts.length) break;
        const vals = [...new Set(ts.map((t) => String(t[f])))];
        if (vals.length > 1) out.push({ w: Number(w), msg: `${kind === "g" ? "입력 표" : "보기 표"} ${{ th: "머리 높이", td: "줄 높이", st: "머리 글자 꼴", vl: "세로 선 유무" }[f]}가 화면마다 다름`, list: ts.map((t) => `${t.n}: ${t[f]}`) });
      }
    }
    const ce = list.map(([n, p]) => `${n}: ${p.hasCenter ? "있음" : "없음"}`);
    if (new Set(list.map(([, p]) => p.hasCenter)).size > 1) out.push({ w: Number(w), msg: "제목 옆 센터 표시가 화면마다 있고 없음", list: ce });
    const sg = [...new Set(list.map(([, p]) => JSON.stringify(p.side?.grp ?? null)).filter((x) => x !== "null"))];
    if (sg.length > 1) out.push({ w: Number(w), msg: "왼쪽 묶음 제목 꼴이 화면마다 다름", list: sg });
  }
  return out;
}

export function toMd(res, cross) {
  const L = ["# 화면 점수표", "", "기계 항목은 그려진 화면의 계산된 값으로 잼(tests/e2e/ui_probe.ts · tools/ui-score-calc.mjs). 판단 항목(J1~J5)은 예/아니오 + 증거 사진. 미채점이 있으면 합격 아님.", "",
    "| 화면@폭 | 총점 | A 모양 | B 되풀이 | C 이름·눌림 | D 정렬 | E 주된 단추 | F 빈 곳 | T 글자 | 판정 |", "|---|---|---|---|---|---|---|---|---|---|"];
  for (const r of res) L.push(`| ${r.name}@${r.w} | **${r.total}** | ${r.items.A}/20 | ${r.items.B}/15 | ${r.items.C}/15 | ${r.items.D}/15 | ${r.items.E}/10 | ${r.items.F}/15 | ${r.items.T}/10 | ${r.verdict} |`);
  for (const r of res) {
    L.push("", `## ${r.name}@${r.w} — ${r.total}점 · ${r.verdict}`, "", `사진: ${r.shot}`);
    if (r.instant.length) L.push("", `즉시 불합격: ${r.instant.join(" / ")}`);
    if (r.unscored.length) L.push("", `미채점(판단 칸): ${r.unscored.join(", ")}`);
    L.push("", "| 항목 | 어긋남 | 요소(선택자·값) |", "|---|---|---|");
    for (const v of r.violations) L.push(`| ${v.item} | ${v.msg.replace(/\|/g, "/")} | ${v.list.map((x) => String(x).replace(/\|/g, "/")).join("<br>")} |`);
  }
  if (cross.length) {
    L.push("", "## 화면끼리 견준 A(같은 폭)", "", "| 폭 | 어긋남 | 값 |", "|---|---|---|");
    for (const c of cross) L.push(`| ${c.w} | ${c.msg} | ${c.list.map((x) => String(x).replace(/\|/g, "/")).join("<br>")} |`);
  }
  L.push("", "## 판단 칸(J)", "", ...Object.entries(JUDGE).map(([k, t]) => `- ${k}: ${t}`));
  return L.join("\n") + "\n";
}
