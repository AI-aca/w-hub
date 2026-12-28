// 화면 점수표 계산(항목 117 — 기준 A~G 를 기계로 잼). 측정값(tests/e2e/ui_probe.ts 가 모은 raw.json)을 받아 화면 하나에 100점을 매긴다.
//   기계 항목(계산식 하나): A 같은 모양 20 · B 되풀이 15 · C 이름·눌림 15 · D 정렬 15 · E 주된 단추 10 · F 빈 곳·간격 15 · T 글자 크기 10.
//   판단 항목(J1~J5)은 예/아니오 + 증거 사진 경로만(느낌 점수 없음). 적지 않은 칸은 미채점 → 합격 아님.
//   즉시 불합격: 가로 넘침 · 글자 잘림 · 머리와 칸 정렬 어긋남 · 글자 없는 누르는 것 · 없애라고 하신 이름(G, docs/ui-score/없앤이름.json).
//   잴 수 없음: 환경 알림(AI 키 없음 등)이 뜬 화면 — 막힌 단추를 판정할 수 없으므로 불합격. 없는 주소 · 못 여는 주소의 안내가 열린 것도 잴 수 없음.
//   E 는 화면 종류(docs/ui-score/화면종류.json: 넣는 · 목록 = 주된 단추 하나, 모음 · 보기 전용 목록 = 없음, 칸 넣기 = 없음 + 머리 저장 표시)를 읽어 잰다. 종류가 없으면 판정 보류.
//   바꾼 기록: reports 의 규칙바꾼기록(12-19 — 총괄 판정 12가지를 기계로 넣음 · E0 면제 없앰 · 같은 수 규칙을 넓힘 · 지우는 동작을 따로 한 종류로).
//   기준 숫자는 이 파일 맨 위 한 곳. 점수를 맞추려고 기준을 낮추지 않는다(바꾸려면 총괄·원장님 승인).
export const RULE = {
  PASS_TOTAL: 100, ITEM_MIN: 1, // 원장님(12-19): 100점 미만 화면은 보이지 않는다 — 1707·390 모두 기계 100점 + 즉시 불합격 0
  GAP_MAX: 96, GAP_MIN: 24, BLANK_RIGHT: 10,
  // 목록 표 칸 사이 글자 간격 상한(총괄 결정 msg_03985a4c924e 2, 규칙바꾼기록 21): 남는 폭을 칸마다 고르게 나눈 뒤 이보다 넓으면 "칸이 적은 표". 줄 안 간격(GAP_MAX)은 그대로
  TABLE_GAP_MAX: 192, FONT_SIZES: 6, FONT_MIN: 11,
  // 모양 가짓수 상한(화면 하나 · 여러 화면 합친 것 모두): 단추 = 주된 단추 + 보통 단추, 나머지는 한 모양
  LIMIT: { btn: 2, "btn-row": 1, link: 1, select: 1, input: 1, "select-cell": 1, "input-cell": 1, chip: 1, "chip-btn": 1, tab: 1, del: 1, "del-row": 1 },
  LONG_TEXT: /비고|메모|코멘트|안내|내용|사유/,
  X_DEV: 2, // 한 칸 안 같은 글자 요소의 가로 자리 편차 허용(px, 반올림 차)
  VIEW_WORDS: /보기|결과표|열기|보고서|내역/, // 보는 일(이 글자가 든 누르는 것) — 할 일과 한 칸에 섞이면 어긋남
  FILTER_GROUPS: 1, // 한 화면의 거름 묶음 수 상한
  BLANK_COL: 30, // 표 한 칸(열)에서 빈 칸 비율 상한(%) — 총괄 12-19(다른 빈 곳 규칙과 같은 30)
  CELL_CTL: 1, // 표 한 칸 안 누르는 것 수 상한 — 총괄 12-19
  COND_SEG_MAX: 6, // 조건 줄 안 단추 묶음 단추 수 상한 — 넘으면 즉시 불합격(총괄 msg_9bd8f1613a3c, 넘침 흐림 시험 site_more 25 를 다시 둘 때를 알림)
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
  del: (c) => [c.fs, c.fw, c.color, c.bg, c.border],
  "del-row": (c) => [c.fs, c.fw, c.color, c.bg, c.border],
};
/** 지우는 것과 견줄 다른 누르는 것의 꼴(글자 크기·굵기·색·바탕·테두리) */
const LOOK = (c) => [c.fs, c.fw, c.color, c.bg, c.border].join(" | ");
const kindOf = (c) => (c.kind === "link-row" ? "link" : c.kind);
/** 잰 누르는 것 + 줄 전체가 링크인 줄의 할 일 글(ui_probe2 actWords — 총괄 12-19 H6: 블록 링크는 꼴을 재지 않아 홈 할 일 글 꼴이 빠졌다) */
const ctrls = (p) => [...p.controls, ...(p.actWords ?? [])];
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

