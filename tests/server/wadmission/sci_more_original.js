// 옛 과학고 원본 — GitHub AI-aca/2027SCI master eb11e38 script.js(sha256 49d173674a40de357d4ebee19713fb89761c9a267cd1379541e02326d4131f95) 에서 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
//   L2367~L2373 + L2376~L2387 AI 도움받기 전 검사 · L4704~L4710 + L4713~L4724 체크리스트 전 검사. 만든 것: tests/server/wadmission/make_sci_more.mjs.
//   끼운 것: 감싸는 함수 머리(totalLimit 시작값·alert 대역)와 꼬리(return true)·export 뿐. 막히면 undefined, 통과하면 true.
// deno-lint-ignore-file
export function aiHelpGate(qData, rawVal, targetSchool, getCharCount) {
  let totalLimit = 0;
  const alert = () => {};
    if (qData) {
      if (qData.limit && !isNaN(parseInt(qData.limit))) {
        totalLimit = parseInt(qData.limit);
      } else if (qData.details && qData.details.length > 0) {
        totalLimit = qData.details.reduce((sum, d) => sum + (parseInt(d.limit) || 0), 0);
      }
    }
  const currentCount = getCharCount(rawVal, targetSchool);
  if (totalLimit > 0) {
    if (currentCount < (totalLimit * 0.6)) {
      alert('자소서 내용이 너무 짧거나 비어있습니다.');
      return;
    }
  } else {
    if (!rawVal || rawVal.length < 10) {
      alert('자소서 내용이 너무 짧거나 비어있습니다.');
      return;
    }
  }
  return true;
}

export function aiChecklistGate(qData, rawVal, targetSchool, getCharCount) {
  let totalLimit = 0;
  const alert = () => {};
    if (qData) {
      if (qData.limit && !isNaN(parseInt(qData.limit))) {
        totalLimit = parseInt(qData.limit);
      } else if (qData.details && qData.details.length > 0) {
        totalLimit = qData.details.reduce((sum, d) => sum + (parseInt(d.limit) || 0), 0);
      }
    }
  const currentCount = getCharCount(rawVal, targetSchool);
  if (totalLimit > 0) {
    if (currentCount < (totalLimit * 0.6)) {
      alert('자소서 내용이 너무 짧거나 비어있습니다.');
      return;
    }
  } else {
    if (!rawVal || rawVal === '') {
      alert('자소서 내용이 너무 짧거나 비어있습니다.');
      return;
    }
  }
  return true;
}
