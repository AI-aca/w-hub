# -*- coding: utf-8 -*-
# 원본 한글 시험지 작성기(파이썬, 원장님이 쓰시던 것 — 저장소에 넣지 않음)로 가상 시험지를 만들어 결과를 JSON 으로 적는다.
#   부르는 쪽: tools/hwpx_ref.mjs (원본 파일을 임시 폴더에 복사한 뒤 python -I -B 로 부름 — 원본 폴더에는 아무것도 쓰지 않음)
#   쓰는 법: python -I -B driver.py <원본을 복사한 폴더> <시험 자료 cases.json> <결과 json>
#   결과: 이름마다 {area: 본문 XML(첫 문항 번호부터 — 머리·꼬리말은 빼서 기관 이름이 들어가지 않음, 개체 번호는 N)} 또는 {scripts: [수식 변환 결과]}
#   원문(쪽) 꼴 시험은 원본 server.py 의 merge_pages · tidy_blocks 두 함수만 떼어 쓴다(서버를 켜지 않게 ast 로 그 함수 정의만 실행).
import ast
import base64
import io
import json
import re
import sys
import zipfile

ref, cases_path, out_path = sys.argv[1], sys.argv[2], sys.argv[3]
sys.path.insert(0, ref)
import hwpx_writer  # noqa: E402
import latex_hwp  # noqa: E402

with open(ref + "/server.py", encoding="utf-8") as f:
    tree = ast.parse(f.read())
ns = {}
for node in tree.body:
    if isinstance(node, ast.FunctionDef) and node.name in ("merge_pages", "tidy_blocks"):
        exec(compile(ast.Module(body=[node], type_ignores=[]), "server.py", "exec"), ns)

with open(cases_path, encoding="utf-8") as f:
    cases = json.load(f)


def area(doc):
    hwpx_writer._ID[0] = 1000000
    data = hwpx_writer.build_hwpx(doc)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        sec = z.read("Contents/section0.xml").decode("utf-8")
    i = sec.find('<hp:run charPrIDRef="11">')
    return re.sub(r' id="\d+"', ' id="N"', sec[i:] if i >= 0 else "")


def fig_block(b, png):
    box = b.get("box") or [0, 0, 100, 100]
    return {"type": "figure", "png": png, "w": int(box[3] - box[1]), "h": int(box[2] - box[0]), "dpi": 200, "name": "f.png"}


out = {"cases_sha": cases.get("sha", "")}
png = base64.b64decode(cases["png"])
for c in cases["cases"]:
    name = c["name"]
    if c["kind"] == "latex":
        out[name] = {"scripts": [latex_hwp.convert(x) for x in c["latex"]]}
        continue
    if c["kind"] == "doc":
        doc = json.loads(json.dumps(c["doc"]))
        for q in doc.get("questions") or []:
            q["blocks"] = [fig_block(b, png) if b.get("type") == "figure" else b for b in q.get("blocks") or []]
    else:  # transcript: 쪽 원문들 → merge_pages → tidy_blocks → 작성기 (원본 build_output 과 같은 차례)
        pages = [{"page": i + 1, "title": "", "questions": p["t"].get("questions") or []} for i, p in enumerate(c["pages"])]
        _title, qs = ns["merge_pages"](pages)
        doc = dict(c.get("doc") or {})
        doc["questions"] = [{"number": q["number"], "points": q["points"],
                             "blocks": [fig_block(b, png) if b.get("type") == "figure" else b for b in ns["tidy_blocks"](q["blocks"])]}
                            for q in qs]
    out[name] = {"area": area(doc)}

with open(out_path, "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, indent=1)