export function scoreScreen(name, p, judge = {}, kind = "") {
  const v = [], instant = [];
  const add = (item, msg, list = []) => v.push({ item, msg, list: list.slice(0, 12) });
  // 잰 칸 빠짐(총괄 msg_c397b000cc85 (가) — 잰 값이 없으면 어긋남 0 으로 넘어가던 구멍): 빈 목록은 있음, undefined 는 없음. delAsk · helps 는 상태에 따라 null 이 맞는 값이라 뺌
  const NEED = ["side","hasCenter","crumb","marks","sets","controls","nameless","looksPress","texts","hrefs","tables","pri","priOut","blanks","sizes","small","clipped","overflowX","nums","env","filters","strips","sideOne","whoWords","rowGaps","screenBlank","selWidths","hoverLeft","focusLeft","forbidden","clipV","topLinks","sideShown"];
  const missing = NEED.filter((k) => p[k] === undefined);
  if (missing.length) add("잴 수 없음", `잰 칸 빠짐 ${missing.length}개`, missing);
  // A 같은 모양(20): 종류마다 15/종류 수 + 표 5
  let A = 0;
  const vs = variants(ctrls(p));
  const per = 15 / Object.keys(RULE.LIMIT).length;
  for (const k of Object.keys(RULE.LIMIT)) {
    const g = vs[k];
    if (!g) { A += per; continue; }
    const n = g.on.size;
    const offBad = g.off.filter((o) => g.on.size && !g.on.has(o.key)); // 막힌 것 = 열린 것과 같은 꼴(흐림만 다름)
    const offKinds = new Set(g.off.map((o) => o.key)), allOff = !n && offKinds.size > RULE.LIMIT[k]; // 모두 막힌 종류는 막힌 꼴 가짓수를 셈(총괄 msg_b2348ac9fcb9 7)
    if (allOff) add("A", `${k} 모두 막힘 · 막힌 꼴 ${offKinds.size}가지(상한 ${RULE.LIMIT[k]})`, [...offKinds]);
    if (n <= RULE.LIMIT[k] && !offBad.length && !allOff) A += per;
    if (n > RULE.LIMIT[k]) add("A", `${k} 모양 ${n}가지(상한 ${RULE.LIMIT[k]})`, [...g.on].map(([key, sels]) => `${key} ← ${sels.slice(0, 3).join(" / ")}${sels.length > 3 ? ` 외 ${sels.length - 3}` : ""}`));
    if (offBad.length) add("A", `${k} 막힌 것이 열린 것과 다른 꼴 ${offBad.length}개`, offBad.map((o) => `${o.key} ← ${o.c.sel}`));
  }
  let At = 5;
  for (const t of p.tables) {
    const tdSet = [...new Set(t.tdH)];
    if (tdSet.length > 1) { At -= 1; add("A", `표 줄 높이 ${tdSet.join("·")}px 섞임`, [t.sel]); }
    // 칸 사이마다 세로 선(총괄 msg_b2348ac9fcb9 3): 줄마다 선이 있어야 하는 칸 사이 가운데 한 줄이라도 빠진 곳
    const miss = (t.vByCol ?? []).slice(0, -1).filter((x, i) => x < (t.vNeed?.[i] ?? t.rows)).length; // 합친 칸 속은 칸 사이가 아니라 뺌
    if (t.cols.length > 1 && (t.vlines === 0 || miss)) { At -= 2; add("A", `표에 칸 사이 세로 선 빠진 곳 ${t.vlines === 0 ? t.cols.length - 1 : miss}(규칙: 모든 표는 같은 옅은 세로 선 하나 — 총괄 결정 12-19)`, [t.sel]); }
    if (t.noHead) { At -= 1; add("A", "표에 머리(thead) 없음", [t.sel]); } // 총괄 msg_b2348ac9fcb9 2
  }
  for (const t of p.tables) for (const col of t.cols) if (col.multi && !col.wrap && !RULE.LONG_TEXT.test(col.head)) { At -= 1; add("A", `표 칸 "${col.head}" 글이 두 줄로 쌓인 칸 ${col.multi}개(한 줄로)`, [t.sel]); }
  // 한 칸에 꼴 한 가지(총괄 12-19 (5)): 칸 속 요소 종류 모임이 줄마다 다르면 어긋남(빈 칸은 뺌)
  for (const t of p.tables) for (const col of t.cols) {
    const ks = Object.entries(col.kinds ?? {});
    if (ks.length > 1) { At -= 1; add("A", `표 칸 "${col.head}" 칸 속 꼴 ${ks.length}가지(한 칸에 한 가지)`, [t.sel, ...ks.map(([k, n]) => `${k} ${n}줄`)]); }
  }
  // 같은 줄 고르기 칸 폭 가짓수(총괄 12-19 (10))
  for (const ws of p.selWidths ?? []) { A = Math.max(0, A - 2); add("A", `같은 줄 고르기 칸 폭 ${ws.length}가지`, [ws.join(" · ") + "px"]); }
  A += Math.max(0, At);
  // 왼쪽 목록 묶음 제목(총괄 결정 12-19 msg_8c8199749c6c 요구 21번 — 앞 규칙 '더 작고 흐리게'를 바꿈, 규칙바꾼기록 §10): 줄보다 작지 않고 · 굵고(700 이상) · 짙게(투명도 없음) — A 에서 2점
  if (p.side?.grp && p.side?.item) {
    const g = p.side.grp, it = p.side.item, faint = /\/ 0?\.\d|rgba\([^)]*,\s*0?\.\d+\)/.test(g.color) || Number(g.opacity ?? 1) < 1;
    if (g.fs < it.fs || Number(g.fw) < 700 || faint) { A = Math.max(0, A - 2); add("A", `왼쪽 묶음 제목이 작거나 흐림(제목 ${g.fs}px/${g.fw}/${g.color} · 줄 ${it.fs}px/${it.fw}/${it.color})`); }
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
  // 센터 하나만 맡은 계정 화면의 목록 표에 센터 칸(총괄 msg_e5e7a4d3bfdf 2): 줄마다 같은 센터 이름이 되풀이됨 — 표마다 3점
  for (const t of p.centerCol ?? []) { B -= 3; add("B", "센터 하나만 맡은 계정인데 목록 표에 센터 칸이 있음", [t]); }
  // 같은 수(총괄 12-19): 제목 줄 글 · 고르기 안 글 · 알약 · 숫자 카드 · 진행 판 · 카드 덧글 가운데 두 곳 이상에 나오면 어긋남(뺀 것: 자료의 고유 이름 표시 data-proper — 총괄 msg_71a114c81294, 규칙바꾼기록 §16)
  const nums = new Map();
  // 묶음 머리(표 묶음 줄 · 홈 할 일 묶음 머리)의 수는 이름표(수 · 단위를 뺀 글)가 같은 것이 따로 있을 때만 셈(총괄 12-19: 이름표가 다른 수는 서로 다른 것을 센 수)
  const tag = (x) => x.text.replace(/\d[\d,.]*\s*(명|건|줄|칸|개|%)?/g, "").replace(/[()·\s]+/g, " ").trim();
  for (const x of p.nums ?? []) nums.set(x.n, [...(nums.get(x.n) ?? []), x]);
  for (const [n, xs] of nums) {
    const els = [...new Map(xs.map((x) => [x.sel, x])).values()];
    const core = els.filter((x) => x.src !== "묶음 머리"), grp = els.filter((x) => x.src === "묶음 머리");
    const hit = [...(core.length > 1 ? core : []), ...grp.filter((g) => els.some((o) => o !== g && tag(o) === tag(g)))];
    if (core.length > 1 || hit.length > core.length) { B -= 3; add("B", `같은 수 ${n} 이(가) ${hit.length}곳`, hit.map((x) => `${x.src}: ${x.sel} "${x.text}"`)); }
  }
  // 거름 묶음(총괄 12-19 (6)): 거르는 곳은 한 줄 한 곳
  if ((p.filters ?? []).length > RULE.FILTER_GROUPS) { B -= 3; add("B", `거름 묶음 ${p.filters.length}곳(상한 ${RULE.FILTER_GROUPS})`, p.filters.map((f) => `${f.sel} — ${f.n}개: ${f.list.join(" / ")}`)); }
  // 줄 하나짜리 묶음 제목(총괄 12-19 (9))
  for (const g of p.sideOne ?? []) { B -= 3; add("B", `왼쪽 묶음 "${g.title}" 에 줄이 하나뿐(묶음 제목이 줄을 되풀이)`, [g.sel]); }
  const hr = new Map();
  for (const h of p.hrefs) hr.set(h.href, [...(hr.get(h.href) ?? []), h.sel]);
  for (const [h, sels] of hr) if (sels.length > 1) { B -= 3; add("B", `같은 곳(${h})으로 가는 것 ${sels.length}개`, sels); }
  if (p.crumb?.last && p.crumb.last === p.crumb.title) { B -= 3; add("B", `경로 마지막 마디 = 화면 제목 "${p.crumb.title}"`); }
  const op = new Map();
  for (const h of p.helps ?? []) if (h.opens) op.set(h.opens, [...(op.get(h.opens) ?? []), `${h.zone}: ${h.text}`]);
  for (const [o, l] of op) if (l.length > 1) { B -= 3; add("B", `같은 것을 여는 단추 ${l.length}개(연 것: ${o})`, l); }
  // 한 칸에 서로 다른 정보 둘(총괄 12-19 (11)): 누르는 것 밖 글이 따로 된 요소 둘 이상이거나 ' · ' 로 이은 것
  for (const t of p.tables) for (const col of t.cols) if (col.two) { B -= 3; add("B", `표 칸 "${col.head}" 한 칸에 서로 다른 정보 둘 ${col.two}줄`, col.twoEx ?? []); }
  B = Math.max(0, B);
  // C 이름·눌림(15)
  let C = 15;
  if (p.nameless.length) { C -= 5 * p.nameless.length; instant.push(`글자 없는 누르는 것 ${p.nameless.length}개`); add("C", `글자 없는 누르는 것 ${p.nameless.length}개`, p.nameless.map((x) => `${x.zone}: ${x.sel} (보이는 글자 "${x.text}", 이름 "${x.aria}")`)); }
  if (p.looksPress.length) { C -= 5 * p.looksPress.length; add("C", `눌리지 않는데 눌리는 듯한 것 ${p.looksPress.length}개`, p.looksPress.map((x) => `${x.why}: ${x.sel}`)); }
  // 지우는 동작(총괄 12-19 4): 다른 누르는 것과 꼴(글자 크기·굵기·색·바탕·테두리)이 같으면 어긋남 · 누르면 묻는가
  const dels = p.controls.filter((c) => c.kind === "del" || c.kind === "del-row");
  const others = new Map(p.controls.filter((c) => !["del", "del-row", "select", "select-cell", "input", "input-cell", "toggle", "center"].includes(c.kind) && !c.dis).map((c) => [LOOK(c), c.sel]));
  const same = dels.filter((d) => others.has(LOOK(d)));
  if (same.length) { C -= 5; add("C", `지우는 것이 다른 누르는 것과 같은 꼴 ${same.length}개`, same.slice(0, 4).map((d) => `${d.sel} = ${others.get(LOOK(d))} (${LOOK(d)})`)); }
  if (p.delAsk && !p.delAsk.asked) { C -= 5; add("C", `지우는 것을 눌러도 묻지 않음: "${p.delAsk.sel}"`); }
  // 한 칸 안 누르는 것 수(총괄 12-19 (2) — 원장님 "한 열에 여러개 들어 있는건 열 구분을")
  for (const t of p.tables) for (const col of t.cols) if (col.many) { C -= 3; add("C", `표 칸 "${col.head}" 에 누르는 것이 ${RULE.CELL_CTL}개 넘는 줄 ${col.many}개`, [t.sel]); }
  // 한 칸 한 칸에 보는 일과 할 일이 섞임(총괄 12-19 (8)): 칸 이름과 내용이 맞지 않음
  for (const t of p.tables) for (const col of t.cols) {
    const a = col.acts ?? [], v = a.filter((x) => RULE.VIEW_WORDS.test(x)), d = a.filter((x) => !RULE.VIEW_WORDS.test(x) && !/(삭제|지우기|없애기)$/.test(x));
    if (v.length && d.length) { C -= 3; add("C", `표 칸 "${col.head}" 에 보는 일과 할 일이 섞임`, [`보는 일: ${v.join(" · ")}`, `할 일: ${d.join(" · ")}`]); }
  }
  if (p.marks?.length) { C -= 3 * p.marks.length; add("C", `뜻을 알 수 없는 표시(범례·글자 이름표 없음) ${p.marks.length}개`, p.marks.map((x) => `${x.why}: ${x.sel}`)); }
  C = Math.max(0, C);
  // D 정렬(15)
  let D = 15;
  for (const t of p.tables) for (const c of t.cols) {
    const label = `${t.kind === "g" ? "입력 표" : "보기 표"} ${c.i + 1}번째 칸 "${c.head}"`;
    if (c.thAlign === "empty" && c.tdAlign) { D -= 3; add("D", `${label}: 머리 이름 없음`); }
    // 긴 글 칸(wrap · 비고·메모 등)은 머리 가운데 · 칸 왼쪽이 규칙(요구 30, 총괄 task_b489edf234f1) — 그 짝만 어긋남으로 치지 않는다
    const longOk = c.thAlign === "center" && c.tdAlign === "left" && (c.wrap || RULE.LONG_TEXT.test(c.head));
    if (c.thAlign && c.thAlign !== "empty" && c.tdAlign && c.thAlign !== c.tdAlign && !longOk) { instant.push(`${label} 머리 ${c.thAlign} ≠ 칸 ${c.tdAlign}`); D -= 3; add("D", `${label}: 머리 ${c.thAlign} · 칸 ${c.tdAlign}(어긋남)`); }
    for (const x of c.xDev ?? []) if (x.range > RULE.X_DEV) { D -= 3; add("D", `${label}: 같은 요소 ${x.key} 의 가로 자리가 줄마다 ${x.range}px 다름(${x.n}줄, A·D)`); }
    if (c.tdMixed) { D -= 3; add("D", `${label}: 칸끼리 맞춤 섞임 ${JSON.stringify(c.tdMixed)}`); }
    const a = c.tdAlign || c.thAlign;
    if (a && a !== "center" && a !== "empty" && !c.wrap && !RULE.LONG_TEXT.test(c.head)) { D -= 3; add("D", `${label}: ${a}(기본은 가운데, 긴 글 칸만 왼쪽)`); }
  }
  // 표 상자 안 가로 밀림(총괄 결정 12-19 msg_0380becd7d17): 밀리는 표는 이름 칸 고정(sticky)과 '더 있음' 표시(data-more — 오른쪽 끝 흐림 한 가지)가 있어야 하고,
  //   목록 표(table.t)는 좁은 폭 차례(공용 표 opt.narrow → data-narrow) 없이 밀리면 어긋남. 표마다 5점
  for (const t of p.tables) {
    const x = t.xs;
    if (!x) continue;
    const miss = [t.kind === "t" && !x.narrow ? "좁은 폭 차례 없음" : "", x.stick ? "" : "이름 칸 고정 없음", x.more ? "" : "더 있음 표시 없음"].filter(Boolean);
    if (miss.length) { D -= 5; add("D", `${t.kind === "g" ? "입력 표" : "목록 표"}가 상자 안에서 가로로 밀림: ${miss.join(" · ")}`, [t.sel]); }
  }
  D = Math.max(0, D);
  // E 주된 단추(10)
  let E = 0;
  if (p.pri.length <= 1) E += 5; else add("E", `머리의 채운 단추 ${p.pri.length}개(0 또는 1)`, p.pri.map((x) => x.sel));
  const far = p.pri.filter((x) => x.rightGap > p.w * 0.4);
  if (!p.priOut.length && !far.length) E += 5;
  if (p.priOut.length) add("E", `머리 밖 주된 단추 ${p.priOut.length}개`, p.priOut);
  if (far.length) add("E", "주된 단추가 머리 오른쪽에 있지 않음", far.map((x) => `${x.sel} 오른쪽에서 ${x.rightGap}px`));
  // 화면 종류(총괄 12-19): 넣는·목록 = 주된 단추 하나 · 모음 = 없음. 화면 하나하나를 판단 칸에서 면제하지 않는다
  // 보기 전용 목록(총괄 결정 msg_fc97057afaa7 1 · msg_2f64bae6bc24 ⑤, 규칙바꾼기록 §17): 사람이 늘 누를 주된 일이 없는 목록(넣거나 만드는 일이 없음) — 주된 단추가 있으면 어긋남, 없으면 맞음(보조 단추는 둠). 다른 화면에 붙이려면 총괄에게 묻는다
  const noPri = kind === "모음" || kind === "보기 전용 목록";
  if (noPri && p.pri.length) { E = 0; add("E", `${kind} 화면에 주된 단추 ${p.pri.length}개(없어야 함)`, p.pri.map((x) => x.sel)); }
  // 설정(총괄 결정 msg_4d54a2e12db3): 칸마다 저장되는 화면 — 주된 단추가 없어도 깎지 않음(있으면 위 자리 규칙 그대로)
  if (!noPri && kind !== "칸 넣기" && kind !== "설정" && !p.pri.length) { E = Math.max(0, E - 5); add("E", `머리에 주된 단추 없음(화면 종류 ${kind || "없음"})`); }
  // 칸 넣기(총괄 결정 msg_4a25120fc931 — 규칙바꾼기록 §21): 명단이 정해진 표의 칸에 쓰면 바로 저장되는 화면. 주된 단추가 없어야 하고(줄 더하기·한꺼번에 저장 단추가 있으면 넣는 화면),
  //   머리 오른쪽에 저장 표시(.hsave — 내신 성적 입력과 같은 자리 · 같은 모양)가 있어야 한다. 어긋나면 E 0
  if (kind === "칸 넣기" && p.pri.length) { E = 0; add("E", `칸 넣기 화면에 주된 단추 ${p.pri.length}개(없어야 함 — 줄 더하기·한꺼번에 저장 단추가 있으면 넣는 화면)`, p.pri.map((x) => x.sel)); }
  if (kind === "칸 넣기" && !(p.texts ?? []).some((t) => t.zone === "head" && /(^|[ >])span\.hsave\b/.test(t.sel))) { E = 0; add("E", "칸 넣기 화면 머리 오른쪽에 저장 표시(.hsave) 없음"); }
  // F 빈 곳·간격(15)
  let F = 15;
  for (const t of p.tables) {
    const desk = p.w >= 768;
    if (desk && t.blankRight > RULE.BLANK_RIGHT && t.kind === "t") { F -= 5; add("F", `표 빈 폭이 오른쪽에 몰림 ${t.blankRight}%(오른쪽 빈 폭 − 왼쪽 빈 폭, 상한 ${RULE.BLANK_RIGHT}% — 총괄 msg_c5db2d230566 1)`, [t.sel]); }
    const mx = Math.max(...t.gaps), mn = Math.min(...t.gaps);
    if (t.kind === "t" && t.gaps.length && mx > RULE.TABLE_GAP_MAX) { F -= 5; add("F", `칸이 적은 표 — 고르게 나눈 칸 사이 글자 간격 최대 ${mx}px(상한 ${RULE.TABLE_GAP_MAX})`, [t.sel]); }
    if (t.kind === "t" && t.gaps.length && mn < RULE.GAP_MIN) { F -= 3; add("F", `칸 사이 글자 간격 최소 ${mn}px(하한 ${RULE.GAP_MIN})`, [t.sel]); }
  }
  if (p.w >= 768) for (const x of p.strips ?? []) {
    const side = Math.max(x.left, x.right);
    if (side > RULE.BLANK_RIGHT) { F -= 5; add("F", `줄·띠 안 ${x.right >= x.left ? "오른쪽" : "왼쪽"} 빈 폭 ${side}%(상한 ${RULE.BLANK_RIGHT}%)`, [`${x.sel} 폭 ${x.w}px`]); }
  }
  // 표 열의 빈 칸 비율 · 줄 안 정보와 누르는 것 사이 거리 · 본문 아래 빈 면(총괄 12-19)
  for (const t of p.tables) for (const col of t.cols) {
    if (t.rows && col.blank / t.rows * 100 > RULE.BLANK_COL) { F -= 3; add("F", `표 칸 "${col.head}" 빈 칸 ${col.blank}/${t.rows}줄(${Math.round(col.blank / t.rows * 100)}%, 상한 ${RULE.BLANK_COL}%)`, [t.sel]); }
  }
  for (const g of p.rowGaps ?? []) if (g.gap > RULE.GAP_MAX) { F -= 3; add("F", `줄 안 정보와 누르는 것 사이 ${g.gap}px(상한 ${RULE.GAP_MAX})`, [g.sel]); }
  // 왼쪽 목록 빈 면(raw 의 side.blank)은 재기만 하고 점수에 넣지 않는다(총괄 결정 12-19: 줄 수가 메뉴마다 다른 것이 정상 — 재면 줄을 억지로 늘리거나 틀을 바꾸게 됨)
  // 본문 아래 빈 면(raw 의 screenBlank)은 값으로만 남기고(결과의 fill = 내용이 본문 높이를 채운 %) 판정에 쓰지 않는다(총괄 결정 12-19 msg_a7c32d0a4b5c:
  //   본문이 스크롤 없이 한 화면에 다 들어온 화면은 내용 끝 ~ 창 아래 끝을 빈 면으로 세지 않음 — 이 항목을 맞추려 칸을 편 판을 원장님이 '더 퇴행한 느낌'이라 하심.
  //   본문이 창보다 길면 아래 빈 면이 생기지 않으므로 이 항목은 남는 경우가 없다). 내용 안쪽 빈 곳(칸 속 · 나란한 칸 아래 · 줄 안 거리)은 그대로 잰다
  for (const b of p.blanks) { F -= 5; add("F", `나란한 칸 아래 빈 곳 ${b.empty}px / ${b.of}px`, [`${b.sel} (in ${b.parent})`]); }
  F = Math.max(0, F);
  // T 글자 크기(10)
  let T = 0;
  const sizes = Object.keys(p.sizes).map(Number).sort((a, b) => a - b);
  if (sizes.length <= RULE.FONT_SIZES) T += 5; else add("T", `글자 크기 ${sizes.length}가지(상한 ${RULE.FONT_SIZES}): ${sizes.join(" · ")}px`);
  if (!p.small.length) T += 5; else add("T", `${RULE.FONT_MIN}px 이하 글자 ${p.small.length}곳`, p.small.map((x) => `${x.sel} ${x.px}px`));
  // ── 총괄 12-19 판정(msg_8c8199749c6c) 흠을 기계로(측정 tests/e2e/ui_probe2.ts, 규칙바꾼기록 §10). 점수에서 뺀 곳: A 꼴 · B 되풀이 · C 헷갈림 · D 맞춤 · F 빈 곳·굴림
  const narrow = p.w <= 767;
  // H1(총괄 결정 msg_8957def742e7 — 규칙바꾼기록 §18): 모음 화면(홈)은 "위아래 줄의 금이 같음" 대신 "모든 줄의 칸 금이 12칸 바탕 금(사이 16px) 위" — 바탕 = 가장 넓은 맨 바깥 격자. 허용 2px 그대로
  const g12 = kind === "모음" && p.grid12?.length ? p.grid12 : null;
  if (g12) {
    const base = g12.reduce((a, b) => (b.right - b.left > a.right - a.left ? b : a)), c = (base.right - base.left - 11 * 16) / 12;
    const lines = Array.from({ length: 13 }, (_, k) => [base.left + k * (c + 16), base.left + k * (c + 16) - 16]).flat();
    for (const b of g12) { const miss = b.edges.filter((v) => !lines.some((w) => Math.abs(v - w) <= 2)); if (miss.length) { D -= 3; add("D", `줄의 칸 금이 12칸 바탕 금 위가 아님(H1): ${miss.join("·")}px`, [`${b.sel}: ${b.edges.join("·")}`, `바탕 ${base.left}~${base.right} 칸 ${Math.round(c * 10) / 10}px`]); } }
  }
  for (const x of g12 ? [] : p.vLines ?? []) { D -= 3; add("D", `위아래 띠의 세로 금이 다름(H1): 맞지 않는 금 ${x.miss.join("·")}px`, [`위 ${x.up}: ${x.upEdges.join("·")}`, `아래 ${x.down}: ${x.downEdges.join("·")}`]); }
  for (const x of p.rowEdges ?? []) { D -= 3; add("D", `한 줄로 놓인 칸들의 ${x.what}이 다름(H2·H3)`, [x.sel, ...x.list]); }
  for (const x of p.flowChk ?? []) { D -= 3; add("D", `흐름 단의 ${x.what}이 다름(총괄 결정 msg_4cb28463b030 가)`, [x.sel, ...x.list]); }
  for (const x of p.cardSets ?? []) { A = Math.max(0, A - 2); add("A", `나란한 카드(${x.cls})의 속 꼴이 다름(H4)`, [x.sel, ...x.sigs]); }
  for (const x of p.moreAll ?? []) { B = Math.max(0, B - 3); add("B", `줄이 다 보이는데 '모두 보기'가 있음(H7 — 머리 ${x.n} = 보이는 줄 ${x.li})`, [x.sel]); }
  if ((p.menuHit ?? []).length) { C = Math.max(0, C - 5); instant.push(`위 메뉴 겹침·닿지 않음 ${p.menuHit.length}곳`); add("C", `위 메뉴 겹침·닿지 않음(M1)`, p.menuHit); }
  if (kind === "모음" && narrow && p.stuck) { F = Math.max(0, F - 5); add("F", `모음 화면이 좁은 폭에서 제목 줄(${p.stuck}px)이 굳어 남고 본문만 굴러감(M3 — 쪽 전체가 굴러가야 함)`); }
  for (const x of p.actAlone ?? []) { D -= 3; add("D", `줄 끝 할 일 글 "${x.act}"이 홀로 다음 줄로 내려감(M4)`, [x.sel]); }
  for (const x of p.selEdge ?? []) { D -= 3; add("D", `표 칸 안 고르기가 칸을 넘어 꺾쇠가 칸 금에 붙음(N1 — ${-x.gap}px 넘침)`, [x.sel]); }
  for (const x of p.emptyCols ?? []) { F = Math.max(0, F - 3); add("F", `표 칸 "${x.head}" 가 표 폭 ${x.pct}%를 차지하는데 모든 줄이 빈 칸(N2 — 15% 넘음)`, [x.sel]); }
  if ((p.selLooks ?? []).length > 1) { A = Math.max(0, A - 2); add("A", `거름 줄 · 제목 줄 고르기 글자 꼴 ${p.selLooks.length}가지(N3)`, p.selLooks); }
  if (narrow) for (const x of p.tableRoll ?? []) { F = Math.max(0, F - 5); add("F", `좁은 폭에서 표 상자가 본문과 따로 세로로 굴러감(P1 — ${x.sh}/${x.ch}px)`, [x.sel]); }
  for (const x of p.stickNotFirst ?? []) { D -= 5; add("D", `밀리는 표의 고정 칸이 맨 앞이 아님(P3 — ${x.at}번째 칸)`, [x.sel, x.cell]); }
  for (const x of p.headFloat ?? []) { D -= 3; add("D", `제목 줄 둘째 줄이 왼쪽 금에서 ${x.left}px 떠 있음(P4)`, [x.sel]); }
  if (p.condSum?.again) { B = Math.max(0, B - 3); add("B", `조건 요약에 늘 보이는 첫째 조건 값 "${p.condSum.again}"이 또 나옴(P5)`); }
  if (p.condSum?.lines > 1) { F = Math.max(0, F - 3); add("F", `조건 요약이 ${p.condSum.lines}줄로 꺾임(P5)`); }
  if ((p.topBars ?? []).length) { C = Math.max(0, C - 3); add("C", `위 띠에 굴림 막대가 보임(P6 — 지금 메뉴 표시와 헷갈림)`, p.topBars); }
  // 위 띠 차례(요구 15 — 총괄 msg_c397b000cc85 (나) · 판정 msg_49643cff8a71, 규칙바꾼기록 §14): 작업공간 A = 홈 · 학생 · 내신 · 모의고사 · 입시 묶음 · 실전특강 · 빈 칸 · 관리,
  //   작업공간 B = 홈 · 학생 · 내신 · 온라인 진단 · 입시 묶음 · 일일보고 · 빈 칸 · 관리(온라인 진단 = A 의 모의고사 자리 — 총괄 결정 msg_be2c5afd2fa6, 규칙바꾼기록 §19). 입시 묶음 = 위 메뉴의 묶음(.mgrp) 안 링크 · 접힌 묶음 링크(.mfold). 차례를 모르는 링크도 어긋남.
  //   768 이상은 관리 앞에 빈 칸(24px 이상) — 767 아래는 메뉴 칸 전체를 한 줄로 밀어 관리가 줄 끝에 이어 붙음(frame.css). 원장님이 말씀으로 정하신 차례라 어긋나면 즉시 불합격
  const RANK = { 홈: 0, 학생: 1, 내신: 2, 모의고사: 3, "온라인 진단": 3, 실전특강: 5, 일일보고: 5, 관리: 6 };
  if (p.topOrder) {
    const t = p.topOrder, rk = (x) => (x.grp ? 4 : RANK[x.text] ?? -1), bad = [];
    for (const x of t) if (rk(x) < 0) bad.push(`차례를 모르는 링크 ${x.text}`);
    for (let i = 1; i < t.length; i++) if (rk(t[i]) >= 0 && rk(t[i]) < rk(t[i - 1])) bad.push(`${t[i - 1].text} 다음에 ${t[i].text}`);
    const ad = t.findIndex((x) => x.text === "관리");
    if (ad >= 0 && ad !== t.length - 1) bad.push(`관리 뒤에 ${t.slice(ad + 1).map((x) => x.text).join(" · ")}`);
    if (ad > 0 && !narrow && t[ad].left - t[ad - 1].right < 24) bad.push(`관리 앞 빈 칸 ${t[ad].left - t[ad - 1].right}px(24px 아래)`);
    if (bad.length) { instant.push(`위 띠 차례 어긋남 ${bad.length}곳`); add("즉시", `위 띠 차례가 요구 15와 다름(${t.map((x) => x.grp ? `[${x.text}]` : x.text).join(" · ")})`, bad); }
  }
  // 왼쪽 목록 같은 그림(총괄 판정 072532 새 G, 규칙바꾼기록 §16): 한 왼쪽 목록 안에 같은 그림 둘 이상 = 흠(C −3/묶음 — 접으면 그림으로 줄을 가를 수 없음)
  for (const x of p.properNum ?? []) { B -= 3; add("B", "고유 이름 표시(data-proper)가 붙은 글이 수 꼴(n명 · n건 · n%) — 같은 수 규칙을 빠져나감(총괄 msg_71a114c81294)", [x]); }
  for (const x of p.stuckGap ?? []) { D = Math.max(0, D - 3); add("D", `굴린 끝 사진에서 붙은 줄 위 틈 · 줄 옆 빈 곳(${x.gap[0]}~${x.gap[1]}px)으로 굴러가는 내용이 보임(075838 판정 2)`, [x.sel, x.hit]); }
  const segBig = (p.condSegBig ?? []).filter((x) => x.n > RULE.COND_SEG_MAX);
  if (segBig.length) { instant.push(`조건 줄 단추 묶음 ${RULE.COND_SEG_MAX}개 넘음 ${segBig.length}곳`); add("즉시", `조건 줄 안 단추 묶음이 ${RULE.COND_SEG_MAX}개를 넘음 — 넘침 흐림 화면 시험(site_more 25, 319 에서 뺌)을 이 화면으로 되살릴 것(총괄 msg_9bd8f1613a3c)`, segBig.map((x) => `${x.sel} ${x.n}개`)); }
  for (const x of p.condNoValue ?? []) { A = Math.max(0, A - 2); add("A", "접은 거름 줄 요약에 고른 값이 없음(\"조건\"만 — 075838 판정 3, 다른 목록은 고른 값을 보임)", [x]); }
  for (const x of p.iconDup ?? []) { C = Math.max(0, C - 3); add("C", `왼쪽 목록에 같은 그림 ${x.length}줄(접으면 가를 수 없음 — 072532 새 G)`, x); }
  // ── 총괄 판정 061139(msg_d1940d9a7671) 흠 A · C · D · E(측정 ui_probe2, 규칙바꾼기록 §15)
  for (const x of p.pressLook ?? []) { A = Math.max(0, A - 2); add("A", `누르는 글자 "${x.text}"의 색 ${x.color}이 .lnk 색(${x.info})과 다름(061139 D)`, [x.sel]); }
  if (narrow) for (const x of p.narrowHidden ?? []) { F = Math.max(0, F - 3); add("F", "좁은 폭(쪽 전체가 굴러 높이 제한 없음)에 숨긴 줄이 있음(061139 C)", [x]); }
  for (const x of p.rowHeights ?? []) { A = Math.max(0, A - 2); add("A", `같은 목록의 줄 높이가 다름 ${x.lo}~${x.hi}px(꺾인 줄 — 061139 A)`, [x.sel, ...x.tall]); }
  for (const x of p.groupSlide ?? []) { D = Math.max(0, D - 3); add("D", `옆으로 미는 표의 묶음 줄 글이 밀려 나감 ${x.n}줄(왼쪽에 붙어 남지 않음 — 061139 E)`, [x.sel, ...x.rows]); }
  // ── 총괄 판정 051252(msg_48bad8866755) 새 흠(측정 ui_probe2, 규칙바꾼기록 §11)
  for (const x of p.hideRoom ?? []) { F = Math.max(0, F - 3); add("F", `숨긴 줄이 있는데 상자 안에 그 줄이 들어갈 빈 곳 ${x.room}px(견준 높이 ${x.rowH}px = ${x.how ?? "보이는 줄 가운데 가장 낮은 줄"} — 051252 새1)`, [x.sel]); }
  for (const x of p.barNoPct ?? []) { A = Math.max(0, A - 2); add("A", `진행이 아닌 곳에 진행 막대 꼴(상자에 % 없음 — 051252 새2)`, [x.sel, x.bar]); }
  if (kind === "모음" && narrow && p.firstTask && p.firstTask.bottom > p.firstTask.vh) { F = Math.max(0, F - 5); add("F", `좁은 폭 첫 화면에 할 일 첫 묶음이 다 안 들어옴(아래 끝 ${p.firstTask.bottom} > 화면 ${p.firstTask.vh} — 051252 새4)`, [p.firstTask.sel]); }
  const gs = (p.stackGaps ?? []).map((x) => x.gap);
  if (gs.length > 1 && Math.max(...gs) - Math.min(...gs) > 4) { D -= 3; add("D", `위아래로 붙어 놓인 넓은 상자 사이 간격이 다름(${[...new Set(gs)].join(" · ")}px — 051252 새5)`, p.stackGaps.map((x) => `${x.a} ↔ ${x.b} ${x.gap}px`)); }
  for (const x of p.rightShort ?? []) { D -= 3; add("D", `넓은 상자 오른쪽 끝이 다른 상자보다 ${x.max - x.right}px 짧음(051252 새6)`, [x.sel]); }
  if (narrow && p.stickArea && p.stickArea.px > p.stickArea.limit) { F = Math.max(0, F - 5); add("F", `좁은 폭에서 굴려도 위에 붙어 남는 높이 ${p.stickArea.px}px(허용 = 위 띠 + 한 줄 ${p.stickArea.limit}px — 051252 새7)`, p.stickArea.what); }
  if (narrow && kind === "넣는") for (const x of p.inputLate ?? []) { D -= 5; add("D", `옆으로 밀리는 넣는 표의 첫 화면에 넣는 칸이 없음(보이는 칸 ${x.seen.join(" · ")} — 051252 새9)`, [x.sel]); }
  for (const x of p.cardRows ?? []) { A = Math.max(0, A - 2); add("A", `나란한 카드(${x.cls})의 줄 짜임이 다름(051252 새10)`, [x.sel, ...x.rows]); }
  D = Math.max(0, D);
  // 즉시 불합격
  if (p.overflowX > 1) instant.push(`가로 넘침 ${p.overflowX}px`);
  if ((p.boxOver ?? []).length) { instant.push(`굴림 상자 안 가로 넘침 ${p.boxOver.length}곳`); add("즉시", `굴림 상자 안 가로 넘침 ${p.boxOver.length}곳(표 상자 · 옆으로 미는 줄 빼고 — 총괄 결정 msg_3fc3ca681ba9)`, p.boxOver.map((x) => `${x.sel} ${x.over}px`)); }
  if (p.forbidden?.length) { instant.push(`없애라고 하신 이름 ${p.forbidden.join(" · ")}`); add("G", `없애라고 하신 이름이 보임: ${p.forbidden.join(" · ")}`, ["docs/ui-score/없앤이름.json"]); }
  if (p.whoWords?.length) { instant.push(`보는 사람에 맞지 않는 말 ${p.whoWords.length}곳`); add("G", `원장님이 할 일을 남 얘기처럼 적은 말 ${p.whoWords.length}곳(보는 사람에 맞게 — 누구에게 말하면 되는지로)`, p.whoWords.map((x) => `${x.sel}: ${x.text}`)); }
  const env = p.env ?? [];
  const leftover = [p.hoverLeft ? `마우스 올림 꼴: ${p.hoverLeft}` : "", p.focusLeft ? `초점 꼴: ${p.focusLeft}` : "", p.loading ? "읽는 중(본문 옅게 · 띠)에 찍힘(P6)" : ""].filter(Boolean);
  if (leftover.length) add("잴 수 없음", "찍은 화면에 마우스 올림 · 초점 꼴이 남음", leftover);
  const denied = p.denied ?? [];
  if (denied.length) add("잴 수 없음", "재려던 화면이 아니라 못 여는 주소 안내가 열림", denied.map((x) => `${x.sel}: ${x.text}`));
  if (env.length) add("잴 수 없음", `환경 알림 ${env.length}개`, env.map((x) => `${x.sel}: ${x.text}`));
  if (p.clipped.length) { instant.push(`글자 잘림 ${p.clipped.length}곳`); add("즉시", `글자 잘림 ${p.clipped.length}곳`, p.clipped.map((x) => `${x.sel} ${x.sw}/${x.cw}`)); }
  if (p.clipV?.length) { instant.push(`세로 글자 잘림 ${p.clipV.length}곳`); add("즉시", `세로 글자 잘림 ${p.clipV.length}곳(총괄 msg_b2348ac9fcb9 4)`, p.clipV.map((x) => `${x.sel} ${x.sh}/${x.ch}`)); }
  // 왼쪽 목록 칸 못 찾음(총괄 msg_b2348ac9fcb9 6): 왼쪽 목록이 보이는데 줄(.item)을 하나도 못 찾으면 빈 면 0% 로 치지 않음.
  //   묶음 제목(grp) · 안 켜진 줄(item)이 없는 것은 그런 목록(묶음 없는 목록 · 줄 하나)일 수 있어 못 찾음으로 치지 않는다
  const sideMiss = p.sideShown && p.side && p.side.blankFrom === null ? ["왼쪽 목록 칸 못 찾음"] : [];
  if (sideMiss.length) add("잴 수 없음", "왼쪽 목록 칸 못 찾음", [`grp ${p.side.grp ? "있음" : "없음"} · item ${p.side.item ? "있음" : "없음"} · 빈 면 기준 ${p.side.blankFrom ?? "없음"}`]);
  const items = { A: r1(A), B: r1(B), C: r1(C), D: r1(D), E: r1(E), F: r1(F), T: r1(T) };
  const MAX = { A: 20, B: 15, C: 15, D: 15, E: 10, F: 15, T: 10 };
  const total = r1(Object.values(items).reduce((a, b) => a + b, 0));
  const j = Object.fromEntries(Object.keys(JUDGE).map((k) => [k, judge[k] ?? null]));
  const unscored = Object.entries(j).filter(([, x]) => !x || typeof x.ok !== "boolean" || !x.evidence).map(([k]) => k);
  const judgeNo = Object.entries(j).filter(([, x]) => x && x.ok === false).map(([k]) => k);
  const low = Object.entries(items).filter(([k, x]) => x < MAX[k] * RULE.ITEM_MIN).map(([k]) => k);
  if (!kind) unscored.push("화면 종류");
  const verdict = missing.length ? "잴 수 없음(잰 칸 빠짐)" : denied.length ? "잴 수 없음(못 여는 주소)" : sideMiss.length ? "잴 수 없음(왼쪽 목록 칸 못 찾음)" : env.length ? "잴 수 없음(환경 알림)" : leftover.length ? "잴 수 없음(사진 상태)" : instant.length ? "즉시 불합격" : unscored.length ? "판정 보류(미채점)" : total < RULE.PASS_TOTAL || low.length || judgeNo.length ? "불합격" : "합격";
  // 못 여는 주소를 잰 숫자는 그 화면의 점수가 아니다 — 총점을 비워 다른 판과 견주지 못하게 함
  return { name, w: p.w, kind, route: p.route ?? "", total: denied.length ? null : total, items, max: MAX, verdict, instant, unscored, judge: j, violations: v, shot: p.shot, fill: 100 - (p.screenBlank ?? 0), side: p.sideRows ?? null };
}

