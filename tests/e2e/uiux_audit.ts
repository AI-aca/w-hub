// 화면 한 장의 접근성·화면 기준 자동 검사(새 도구 없이 브라우저 안에서 직접 잰다). uiux.spec.ts 가 쓴다. 기준: docs/화면_기준.md 6절.
// 위반(findings)은 '규칙 + 요소 모양(sig)'으로 적는다. sig 에는 학생 이름 같은 자료 글자를 넣지 않는다(자료가 바뀌어도 같은 위반은 같은 sig).
// 글자 모음(texts)은 보고서용(단추·탭·표 머리·빈 화면 안내·영어 낱말)이고 시험을 빨강으로 만들지 않는다.
// 화면_기준 6-2 보강(2026-12-10): ① 글칸_손잡이 ② 왼쪽_조건칸·왼쪽본문_중복 ③ 규격_높이·규격_글자 ④ 금지_문구·영어_낱말 — ① 과 ④ 금지_문구는 기준 파일 예외 없이 늘 빨강(STRICT).
// 보강 7번(4폭 실측 0건): 표_잘림 · 조건본문_중복 도 STRICT. 짧은글_꺾임은 기존 화면 1곳(25_수업_setup 반 목록 이름)이 남아 기준 파일로 센다.
export const STRICT = new Set(["글칸_손잡이", "금지_문구", "머리_제목", "머리_경로", "주_단추_하나", "표_꺾임", "가로_넘침", "표_카드밖", "표_겹침", "표_잘림", "조건본문_중복", "입력_테두리"]);
// 영어_낱말은 기준 파일로 센다(관리 › 변경 기록의 계정 글자·입시 설정의 AI 지시문 자리 표시처럼 자료에서 오는 낱말이 남아 있어서 — 줄이는 것만 허용)
import type { Page } from "@playwright/test";

export type Finding = { rule: string; sig: string; n: number; sample: string };

/** wide=true(uiux.spec 전체 점검)일 때만 규격_높이·규격_글자·영어_낱말을 본다 — 아직 다시 만들지 않은 화면이 많아 기준 파일로 세고 줄여 간다.
 *  화면마다의 시험(clean)은 늘 0건이어야 하는 규칙만 본다. */
