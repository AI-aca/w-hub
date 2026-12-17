// 원본 옛 온라인 진단 계산 함수 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
// 출처: 옛 온라인 진단 저장소 master 9b987ec script.js (git blob 47fc16145bae06a94ff5042f6f15718f9544ab12, 실제 사이트와 같음 — 66번 3절)
//   L4870~L4873 normalizeGrade · L4894~L4954 recalculateStudentReportShifts · L4972~L4977 getClassesForGrade · L4981~L4995 getSettingClassTotals ·
//   L4997~L5059 recommendClassByScore · L5062~L5097 computeClassAvg · L6363~L6390 getLowestClassAvg · L8333~L8342 _pctLabel · L15474~L15518 getRealClassAvgMap ·
//   감싸는 함수 안: L7537~L7561 제출 때 만점(submitExam) · L7865~L7870 + L7874~L7914 채점 1단계(runAIGradeAndVerify) · L7978~L7984 집계 ·
//   L8362 · L8367~L8368 · L8370~L8377 총점 백분위·성취 단계(generateOverallComment) · L8467~L8469 영역 백분위.
// 줄은 tests/server/wdiag/make_calc_original.mjs 가 원본에서 그대로 복사한다. 끼운 것은 아래 표시한 대역(stub)·감싸는 함수·export 뿐.
// deno-lint-ignore-file
// ---- 대역(원본 화면 밖의 것): 화면 전역 값(window·globalConfig)과 성적표 학급 고르기 칸(document) ----
export const window = { cachedStudentRecords: [], cachedClassAvgSettings: null };
export const globalConfig = { classes: [] };
export const DOC = { value: "" };
const document = { getElementById: () => (DOC.value === null ? null : { value: DOC.value }) };
// ---- 원본 줄 ----
function normalizeGrade(grade) {
    if (!grade) return '';
    return String(grade).replace(/학년/g, '').replace(/\s+/g, '').trim();
}
function recalculateStudentReportShifts(record, averages) {
    if (!record || !averages) return;

    // 화면 드롭다운에 선택된 유효 학급명이 있으면 우선 채용, 없으면 학생 DB 등록학급 채용
    const clsEl = document.getElementById('report-student-class');
    let studentClass = (clsEl && clsEl.value && clsEl.value !== '__RECOMMEND__') ? clsEl.value : '';
    if (!studentClass) {
        studentClass = record.studentClass || record['등록학급'] || '';
    }
    const studentGrade = record.grade || record['학년'] || '';
    
    // shifts 초기화
    averages.shifts = { listening: 0, vocab: 0, reading: 0, grammar: 0, writing: 0, total: 0 };

    // 실제 DB 평균 복원 계산
    const allRecords = window.cachedStudentRecords || [];
    const validRecs = allRecords.filter(r => {
        const v = r['총점'] ?? r.totalScore;
        return v !== undefined && v !== '' && v !== null;
    });
    const cnt = validRecs.length || 1;
    const avgOf = (koKey, enKey) =>
        validRecs.reduce((sum, r) => sum + parseFloat(r[koKey] || r[enKey] || 0), 0) / cnt;

    const originalAverages = {
        grammar: avgOf('Grammar_점수', 'grammarScore'),
        writing: avgOf('Writing_점수', 'writingScore'),
        reading: avgOf('Reading_점수', 'readingScore'),
        listening: avgOf('Listening_점수', 'listeningScore'),
        vocab: avgOf('Vocabulary_점수', 'vocabScore'),
        total: avgOf('총점', 'totalScore')
    };

    if (studentClass && studentGrade && window.cachedClassAvgSettings) {
        const setting = window.cachedClassAvgSettings.find(s => 
            normalizeGrade(s.grade) === normalizeGrade(studentGrade) && 
            String(s.className).trim() === String(studentClass).trim()
        );
        if (setting) {
            // [Fix] 편차 계산 시 전체 평균(originalAverages) 대신 학급의 진짜 실제 평균(classRealAvg)을 빼도록 수정합니다.
            const realAvgMap = getRealClassAvgMap(studentGrade, allRecords);
            const classRealAvg = (realAvgMap && realAvgMap[studentClass]) ? realAvgMap[studentClass] : null;

            const getShift = (settingVal, classAvgVal, originalAvgVal) => {
                const manualVal = parseFloat(settingVal || 0);
                const realClassVal = (classAvgVal !== null && classAvgVal !== undefined) ? parseFloat(classAvgVal) : parseFloat(originalAvgVal || 0);
                return manualVal - realClassVal;
            };

            averages.shifts.total = getShift(setting.total, classRealAvg?.total, originalAverages.total);
            averages.shifts.grammar = getShift(setting.grammar, classRealAvg?.grammar, originalAverages.grammar);
            averages.shifts.writing = getShift(setting.writing, classRealAvg?.writing, originalAverages.writing);
            averages.shifts.reading = getShift(setting.reading, classRealAvg?.reading, originalAverages.reading);
            averages.shifts.listening = getShift(setting.listening, classRealAvg?.listening, originalAverages.listening);
            averages.shifts.vocab = getShift(setting.vocab, classRealAvg?.vocab, originalAverages.vocab);

            // [Fix] 전체 평균은 아무 영향이 없어야 하므로, averages 객체의 전체 평균 점수 자체를 수동 값으로 덮어쓰는 코드는 완전히 제거합니다.
            console.log("✏️ [공통 헬퍼] averages 수동 설정에 따른 학급 편차(shifts) 계산 완료:", averages.shifts);
        }
    }
}
function getClassesForGrade(grade) {
    if (!grade || !globalConfig.classes) return [];
    return (globalConfig.classes)
        .filter(c => typeof c === 'object' && normalizeGrade(c.grade) === normalizeGrade(grade))
        .map(c => c.name);
}
function getSettingClassTotals(grade) {
    const settings = window.cachedClassAvgSettings;
    if (!grade || !Array.isArray(settings)) return [];
    return (getClassesForGrade(grade) || [])
        .filter(cls => !String(cls).includes('미달'))
        .map(cls => {
            const s = settings.find(x =>
                normalizeGrade(x.grade) === normalizeGrade(grade) &&
                String(x.className).trim() === String(cls).trim()
            );
            const t = s ? parseFloat(s.total) : NaN;
            return (t > 0) ? { cls, total: t } : null;
        })
        .filter(Boolean);
}
function recommendClassByScore(totalScore, grade) {
    if (totalScore == null || isNaN(totalScore)) return null;
    // [2027 기준표] 등록 학급 + 설정 Total 기준 추천 (설정이 없는 학년은 아래 기존 방식 유지)
    const settingCands = getSettingClassTotals(grade);
    if (settingCands.length) {
        let sBest = null, sBestDiff = Infinity, sMin = Infinity, sLowest = null;
        settingCands.forEach(({ cls, total }) => {
            const diff = Math.abs(totalScore - total);
            if (diff < sBestDiff) { sBestDiff = diff; sBest = cls; }
            if (total < sMin) { sMin = total; sLowest = cls; }
        });
        if (totalScore < sMin * 0.7) {
            const gradeClasses = getClassesForGrade(grade) || [];
            return gradeClasses.find(function (c) { return c.includes('미달'); }) || sLowest || sBest;
        }
        return sBest;
    }
    const records = window.cachedStudentRecords || [];
    // 미달반 제외한 실제 학급만 필터링
    const gradeRecs = records.filter(r => {
        const rGrade = r['학년'] || r.grade || '';
        const rClass = r.studentClass || r['등록학급'] || '';
        return normalizeGrade(rGrade) === normalizeGrade(grade) && rClass && !rClass.includes('미달');
    });
    if (!gradeRecs.length) {
        // 실제 학급 데이터 없음 → 미달반 직접 반환
        const gradeClasses = getClassesForGrade(grade) || [];
        return gradeClasses.find(function (c) { return c.includes('미달'); }) || null;
    }
    const classMap = {};
    gradeRecs.forEach(r => {
        const cls = r.studentClass || r['등록학급'];
        const total = parseFloat(r['완스코어'] || r['총점'] || r.totalScore || r.score || 0);
        if (!classMap[cls]) classMap[cls] = { sum: 0, cnt: 0 };
        classMap[cls].sum += total;
        classMap[cls].cnt++;
    });
    let bestClass = null, bestDiff = Infinity, minAvg = Infinity, lowestClass = null;
    Object.entries(classMap).forEach(([cls, data]) => {
        let avg = data.sum / data.cnt; // 기본값: 실제 평균
        
        // [New] 수동 평균 설정 캐시가 존재할 경우, 설정된 총합 평균(total)을 우선 잣대로 채택
        if (window.cachedClassAvgSettings && Array.isArray(window.cachedClassAvgSettings)) {
            const setting = window.cachedClassAvgSettings.find(s => 
                normalizeGrade(s.grade) === normalizeGrade(grade) && 
                String(s.className).trim() === String(cls).trim()
            );
            if (setting && setting.total !== undefined && setting.total !== null && setting.total !== '') {
                avg = parseFloat(setting.total || 0);
            }
        }
        
        const diff = Math.abs(totalScore - avg);
        if (diff < bestDiff) { bestDiff = diff; bestClass = cls; }
        if (avg < minAvg) { minAvg = avg; lowestClass = cls; }
    });
    // 미달반 제외 최저반 평균의 70% 미만 → 미달반 직접 반환
    if (minAvg < Infinity && totalScore < minAvg * 0.7) {
        const gradeClasses = getClassesForGrade(grade) || [];
        return gradeClasses.find(function (c) { return c.includes('미달'); }) || lowestClass || bestClass;
    }
    return bestClass;
}
function computeClassAvg(className, grade, secMap) {
    if (!className || !grade) return null;

    // [New] 구글 드라이브(ClassAverageConfig)에서 불러온 마스터 학급 평균 설정 캐시가 존재하면 우선 적용!
    if (window.cachedClassAvgSettings && Array.isArray(window.cachedClassAvgSettings)) {
        const setting = window.cachedClassAvgSettings.find(s => 
            normalizeGrade(s.grade) === normalizeGrade(grade) && 
            String(s.className).trim() === String(className).trim()
        );
        if (setting) {
            return {
                '총점': parseFloat(setting.total || 0),
                'Grammar_점수': parseFloat(setting.grammar || 0),
                'Writing_점수': parseFloat(setting.writing || 0),
                'Reading_점수': parseFloat(setting.reading || 0),
                'Listening_점수': parseFloat(setting.listening || 0),
                'Vocabulary_점수': parseFloat(setting.vocab || 0)
            };
        }
    }

    const records = (window.cachedStudentRecords || []).filter(r => {
        const rGrade = r['학년'] || r.grade || '';
        const rClass = r.studentClass || r['등록학급'] || '';
        return normalizeGrade(rGrade) === normalizeGrade(grade) && rClass === className;
    });
    if (!records.length) return null;
    const avg = {};
    const totals = records.map(r => parseFloat(r['총점'] || r['완스코어'] || r.totalScore || r.total || 0)).filter(v => !isNaN(v) && v > 0);
    if (totals.length) avg['총점'] = totals.reduce((s, v) => s + v, 0) / totals.length;
    if (secMap) Object.keys(secMap).forEach(sec => {
        const vals = records.map(r => parseFloat(r[sec + '_점수'] || r[secMap[sec]] || 0)).filter(v => !isNaN(v) && v >= 0);
        if (vals.length) avg[sec + '_점수'] = vals.reduce((s, v) => s + v, 0) / vals.length;
    });
    return avg;
}
function getLowestClassAvg(grade, secMap) {
    // [2027 기준표] 등록 학급 + 설정 Total 기준 최저반 (설정이 없는 학년은 아래 기존 방식 유지)
    const settingCands = getSettingClassTotals(grade);
    if (settingCands.length) {
        const lowest = settingCands.reduce((a, b) => (b.total < a.total ? b : a));
        return computeClassAvg(lowest.cls, grade, secMap);
    }
    const records = (window.cachedStudentRecords || []).filter(function (r) {
        const rGrade = r['학년'] || r.grade || '';
        const rClass = r['등록학급'] || r.studentClass || '';
        return normalizeGrade(rGrade) === normalizeGrade(grade) && rClass && !rClass.includes('미달');
    });
    if (!records.length) return null;
    const classMap = {};
    records.forEach(function (r) {
        const cls = r['등록학급'] || r.studentClass || '';
        const total = parseFloat(r['총점'] || r.totalScore || 0) || 0;
        if (!classMap[cls]) classMap[cls] = { sum: 0, cnt: 0 };
        classMap[cls].sum += total;
        classMap[cls].cnt++;
    });
    let lowestCls = null, lowestAvg = Infinity;
    Object.entries(classMap).forEach(function ([cls, data]) {
        const avg = data.sum / data.cnt;
        if (avg < lowestAvg) { lowestAvg = avg; lowestCls = cls; }
    });
    return lowestCls ? computeClassAvg(lowestCls, grade, secMap) : null;
}
function _pctLabel(pct, prefix = '전체') {
    const p = parseFloat(pct);
    if (p <= 10) return `${prefix} 최상위권`;
    if (p <= 20) return `${prefix} 상위권`;
    if (p <= 35) return `${prefix} 중상위권`;
    if (p <= 55) return `${prefix} 중위권`;
    if (p <= 70) return `${prefix} 중하위권`;
    if (p <= 85) return `${prefix} 하위권`;
    return `${prefix} 최하위권`;
}
function getRealClassAvgMap(grade, records) {
    const classes = getClassesForGrade(grade) || [];
    const avgMap = {};

    const secMap = {
        grammar: ['Grammar_점수', '문법_점수', 'grammarScore', 'Grammar'],
        writing: ['Writing_점수', '작문_점수', 'writingScore', 'Writing'],
        reading: ['Reading_점수', '독해_점수', 'readingScore', 'Reading'],
        listening: ['Listening_점수', '듣기_점수', 'listeningScore', 'Listening'],
        vocab: ['Vocabulary_점수', '어휘_점수', 'vocabScore', 'Vocab', 'Vocabulary'],
        total: ['총점', 'totalScore', 'Total']
    };

    const getVal = (rec, key) => {
        const keys = secMap[key];
        for (const k of keys) {
            if (rec[k] !== undefined && rec[k] !== "") return parseFloat(rec[k]) || 0;
        }
        return 0;
    };

    classes.forEach(className => {
        const classRecords = records.filter(r => {
            const rGrade = r['학년'] || r.grade || '';
            const rClass = r.studentClass || r['등록학급'] || '';
            return normalizeGrade(rGrade) === normalizeGrade(grade) && String(rClass).trim() === String(className).trim();
        });

        if (classRecords.length > 0) {
            const cnt = classRecords.length;
            avgMap[className] = {
                listening: classRecords.reduce((s, r) => s + getVal(r, 'listening'), 0) / cnt,
                vocab: classRecords.reduce((s, r) => s + getVal(r, 'vocab'), 0) / cnt,
                reading: classRecords.reduce((s, r) => s + getVal(r, 'reading'), 0) / cnt,
                grammar: classRecords.reduce((s, r) => s + getVal(r, 'grammar'), 0) / cnt,
                writing: classRecords.reduce((s, r) => s + getVal(r, 'writing'), 0) / cnt,
                total: classRecords.reduce((s, r) => s + getVal(r, 'total'), 0) / cnt
            };
        } else {
            avgMap[className] = { listening: 0, vocab: 0, reading: 0, grammar: 0, writing: 0, total: 0 };
        }
    });

    return avgMap;
}
// ---- 감싸는 함수: 제출 때 만점(submitExam L7537~L7561, 매개변수 이름은 원본 전역 이름 그대로) ----
export function origSubmit(globalConfig, examSession) {
        const rawQuestions = globalConfig.questions.filter(q => String(q.catId) === String(examSession.categoryId)).sort((a, b) => (parseInt(a.no) || 0) - (parseInt(b.no) || 0)); // [Fix] 제출 시 문항번호 오름차순 정렬 통일
        let maxScore = 0;
        const sections = { 'Grammar': { max: 0 }, 'Writing': { max: 0 }, 'Reading': { max: 0 }, 'Listening': { max: 0 }, 'Vocabulary': { max: 0 } };
        const difficulties = { '최상': { max: 0 }, '상': { max: 0 }, '중': { max: 0 }, '하': { max: 0 }, '기초': { max: 0 } };

        const questionScores = rawQuestions.map(q => {
            const maxQ = parseInt(q.score) || 0;
            const sec = q.section || 'Reading';
            const diff = q.difficulty || '중';
            maxScore += maxQ;
            if (sections[sec]) sections[sec].max += maxQ;
            if (difficulties[diff]) difficulties[diff].max += maxQ;
            return {
                no: q.no,
                id: q.id,
                type: q.type,
                section: sec,
                difficulty: diff,
                studentAnswer: examSession.answers[q.id] || "",
                correctAnswer: q.answer || "",
                score: null,
                maxScore: maxQ,
                _graded: false
            };
        });
  return { maxScore, sections, difficulties, questionScores };
}
// ---- 감싸는 함수: 채점 1단계(L7865~L7870 · L7874~L7914) ----
export function origGrade(questionScores) {
        const sections = { 'Grammar': { s: 0, m: 0 }, 'Writing': { s: 0, m: 0 }, 'Reading': { s: 0, m: 0 }, 'Listening': { s: 0, m: 0 }, 'Vocabulary': { s: 0, m: 0 } };
        const difficulties = { '최상': { s: 0, m: 0 }, '상': { s: 0, m: 0 }, '중': { s: 0, m: 0 }, '하': { s: 0, m: 0 }, '기초': { s: 0, m: 0 } };
        const normalize = s => s.toLowerCase().replace(/[\s,.\-_'"!?;:()`\u2013\u2014\u2018\u2019\u201C\u201D]/g, '').trim();
        // 고유명사 영↔한 음역 매핑 테이블
        const PN_MAP = { 'tom': '__PN1__', '톰': '__PN1__', 'jack': '__PN2__', '잭': '__PN2__', 'patrick': '__PN3__', '페트릭': '__PN3__', '패트릭': '__PN3__', 'clinton': '__PN4__', '클린턴': '__PN4__', 'mallet': '__PN5__', '말레': '__PN5__', 'sophia': '__PN6__', '소피아': '__PN6__', 'emma': '__PN7__', '엠마': '__PN7__' };
        const normPN = s => { let ns = normalize(s); Object.entries(PN_MAP).forEach(([k, v]) => { ns = ns.split(k).join(v); }); return ns; };
        const aiNeeded = [];
        questionScores.forEach(q => {
            const maxQ = q.maxScore || 0;
            const ans = q.studentAnswer || '';
            const correct = String(q.correctAnswer || '').trim();
            if (q.type === '객관형') {
                const norm = s => String(s || '').split(',').map(a => a.trim()).filter(Boolean).sort().join(',');
                q.correct = norm(ans) === norm(correct);
                q.score = q.correct ? maxQ : 0; q._graded = true;
            } else {
                if (!ans.trim()) { q.score = 0; q.correct = false; q._graded = true; }
                else if (correct) {
                    // 정답 후보 확장: "(지켜)보다" → ["지켜보다", "보다"] 두 버전 모두 정답
                    const expandBracket = raw => {
                        const variants = [raw];
                        // 괄호 제거, 내용 유지: "(지켜)보다" → "지켜보다"
                        const withContent = raw.replace(/\(([^)]+)\)/g, '$1').replace(/\s+/g, ' ').trim();
                        // 괄호+내용 제거: "(지켜)보다" → "보다"
                        const withoutContent = raw.replace(/\([^)]+\)/g, '').replace(/\s+/g, ' ').trim();
                        if (withContent !== raw && withContent) variants.push(withContent);
                        if (withoutContent !== raw && withoutContent) variants.push(withoutContent);
                        return variants;
                    };
                    // 정답 후보 배열 (쉼표 구분 + 괄호 확장)
                    const acc = [];
                    correct.split(',').forEach(a => {
                        expandBracket(a.trim()).forEach(v => { const nv = normalize(v); if (nv) acc.push(nv); });
                    });
                    const ns = normalize(ans);
                    // 1) 일반 비교
                    q.correct = acc.some(a => a && ns.includes(a)) || acc.includes(ns);
                    // 2) 고유명사 매핑 후 비교 — Patrick=페트릭, Tom=톰, Jack=잭 등
                    if (!q.correct) {
                        const nsPN = normPN(ans);
                        const accPN = correct.split(',').flatMap(a => expandBracket(a.trim()).map(v => normPN(v))).filter(Boolean);
                        q.correct = accPN.some(a => a && nsPN.includes(a)) || accPN.includes(nsPN);
                    }
                    if (q.correct) { q.score = maxQ; q._graded = true; } else { aiNeeded.push(q); }
                } else { aiNeeded.push(q); } // correctAnswer 없음 → AI 채점 대상 (모범답안으로 판단)
            }
        });
  return { questionScores, aiNeeded };
}
// ---- 감싸는 함수: 집계(L7865~L7866 · L7978~L7984) ----
export function origSum(questionScores) {
        const sections = { 'Grammar': { s: 0, m: 0 }, 'Writing': { s: 0, m: 0 }, 'Reading': { s: 0, m: 0 }, 'Listening': { s: 0, m: 0 }, 'Vocabulary': { s: 0, m: 0 } };
        const difficulties = { '최상': { s: 0, m: 0 }, '상': { s: 0, m: 0 }, '중': { s: 0, m: 0 }, '하': { s: 0, m: 0 }, '기초': { s: 0, m: 0 } };
        let total = 0, max = 0;
        questionScores.forEach(q => {
            const s = q.score || 0, m = q.maxScore || 0, sec = q.section || 'Reading', diff = q.difficulty || '중';
            total += s; max += m;
            if (sections[sec]) { sections[sec].s += s; sections[sec].m += m; }
            if (difficulties[diff]) { difficulties[diff].s += s; difficulties[diff].m += m; }
        });
  return { sections, difficulties, total, max };
}
// ---- 감싸는 함수: 총점 백분위·성취 단계(L8362 · L8367~L8368 · L8370~L8377) ----
export function origTotalPct(_allRecordsOA, totalScore) {
    const _allTotalScores = _allRecordsOA.map(r => parseFloat(r['총점'] || r.totalScore || 0)).filter(v => !isNaN(v) && v > 0);
    const _oaAbove = _allTotalScores.filter(s => s > totalScore).length;
    const oaUpperPercentile = _allTotalScores.length > 0 ? Math.min(100, Math.round((_oaAbove / _allTotalScores.length) * 100) + 1) : 50;
    let totalLevel;
    if (oaUpperPercentile <= 10) totalLevel = '매우 우수';
    else if (oaUpperPercentile <= 20) totalLevel = '우수';
    else if (oaUpperPercentile <= 35) totalLevel = '다소 우수';
    else if (oaUpperPercentile <= 55) totalLevel = '일반 또는 평범';
    else if (oaUpperPercentile <= 70) totalLevel = '다소 부족';
    else if (oaUpperPercentile <= 85) totalLevel = '부족';
    else totalLevel = '많이 부족';
  return { pct: oaUpperPercentile, level: totalLevel };
}
// ---- 감싸는 함수: 영역 백분위(L8467~L8469) ----
export function origSecPct(record, _allRecs, s, secMap) {
        const sScore = parseFloat(record[s + '_점수'] || record[secMap[s]] || 0);
        const allScores = _allRecs.map(r => parseFloat(r[s + '_점수'] || r[secMap[s]] || 0)).filter(v => !isNaN(v) && v > 0);
        const pct = allScores.length > 0 ? Math.min(100, Math.round((allScores.filter(v => v > sScore).length / allScores.length) * 100) + 1) : 50;
  return pct;
}
export { normalizeGrade, recalculateStudentReportShifts, getClassesForGrade, getSettingClassTotals, recommendClassByScore, computeClassAvg, getLowestClassAvg, _pctLabel, getRealClassAvgMap };