/** 여러 화면을 같이 넣으면: 같은 폭에서 종류마다 모양을 합쳐 가짓수를 다시 센다 · 표 머리·줄 높이·머리 꼴이 화면끼리 같은가 */
export function crossScreens(all0) {
  const raw = Object.fromEntries(Object.entries(all0).filter(([, p]) => !p.denied?.length)); // 못 여는 주소의 안내 화면은 견주지 않음
  const byW = {};
  for (const [k, p] of Object.entries(raw)) (byW[p.w] ??= []).push([k.split("@")[0], p]);
  const out = [];
  for (const [w, list] of Object.entries(byW)) {
    if (list.length < 2) continue;
    const all = list.flatMap(([n, p]) => ctrls(p).map((c) => ({ ...c, sel: `${n}: ${c.sel}` })));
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
  // 제목 줄 글이 넓은 폭에는 있고 좁은 폭에는 없음(총괄 12-19 M2 — 390 에서 날짜·재원 학생 수가 빠졌다). 수는 지워 글 모양으로 견줌
  const byName = {};
  for (const [k, p] of Object.entries(raw)) (byName[k.split("@")[0]] ??= []).push(p);
  for (const [n, ps] of Object.entries(byName)) {
    if (ps.length < 2 || !ps.every((p) => p.headInfo)) continue;
    const s = [...ps].sort((a, b) => b.w - a.w), wide = s[0], nar = s[s.length - 1];
    const lost = wide.headInfo.filter((t) => !nar.headInfo.includes(t));
    if (lost.length) out.push({ w: nar.w, msg: `${n}: 제목 줄 글이 ${wide.w} 에는 있고 ${nar.w} 에는 없음(M2)`, list: lost });
  }
  // 계정이 달라도 머리 줄 단추 자리 차례가 같음(총괄 판정 102516 2): 원장 판(headSig)과 한 센터 계정(headSigOne, --kinds 판)
  for (const [k, p] of Object.entries(raw)) if (p.headSigOne != null && p.headSig != null && p.headSigOne !== p.headSig)
    out.push({ w: p.w, msg: `${k.split("@")[0]}: 계정마다 머리 줄 단추 자리 차례가 다름`, list: [`원장: ${p.headSig}`, `한 센터: ${p.headSigOne}`] });
  return out;
}

export function toMd(res, cross) {
  const L = ["# 화면 점수표", "", "기계 항목은 그려진 화면의 계산된 값으로 잼(tests/e2e/ui_probe.ts · tools/ui-score-calc.mjs). 판단 항목(J1~J5)은 예/아니오 + 증거 사진. 미채점이 있으면 합격 아님.", "",
    "| 화면@폭 | 총점 | A 모양 | B 되풀이 | C 이름·눌림 | D 정렬 | E 주된 단추 | F 빈 곳 | T 글자 | 판정 |", "|---|---|---|---|---|---|---|---|---|---|"];
  for (const r of res) L.push(r.total == null ? `| ${r.name}@${r.w} | - | - | - | - | - | - | - | - | ${r.verdict} |` : `| ${r.name}@${r.w} | **${r.total}** | ${r.items.A}/20 | ${r.items.B}/15 | ${r.items.C}/15 | ${r.items.D}/15 | ${r.items.E}/10 | ${r.items.F}/15 | ${r.items.T}/10 | ${r.verdict} |`);
  for (const r of res) {
    L.push("", `## ${r.name}@${r.w} — ${r.total == null ? "" : `${r.total}점 · `}${r.verdict}`, "", `주소: ${r.route} · 화면 종류: ${r.kind || "없음"} · 사진: ${r.shot} · 내용이 본문 높이를 채운 비율 ${r.fill ?? "-"}%(값으로만, 판정에 안 씀 — 총괄 12-19)`);
    // 옆 밀림 줄(더 있음 표시가 보여 가로 넘침 셈에서 뺀 줄 — 총괄 판정 msg_b8af87532356): 개수 · 넘친 px. 몇 개까지인지는 사진 판정
    if (r.side) L.push("", `옆 밀림 줄 ${r.side.length}개${r.side.length ? `: ${r.side.map((x) => `${x.sel} ${x.over}px`).join(" · ")}` : ""}`);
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