export async function audit(page: Page, wide = false): Promise<{ findings: Finding[]; texts: Record<string, string[]> }> {
  // 끝이 있는 움직임(창 열림 등)이 끝난 뒤에 잰다 — 여는 중(0.98배)에 재면 24px 칸이 23.5px 로 나온다. 끝없는 것(불러오는 중 글자)은 기다리지 않는다
  //   스크롤에 묶인 움직임(위 메뉴 흐림)은 시계로 끝나지 않으므로 문서 시계 것만, 그래도 1초까지만
  //   먼저 두 화면 틀(rAF)을 기다린다 — 창 크기를 막 바꾼 뒤에는 폭 조건(matchMedia) 바뀜 알림이 다음 화면 틀에 와서 화면을 다시 그린다(왼쪽 목록이 펼쳐짐).
  //   그 전에 움직임을 모으면 새로 생긴 줄의 켜짐 움직임(item-on: 바탕이 투명에서 시작)을 놓치고, 움직이는 중에 재어 '글자_대비부족'이 났다(admission_report 1280 흔들림)
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.evaluate(() => Promise.race([new Promise((r) => setTimeout(r, 1000)), Promise.all(document.getAnimations()
    .filter((x) => x.timeline === document.timeline && x.effect?.getComputedTiming().iterations !== Infinity).map((x) => x.finished.catch(() => undefined)))]));
  return await page.evaluate((wide) => {
    const out = new Map<string, { rule: string; sig: string; n: number; sample: string }>();
    const vis = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== "hidden" && cs.display !== "none" && !el.closest("[hidden],#toasts");
    };
    const zone = (el: Element) => el.closest("dialog") ? "창" : el.closest(".top") ? "위" : el.closest(".side") ? "왼쪽" : el.closest(".head") ? "머리" : el.closest(".gatebox") ? "로그인" : "본문";
    const shape = (el: Element) => {
      const cls = [...el.classList].filter((c) => !/^(on|off|sel3?|saving|over|past|pick|hol)$/.test(c)).sort().slice(0, 3);
      const t = el.getAttribute("type");
      return `${zone(el)}:${el.tagName.toLowerCase()}${t ? `[${t}]` : ""}${cls.map((c) => "." + c).join("")}`;
    };
    const add = (rule: string, el: Element, extra = "", sample = "") => {
      const sig = shape(el) + (extra ? ` ${extra}` : "");
      const k = rule + "|" + sig;
      const o = out.get(k);
      if (o) o.n++; else out.set(k, { rule, sig, n: 1, sample: sample.slice(0, 60) });
    };
    const text = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();
    const nameOf = (el: Element): string => {
      const a = el.getAttribute("aria-label") || el.getAttribute("title") || "";
      if (a.trim()) return a.trim();
      const lb = el.getAttribute("aria-labelledby");
      if (lb) return lb.split(/\s+/).map((i) => text(document.getElementById(i) ?? document.createElement("i"))).join(" ").trim();
      if ((el as HTMLInputElement).labels?.length) return [...(el as HTMLInputElement).labels!].map(text).join(" ").trim();
      if (/^(BUTTON|A|SUMMARY)$/.test(el.tagName) || el.getAttribute("role")) return (text(el) || [...el.querySelectorAll("img[alt]")].map((i) => i.getAttribute("alt")).join(" ")).trim();
      return "";
    };
    // 1. 입력 칸 이름: 화면 읽기 프로그램·자동 시험이 칸을 찾을 수 있게(label · aria-label · title). 안내 글(placeholder)만 있으면 따로 센다.
    for (const el of document.querySelectorAll("input:not([type=hidden]),select,textarea")) {
      if (!vis(el)) continue;
      if (!nameOf(el)) add(el.getAttribute("placeholder") ? "입력칸_안내글만" : "입력칸_이름없음", el);
    }
    // 2. 단추·링크 이름
    for (const el of document.querySelectorAll("button,a[href],[role=button],[role=tab]")) if (vis(el) && !nameOf(el)) add("단추_이름없음", el);
    // 3. 그림 설명
    for (const el of document.querySelectorAll("img")) if (vis(el) && !el.hasAttribute("alt")) add("그림_설명없음", el);
    // 4. 같은 id 두 번
    const ids = new Map<string, number>();
    for (const el of document.querySelectorAll("[id]")) ids.set(el.id, (ids.get(el.id) ?? 0) + 1);
    for (const [id, n] of ids) if (n > 1) add("id_중복", document.getElementById(id)!, "#" + id.replace(/\d+/g, "N"));
    // 5. 제목(h1) 하나
    const h1 = [...document.querySelectorAll("h1")].filter(vis);
    if (h1.length !== 1) add(h1.length ? "제목_여럿" : "제목_없음", document.body, `${h1.length}`);
    // 6. 글자 대비(WCAG AA: 보통 글자 4.5, 큰 글자 3). 배경 그림·그라데이션 위 글자와 사용할 수 없는 칸(disabled)은 뺀다.
    const rgba = (s: string) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; };
    const lum = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const hex = (c: number[]) => "#" + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
    const bgOf = (el: Element | null): number[] | null => {
      const stack: number[][] = [];
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.backgroundImage !== "none") return null;
        const c = rgba(cs.backgroundColor);
        if (c && c[3] > 0) { stack.push(c); if (c[3] >= 1) break; }
      }
      let base = [255, 255, 255];
      for (const c of stack.reverse()) base = base.map((v, i) => v * (1 - c[3]) + c[i] * c[3]);
      return base;
    };
    const textEls = new Set<Element>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent?.trim() && n.parentElement) textEls.add(n.parentElement);
    for (const el of textEls) {
      if (!vis(el) || el.closest("[disabled],.off,svg,option") || (el as HTMLElement).closest("button:disabled")) continue;
      const cs = getComputedStyle(el);
      if (Number(cs.opacity) < 1) continue;
      if (parseFloat(cs.fontSize) === 0) continue; // 글자 크기 0 = 일부러 숨긴 글자(좁은 화면 위 띠의 로고 글자·사용자 이름) — 보이지 않으므로 대비·크기 검사 밖
      const fg = rgba(cs.color), bg = bgOf(el);
      if (!fg || !bg) continue;
      const f = fg[3] < 1 ? fg.slice(0, 3).map((v, i) => v * fg[3] + bg[i] * (1 - fg[3])) : fg;
      const [a, b] = [lum(f), lum(bg)].sort((x, y) => y - x);
      const ratio = (a + 0.05) / (b + 0.05);
      const px = parseFloat(cs.fontSize), big = px >= 24 || (px >= 18.66 && Number(cs.fontWeight) >= 700);
      if (ratio < (big ? 3 : 4.5)) add("글자_대비부족", el, `${hex(f)}/${hex(bg)} ${ratio.toFixed(1)}`, text(el));
      // 출력물 종이(.paper, 화면_기준 4-8)는 A4 인쇄 글자 크기(9~22px)라 11px 검사 밖 — 대비는 그대로 본다
      if (px < 11 && !el.closest(".paper")) add("글자_11px미만", el, `${px}px`, text(el));
    }
    // 7. 누르는 곳 크기(WCAG 2.2 AA 24×24px). 글 속 링크는 뺀다.
    for (const el of document.querySelectorAll("button,[role=button],[role=tab],a.btn,a.item,select,input[type=checkbox],input[type=radio]")) {
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 24) add("누르는곳_24px미만", el, "", nameOf(el));
    }
    // 8. 가로 넘침: 페이지 전체가 옆으로 밀리거나, 위쪽 띠(메뉴)가 화면 밖으로 나감
    if (document.documentElement.scrollWidth > innerWidth + 1) add("가로_넘침", document.body, "페이지");
    // 19 ①·②(4장 3번, 12-11 표 상자): 본문(.content)도 옆으로 밀리면 안 되고, 표는 자기를 감싼 카드 오른쪽 밖으로 보이면 안 된다(표 상자 안에서만 밀림).
    //   표를 오른쪽 끝까지 민 상태에서도 다시 잰다(아래 19 ③). 예외 0건(STRICT).
    const boxChecks = (when: string) => {
      for (const c of document.querySelectorAll(".content")) if (vis(c) && c.scrollWidth > c.clientWidth + 1) add("가로_넘침", c, `본문 ${when}`);
      for (const t of document.querySelectorAll(".main table")) {
        if (!vis(t)) continue;
        const card = t.closest(".card");
        if (!card) continue;
        let right = t.getBoundingClientRect().right; // 보이는 오른쪽 끝 = 표와 카드 사이 잘라 보이는 상자들로 자른 값
        for (let el = t.parentElement; el && el !== card; el = el.parentElement) if (getComputedStyle(el).overflowX !== "visible") right = Math.min(right, el.getBoundingClientRect().right);
        if (getComputedStyle(card).overflowX !== "visible") right = Math.min(right, card.getBoundingClientRect().right);
        if (right > card.getBoundingClientRect().right + 1) add("표_카드밖", t, when, `${Math.round(right - card.getBoundingClientRect().right)}px`);
      }
    };
    boxChecks("처음");
    // 옆으로 미는 상자(메뉴 칸 — 390 은 메뉴 칸 전체 .menu, 그 밖은 .mlist) 안에서 밀려 나간 것은 넘침이 아니다(밀어서 닿음, 끝 흐림). 상자 자체가 화면 밖이면 넘침
    const rolled = (el: Element): boolean => { for (let a = el.parentElement; a && !a.matches(".top"); a = a.parentElement) { const o = getComputedStyle(a).overflowX; if ((o === "auto" || o === "scroll") && a.getBoundingClientRect().right <= innerWidth + 1) return true; } return false; };
    for (const el of document.querySelectorAll(".top *")) if (vis(el) && el.getBoundingClientRect().right > innerWidth + 1 && !rolled(el)) { add("가로_넘침", el, "위쪽 띠"); break; }
    const main = document.querySelector(".main");
    // 본문이 왼쪽 칸에 밀려 좁아진 것만(휴대폰 390px 는 화면 자체가 좁으므로 뺀다)
    if (main && innerWidth >= 600 && main.getBoundingClientRect().width < 420) add("본문_좁음", main, "420px 미만");
    // 9. 표 머리 없는 표
    for (const el of document.querySelectorAll("table")) if (vis(el) && !el.querySelector("th")) add("표_머리없음", el);

    // 10. (6-2 ①) 글 칸 손잡이: 잡아 늘리는 손잡이가 있는 글 칸
    for (const el of document.querySelectorAll("textarea")) if (vis(el) && getComputedStyle(el).resize !== "none") add("글칸_손잡이", el, getComputedStyle(el).resize);
    // 10-2. 입력 칸 테두리(화면_기준 4-1 --input-line, #154 확인 검수 L-2): 테두리가 보이는 입력 칸은 계산된 색이 --input-line(초점이면 --input-focus, 틀림이면 --input-bad).
    //   CSS·화면 코드 글자 검사(design-tokens·input-line)가 못 보는 곳(여러 줄 태그·다른 이름의 클래스)을 실제 화면에서 막는다. 테두리 없는 칸(입력 표 칸 등)은 표 칸 선을 쓰므로 뺀다.
    //   입시 화면·학생 링크(?student=)도 예외 없이 본다(뼈대 차례 3, 항목 117)
    {
      const probe = document.createElement("i");
      document.body.appendChild(probe);
      const tok = (v: string) => { probe.style.color = `var(${v})`; return getComputedStyle(probe).color; };
      const ok = new Set(["--input-line", "--input-focus", "--input-bad"].map(tok));
      probe.remove();
      for (const el of document.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=range]):not([type=color]),select,textarea")) {
        if (!vis(el)) continue;
        const cs = getComputedStyle(el);
        for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
          const w = parseFloat(cs.getPropertyValue(`border-${side.toLowerCase()}-width`)), c = cs.getPropertyValue(`border-${side.toLowerCase()}-color`), a = rgba(c);
          if (!w || cs.getPropertyValue(`border-${side.toLowerCase()}-style`) === "none" || !a || a[3] === 0) continue;
          if (!ok.has(c)) { add("입력_테두리", el, `${hex(a)}`, nameOf(el)); break; }
        }
      }
    }
    // 11. (6-2 ②) 왼쪽에는 화면 목록·옆 건 명단만: 조건 칸(select·input)이 있으면 위반. 예외 둘: 한 건을 연 화면의 명단 찾기 칸 [data-find],
    //     메뉴 전체에 걸치는 고르기를 두는 왼쪽 위 칸 .mtop(뼈대 확정 2절 — 입시 네 메뉴의 '입시 학년도'·끝낸 학생 보기, 항목 117)
    //     + 한 건을 연 화면의 명단 상태 고르기 하나(.stu-flt > select[data-roster] — 목록이 거름을 넘긴 때만, 원장님 의견 12-19 · 총괄 msg_5d312433e36a)
    for (const el of document.querySelectorAll(".side select, .side input:not([type=hidden])")) if (vis(el) && !el.hasAttribute("data-find") && !el.closest(".mtop") && !el.matches(".stu-flt > select[data-roster]")) add("왼쪽_조건칸", el, nameOf(el));
    // 12. (6-2 ②) 왼쪽과 본문에 같은 항목(목록 표의 첫 칸 글)이 셋 넘게 겹치면 같은 명단을 두 번 보인 것
    {
      const sideT = new Set([...document.querySelectorAll(".side a.item .tx")].filter(vis).map(text).filter((t) => t.length > 1));
      const mainT = [...document.querySelectorAll(".main table tbody tr > :first-child")].filter(vis).map(text);
      const dup = mainT.filter((t) => sideT.has(t)).length;
      if (dup > 3) add("왼쪽본문_중복", document.querySelector(".side") ?? document.body, `${dup}건`);
    }
    // 13. (6-2 ③) 칸·단추 규격(4-2·4-4): 단추·일반 칸은 틀의 --ctl, 작은 단추는 틀의 .btn.sm 높이 — 표 안 칸·인쇄 본은 뺀다. 글자 크기는 틀의 --fs-* 값만.
    //     값을 여기 숫자로 박지 않고 app.css 에서 읽는다(틀과 검사가 다시 어긋나지 않게, 규칙바꾼기록 27절)
    const root = getComputedStyle(document.documentElement), tok = (n: string) => parseFloat(root.getPropertyValue(n));
    const fsNames = new Set<string>();
    for (const sh of document.styleSheets) { let rs: CSSRuleList; try { rs = sh.cssRules; } catch { continue; } for (const r of rs) if (r instanceof CSSStyleRule && r.selectorText === ":root") for (const p of r.style) if (p.startsWith("--fs-")) fsNames.add(p); }
    const SIZES = new Set([...fsNames].map((n) => Math.round(tok(n) * 2) / 2).filter((v) => v > 0)), CTL = Math.round(tok("--ctl"));
    const probe = Object.assign(document.createElement("button"), { className: "btn sm", textContent: "가" }); document.body.append(probe);
    const SM = Math.round(probe.getBoundingClientRect().height); probe.remove();
    if (wide) {
    // .dg-page = 입시 진단 결과표 A4 인쇄 본(원본 인쇄 비율을 지키는 글자 크기라 6단계 검사에서 뺀다, 6-A)
    const inPrint = (el: Element) => !!el.closest(".paper, .rp-page, .mrp, .dg-page, .print, svg, .gatebox, .top");
    for (const el of document.querySelectorAll(".btn")) {
      if (!vis(el) || inPrint(el)) continue;
      const h = Math.round(el.getBoundingClientRect().height), want = el.closest(".wkp") ? 44 /* 휴대폰 주간 기록만(총괄 결정 12-31, 기준 글 3-6): 손가락으로 누름 */ : el.classList.contains("sm") ? SM : CTL;
      if (Math.abs(h - want) > 1) add("규격_높이", el, `${h}px`, nameOf(el));
    }
    for (const el of document.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=range]):not([type=color]),select")) {
      if (!vis(el) || inPrint(el) || el.closest("table")) continue;
      const h = Math.round(el.getBoundingClientRect().height);
      if (Math.abs(h - CTL) > 1) add("규격_높이", el, `${h}px`, nameOf(el));
    }
    for (const el of textEls) {
      if (!vis(el) || inPrint(el)) continue;
      const px = Math.round(parseFloat(getComputedStyle(el).fontSize) * 2) / 2;
      if (!SIZES.has(px)) add("규격_글자", el, `${px}px`, text(el));
    }
    }
    // 14. (6-2 ④) 금지 문구: 숫자+단계 · 옮기는 중 · 준비 중 · 옛 화면 이름(시험지 분석·칸 기록) · 브라우저 기본 파일 칸(Choose Files) ·
    //     개발 글자(ver · DB · null · undefined · NaN)는 화면 어디서나. ID · true · false 는 화면이 쓰는 글(단추·제목·표 머리·칸 이름·안내·칩·경로)과
    //     칸 속성(placeholder·title·aria-label)에서만 본다 — 사람이 넣은 자료(표 본문 칸)에 우연히 든 낱말은 보지 않는다(보강 8번, 화면_기준 2-3).
    //     인쇄 성적표 안은 원본 글자 대조라 뺀다. 예외 0건(STRICT).
    {
      const FORBID = /\d+\s?단계|옮기는 중|준비 중|시험지\s*분석|칸\s*기록|Choose Files?|No file chosen|\b(?:ver|DB|null|undefined|NaN)\b/;
      const FORBID_UI = /\b(?:ID|true|false)\b/;
      const UI = "button, a, [role=tab], h1, h2, h3, th, label, .lab, .note, .empty, .crumb, .chip, .cf-l";
      const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        const p = n.parentElement, t = (n.textContent ?? "").trim();
        if (!p || !t || !vis(p) || p.closest(".rp-page, .mrp, script, style, code, pre")) continue;
        const m = t.match(FORBID) ?? (p.closest(UI) && !p.closest("tbody td") ? t.match(FORBID_UI) : null);
        if (m) add("금지_문구", p, m[0], t);
      }
      for (const el of document.querySelectorAll("[placeholder],[title],[aria-label]")) {
        if (!vis(el) || el.closest(".rp-page, .mrp")) continue;
        for (const a of ["placeholder", "title", "aria-label"]) {
          // 표 본문 칸의 속성(title 툴팁 등)은 사람이 넣은 자료라 ID·true·false 를 보지 않는다(PR #102 검수 낮음 1)
          const v = el.getAttribute(a) ?? "", m = v.match(FORBID) ?? (el.closest("tbody td") ? null : v.match(FORBID_UI));
          if (m) add("금지_문구", el, `${a} ${m[0]}`, v);
        }
      }
    }
    // 15. (6-2 ④) 화면이 쓰는 글(단추·탭·제목·표 머리·안내·칸 이름)에 허용 밖 영어 낱말. 사람이 넣은 자료(표 본문·칸 값)는 보지 않는다.
    if (wide) {
      // 허용: 화면_기준 2-3 예외 + 반 약어(W1…) · 키 이름(Enter·Tab) · 파일·단위 이름(Excel·xlsx·MB) · AI · 면접 질문 번호(Q1·Q2…)
      const OK = /^(W\d*|Q\d+|W-HUB|Google|PDF|PNG|JPG|ZIP|CSV|KSA|S-Core|OK|PC|A|B|C|D|S|T|AI|Enter|Tab|Esc|Shift|xlsx|MB|KB)$/; // Excel·Microsoft 는 '엑셀'로(미리 훑기 ⑩)
      const ui = [...document.querySelectorAll("button, a.btn, a.item, [role=tab], h1, h2, h3, th, label, .lab, .note, .empty, .crumb, .chip, .cf-l, option")].filter((e) => vis(e) || e.tagName === "OPTION");
      for (const el of ui) {
        if (el.closest(".rp-page, .mrp, svg")) continue;
        const words = (text(el).match(/[A-Za-z][A-Za-z0-9_.-]*[A-Za-z0-9]|[A-Za-z]/g) ?? []).filter((w) => !OK.test(w));
        for (const w of words) add("영어_낱말", el, w, text(el));
      }
    }
    // 16. (3장 3번, 12-11 · 4-11 로 바뀜) 머리 규칙: 왼쪽 화면 목록이 있는 화면은 제목(h1) = 켜진 화면 이름, 경로 글 없음.
    //     한 건을 연 화면(왼쪽 맨 위 '목록으로' 줄 .s1)은 빼고 본다. 메뉴 전체 고르기 위 칸(.s1.mtop, screenNav)은 한 건 화면이 아니다. 예외 없이 0건(STRICT).
    {
      const on = document.querySelector(".side a.item.nav.on .tx");
      const h1 = document.querySelector(".head h1");
      if (on && h1 && !document.querySelector(".side .s1:not(.mtop)")) {
        if (text(h1) !== text(on)) add("머리_제목", h1, "h1 ≠ 켜진 화면", `${text(h1)} / ${text(on)}`);
        // 경로 글(화면_기준 3장 3번 · 4-11 로 바뀜, 총괄 결정 12-19 — 되풀이 B): 왼쪽 화면 목록이 있는 화면에는 경로 글을 두지 않는다(위 띠 · 왼쪽 목록이 자리를 알림)
        const crumb = document.querySelector(".head .crumb");
        if (crumb && vis(crumb)) add("머리_경로", h1, "왼쪽 목록이 있는 화면에 경로 글", text(crumb));
      }
    }
    // 17. (3장 3번·4장 4번, 미리 훑기 ⑦) 주 단추(.btn.pri)는 한 화면에 하나까지 — 열린 창(dialog) 안은 따로 본다. 예외 없이 0건(STRICT).
    {
      const pri = [...document.querySelectorAll(".btn.pri")].filter((b) => vis(b) && !b.closest("dialog"));
      if (pri.length > 1) add("주_단추_하나", pri[1], `${pri.length}개`, pri.map(text).join(" / "));
    }
    // 18. (4장 3번, 12-11 좁은 화면 표) 좁은 화면(500px 이하)에서 표 칸의 낱말이 가운데서 꺾이면 실패(송/도·가/상/중·이학생/12 등).
    //     표 칸 글자의 띄어쓰기 없는 낱말(8자 이하)이 두 줄 이상 · 날짜(2026-12-11…)가 든 글이 세 줄 이상. 예외 0건(STRICT).
    if (innerWidth <= 500) {
      const lines = (r: Range) => new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size;
      for (const td of document.querySelectorAll(".main table td, .main table th")) {
        if (!vis(td)) continue;
        const walk = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
          const s = n.data;
          if (!s.trim() || !n.parentElement || !vis(n.parentElement)) continue;
          const r = document.createRange();
          if (/\d{4}-\d{2}-\d{2}|\d{2}-\d{2} \(/.test(s)) {
            r.selectNodeContents(n);
            if (lines(r) >= 3) { add("표_꺾임", td, "날짜 세 줄", s.trim()); continue; }
          }
          for (const m of s.matchAll(/\S+/g)) {
            if (m[0].length < 2 || m[0].length > 8) continue;
            r.setStart(n, m.index!); r.setEnd(n, m.index! + m[0].length);
            if (lines(r) >= 2) add("표_꺾임", td, "낱말 꺾임", m[0]);
          }
        }
      }
    }
    // 18-2. (12-11 다시 검수) 화면 어디서든(표 밖 숫자 카드·안내 줄 포함, 모든 너비) 날짜 2026-12-12·12-12 가 가운데서 꺾이면 실패.
    //       날짜 뒤·요일 앞에서 줄이 나뉘는 것은 괜찮다. 전화번호 같은 숫자 줄은 앞뒤 숫자·하이픈으로 뺀다.
    {
      const lines = (r: Range) => new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size;
      const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode() as Text | null; n; n = tw.nextNode() as Text | null) {
        const p = n.parentElement;
        if (!p || !/\d{2}-\d{2}/.test(n.data) || !vis(p) || p.closest("script, style, option")) continue;
        for (const m of n.data.matchAll(/(?<![\d-])(?:\d{4}-\d{2}-\d{2}|\d{2}-\d{2})(?![\d-])/g)) {
          const r = document.createRange();
          r.setStart(n, m.index!); r.setEnd(n, m.index! + m[0].length);
          if (lines(r) >= 2) add("표_꺾임", p, "날짜 가운데 꺾임", m[0]);
        }
      }
    }
    // 19 ③. 표 상자를 오른쪽 끝까지 민 상태: 고정 첫 칸은 바탕이 불투명하고, 자기 상자 안에 있고, 자기 글자가 칸 밖으로 안 나가고, 그 위에 다른 칸이 그려지지 않아야 한다.
    //        그 상태로 ①·② 도 다시 잰 뒤 처음 자리로 돌린다. 예외 0건(STRICT).
    {
      const boxes = [...document.querySelectorAll(".main div")].filter((el) => el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX) && el.querySelector("table"));
      const was = boxes.map((b) => b.scrollLeft);
      for (const b of boxes) b.scrollLeft = b.scrollWidth;
      boxChecks("민 상태");
      for (const cell of document.querySelectorAll(".main table :is(td, th)")) {
        const cs = getComputedStyle(cell);
        if (cs.position !== "sticky" || cs.left === "auto" || !vis(cell)) continue;
        const c = cell.getBoundingClientRect();
        const bg = cs.backgroundColor;
        if (bg === "transparent" || /rgba\([^)]*,\s*0\)$/.test(bg)) add("표_겹침", cell, "고정 칸 바탕 투명");
        let box: Element | null = cell.parentElement;
        while (box && !/auto|scroll|hidden/.test(getComputedStyle(box).overflowX)) box = box.parentElement;
        const b = box?.getBoundingClientRect();
        if (b && (c.left < b.left - 1 || c.right > b.right + 1)) add("표_겹침", cell, "고정 칸이 상자 밖");
        if (cell.scrollWidth > cell.clientWidth + 1) add("표_겹침", cell, "고정 칸 글자가 칸 밖");
        // 본문(.content)이 위아래로 밀려 고정 칸이 그 상자 밖(머리 줄 뒤)으로 나간 것은 '가려짐'이 아니라 안 보이는 것 — 가운데 점이 그 상자 안에 보일 때만 잰다
        //   (표 상자 .tbox 처럼 옆으로만 미는 상자도 위아래가 auto 로 잡히므로 감싼 상자 모두를 본다)
        const cy = c.top + c.height / 2;
        let inView = true;
        for (let ys = cell.parentElement; ys && inView; ys = ys.parentElement) {
          if (!/auto|scroll|hidden/.test(getComputedStyle(ys).overflowY)) continue;
          const yr = ys.getBoundingClientRect();
          if (cy < yr.top || cy > yr.bottom) inView = false;
        }
        if (inView && c.bottom > 0 && c.top < innerHeight && c.width > 4 && c.height > 4) {
          const top = document.elementFromPoint(Math.min(c.left + c.width / 2, innerWidth - 1), Math.min(c.top + c.height / 2, innerHeight - 1));
          if (top && !cell.contains(top) && !top.contains(cell) && !top.closest("dialog, #toasts, .top, thead")) add("표_겹침", cell, "고정 칸 위에 다른 칸");
        }
      }
      boxes.forEach((b, i) => { b.scrollLeft = was[i]; });
    }
    // 20. (보강 7번 ①) 표_잘림: 표(또는 표를 담은 밀림 상자)가 밀어 볼 수 없는 가림 상자(overflow-x hidden|clip)에 잘리거나, 카드 모양 상자(.rs-card·section)
    //     오른쪽 밖으로 나가면 실패. 표_카드밖은 잘린 쪽을 '보이는 끝'으로 재므로 '잘려 안 보이는 표'는 여기서 잡는다. .tbox(overflow-x auto)처럼 밀어 볼 수 있으면 통과.
    //     인쇄 본(.rp-page·.mrp·.dg-page)·열린 창(dialog)은 뺀다.
    {
      const inner = (el: Element) => { const r = el.getBoundingClientRect(); return { l: r.left + el.clientLeft, r: r.left + el.clientLeft + el.clientWidth }; };
      for (const t of document.querySelectorAll(".main table")) {
        if (!vis(t) || t.closest(".rp-page, .mrp, .dg-page, dialog")) continue;
        const box = t.closest(".card, .rs-card, section, .content");
        if (!box) continue;
        let subj: Element = t, cut = "";
        for (let el = t.parentElement; el; el = el.parentElement) {
          const ox = getComputedStyle(el).overflowX, s = subj.getBoundingClientRect(), e = inner(el);
          if (/hidden|clip/.test(ox) && (s.right > e.r + 1 || s.left < e.l - 1)) { cut = subj === t ? "가림 상자에 잘림" : "밀림 상자가 잘림"; break; }
          if (/auto|scroll/.test(ox)) subj = el;
          if (el === box) break;
        }
        if (!cut && subj !== box && !box.matches(".card, .content") && subj.getBoundingClientRect().right > box.getBoundingClientRect().right + 1) cut = "상자 밖";
        if (cut) add("표_잘림", t, cut, `${Math.round(subj.getBoundingClientRect().width)}px`);
      }
    }
    // 21. (보강 7번 ②) 짧은글_꺾임: 모든 너비에서 ① 'YYYY학년도' ② 통째로 2~4자인 짧은 글(라벨·배지·센터명·표 머리 등) ③ 칩·조건 요약 안 낱말(2~8자)이 두 줄로 꺾이면 실패.
    //     ④ 좁은 화면(500px 이하)에서 18자 이하 머리 제목(.head h1 · .ch > h2/h3 · .rs-head h2 small)이 두 줄이면 실패. 말줄임(nowrap)은 한 줄이라 통과.
    //     ② 는 그 글이 자기 상자를 혼자 차지할 때만 본다(칩·표 칸·단추·flex 안 이름 등). 안내 문장 속 낱말(<u>·<code>·끼운 값)은 문장이 줄바꿈하는 것이라 뺀다.
    //     인쇄 본·그림(svg)·글 칸·선택지(option) 안은 뺀다.
    {
      // 줄 수: 조각의 윗변이 지금 줄 가운데보다 아래면 새 줄(같은 줄의 작은 글자 칩·꼬리말은 윗변이 조금 달라도 같은 줄)
      const lines = (r: Range) => {
        let n = 0, mid = -Infinity;
        for (const x of [...r.getClientRects()].filter((x) => x.width > 0).sort((a, b) => a.top - b.top)) if (x.top > mid) { n++; mid = x.top + x.height / 2; }
        return n;
      };
      const own = (n: Text, w: string) => {
        let el: Element | null = n.parentElement;
        if (el && /flex|grid/.test(getComputedStyle(el).display)) return true; // flex·grid 안 글은 그 자체가 상자 하나
        while (el && getComputedStyle(el).display === "inline") el = el.parentElement;
        return !!el && text(el) === w;
      };
      const SKIP = "script, style, option, textarea, svg, .rp-page, .mrp, .dg-page, .print";
      const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode() as Text | null; n; n = tw.nextNode() as Text | null) {
        const p = n.parentElement, s = n.data;
        if (!p || !s.trim() || p.closest(SKIP) || !vis(p)) continue;
        const r = document.createRange();
        for (const m of s.matchAll(/\d{4}학년도/g)) {
          r.setStart(n, m.index!); r.setEnd(n, m.index! + m[0].length);
          if (lines(r) >= 2) add("짧은글_꺾임", p, "학년도 꺾임", m[0]);
        }
        const m = s.match(/^\s*(\S{2,4})\s*$/);
        if (m && !/\d{4}학년도/.test(m[1]) && own(n, m[1])) {
          const at = s.indexOf(m[1]);
          r.setStart(n, at); r.setEnd(n, at + m[1].length);
          if (lines(r) >= 2) add("짧은글_꺾임", p, "짧은 글 두 줄", m[1]);
        } else if (p.closest(".chip, .cond-v, .badge")) {
          for (const w of s.matchAll(/\S+/g)) {
            if (w[0].length < 2 || w[0].length > 8) continue;
            r.setStart(n, w.index!); r.setEnd(n, w.index! + w[0].length);
            if (lines(r) >= 2) add("짧은글_꺾임", p, "칩 낱말 꺾임", w[0]);
          }
        }
      }
      if (innerWidth <= 500) {
        for (const h of document.querySelectorAll(".head h1, .ch > h2, .ch > h3, .rs-head h2 small")) {
          const t = text(h);
          if (!vis(h) || h.closest(SKIP) || t.length < 2 || t.length > 18) continue;
          const r = document.createRange();
          r.selectNodeContents(h);
          if (lines(r) >= 2) add("짧은글_꺾임", h, "머리 제목 두 줄", t);
        }
      }
    }
    // 22. (보강 7번 ③) 조건본문_중복: 조건 줄(.head .cond)에 있는 고르기(select · [role=group])와 이름이 같거나 선택지(3개 이상)가 80% 넘게 같은
    //     고르기가 본문(.content)에 또 있으면 실패. 저장용 입력(form · .fld · .edit)·표 안 칸·열린 창·학생/고칠/반영/과거 버전 고르기는 뺀다.
    {
      const cond = document.querySelector(".head .cond");
      if (cond) {
        const norm = (s: string) => s.replace(/\s+/g, "").replace(/[:：]$/, "");
        const opts = (el: Element) => (el.tagName === "SELECT" ? [...(el as HTMLSelectElement).options] : [...el.querySelectorAll("button, [role=radio], [role=tab]")]).map(text).filter(Boolean);
        const mine = [...cond.querySelectorAll("select, [role=group]")];
        const names = new Set(mine.map((e) => norm(nameOf(e))).filter(Boolean));
        const sets = mine.map(opts).filter((a) => a.length >= 3).map((a) => new Set(a));
        for (const el of document.querySelectorAll(".content select, .content [role=group]")) {
          if (!vis(el) || el.closest("dialog, table, form, .fld, .edit, .cond")) continue;
          const nm = norm(nameOf(el));
          if (/고칠|반영|과거버전|학생/.test(nm)) continue;
          const o = opts(el);
          const like = o.length >= 3 && sets.some((st) => o.filter((x) => st.has(x)).length / Math.max(o.length, st.size) >= 0.8);
          if (nm && names.has(nm)) add("조건본문_중복", el, `이름 ${nm}`, nm);
          else if (like) add("조건본문_중복", el, "선택지 같음", nm);
        }
      }
    }

    // 보고서용 글자 모음
    const uniq = (a: string[]) => [...new Set(a.filter(Boolean))];
    const pick = (sel: string, max = 60) => uniq([...document.querySelectorAll(sel)].filter(vis).map((e) => text(e).slice(0, max)));
    const body = (document.body.innerText || "");
    const ALLOW = /^(W|W-HUB|Google|PDF|PNG|ZIP|CSV|KSA|A|B|C|D|S|T|OK|PC)$/;
    const texts: Record<string, string[]> = {
      title: pick("h1"), tabs: pick(".tabs a"), side: pick(".side .grp, .side .lab, .side .item .tx"), buttons: pick("button, a.btn"),
      th: pick("th", 30), empty: pick(".empty, td.empty"), notes: pick(".note", 120), chips: pick(".chip"),
      placeholders: uniq([...document.querySelectorAll("[placeholder]")].filter(vis).map((e) => e.getAttribute("placeholder") ?? "")),
      english: uniq((body.match(/[A-Za-z][A-Za-z0-9_.-]*[A-Za-z0-9]|[A-Za-z]/g) ?? []).filter((w) => !ALLOW.test(w))),
    };
    return { findings: [...out.values()], texts };
  }, wide);
}
