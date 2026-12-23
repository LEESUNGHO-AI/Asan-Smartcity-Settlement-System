#!/usr/bin/env node
/**
 * 공개 대시보드용 집계 데이터 생성
 *
 * data/*.json(원장)에서 집계값만 뽑아 dashboard/data.json 을 만든다.
 * 원장에는 성명·생년월일·사업자등록번호·거래처별 금액이 들어 있으나,
 * 이 파일에는 **한 건도 나가지 않는다.** 공개 저장소로 배포되기 때문이다.
 *
 * 나가는 것 : 비목별 예산·집행·집행률, 재원별·기관별 집계, 검증 지적 건수, 진척
 * 안 나가는 것 : 개인 성명, 생년월일, 사업자등록번호, 거래처별 개별 금액, 증빙 상세
 *
 * 사용법: node scripts/publish-dashboard.js
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

const base = read('data/baseline.json');
const budget = read('data/budget.json').레코드;
const evidence = read('data/evidence.json').레코드;
const contracts = read('data/contracts.json').레코드;
const assets = read('data/assets.json').레코드;
const completion = read('data/completion.json').레코드;
const codes = read('codes/expense-categories.json');
const orgs = read('codes/organizations.json').코드;

// 검증 규칙 → 3축(준공·이관·정산) 분류
const 축of = (rule) => (['R-09', 'R-12', 'R-26'].includes(rule) ? '준공'
  : ['R-27', 'R-28'].includes(rule) ? '이관' : '정산');

// ── 검증 결과 ────────────────────────────────────────────
let 검증 = { 오류: 0, 경고: 0, 항목: [] };
try {
  // validate.js 는 오류가 있으면 종료코드 1을 낸다. 그것이 정상 동작이므로
  // 예외로 처리하지 않고 stdout 을 그대로 읽는다.
  let raw;
  try {
    raw = execSync('node scripts/validate.js --json', { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    raw = String(e.stdout || '');
  }
  const r = JSON.parse(raw.slice(raw.indexOf('{')));
  const 묶음 = {};
  for (const f of r.결과) {
    const key = f.rule.replace(/[a-z]$/, '');
    묶음[key] = 묶음[key] || { 규칙: key, 수준: f.level, 건수: 0, 근거: f.law, 요약: '' };
    묶음[key].건수++;
    if (f.level === 'ERROR') 묶음[key].수준 = 'ERROR';
  }
  const 설명 = {
    'R-01': '기준정보 미확정 — 정산보고서 산출 차단',
    'R-02': '인정되지 않는 지급방식',
    'R-03': '계약서 시스템 등록 15일 초과',
    'R-04': '조달 절차 미이행 또는 계약 미연결',
    'R-05': '증빙 결손',
    'R-06': '중요재산 미등재·보고 지연',
    'R-07': '재원별 집행비율 이탈',
    'R-08': '인건비 요건 위반',
    'R-09': '준공 필수문서 결손',
    'R-10': '설계변경 타당성검토 미이행',
    'R-11': '낙찰차액 반납 대상',
    'R-12': '집행률과 물리적 진도율 괴리',
    'R-13': 'ID 중복',
    'R-20': '선금 미정산',
    'R-21': '생년월일 마스킹 누락',
    'R-22': '예산 초과·비목 외 집행',
    'R-23': '환불·정정(음수 집행)',
    'R-26': '준공검사 실시·지적사항 조치 관리',
    'R-27': '준공 후 아산시 이관 미완료',
    'R-28': '이관 패키지 자산 누락',
    'R-29': '인수 단위사업 중요재산 취득보고 미완료',
    'R-30': 'BMS 사업비 ↔ 증빙 원장 대사 차이',
    'SCHEMA': '데이터 구조 위반',
  };
  검증 = {
    오류: r.오류, 경고: r.경고,
    항목: Object.values(묶음)
      .map((x) => ({ ...x, 요약: 설명[x.규칙] || '', 축: 축of(x.규칙) }))
      .sort((a, b) => (a.수준 === b.수준 ? b.건수 - a.건수 : a.수준 === 'ERROR' ? -1 : 1)),
  };
} catch (err) {
  console.error('검증 결과를 읽지 못했습니다:', err.message);
}

// ── 비목별 집계 ─────────────────────────────────────────
const 순서 = codes.비목.map((b) => b.코드);
const 집행 = {};
for (const e of evidence) {
  const k = `${e.비목코드}-${e.세목코드}`;
  집행[k] = (집행[k] || 0) + e.집행금액;
}
const 비목별 = [...budget]
  .sort((a, b) => (순서.indexOf(a.비목코드) - 순서.indexOf(b.비목코드)) || a.세목코드.localeCompare(b.세목코드))
  .map((b) => {
    const v = 집행[`${b.비목코드}-${b.세목코드}`] || 0;
    return {
      비목: b.보조비목, 비목코드: b.비목코드,
      세목: b.보조세목, 세목코드: b.세목코드,
      예산: b.예산집행계획, 집행: v, 잔액: b.예산집행계획 - v,
      집행률: b.예산집행계획 > 0 ? v / b.예산집행계획 : 0,
    };
  });

// ── 재원별 ─────────────────────────────────────────────
const 재원별 = {};
for (const e of evidence) 재원별[e.재원] = (재원별[e.재원] || 0) + e.집행금액;

// ── 기관별 (건수·금액만) ─────────────────────────────────
const 기관집계 = {};
for (const e of evidence) {
  const o = 기관집계[e.기관] = 기관집계[e.기관] || { 건수: 0, 금액: 0 };
  o.건수++; o.금액 += e.집행금액;
}
const 기관별 = orgs.map((o) => ({
  코드: o.코드, 명칭: o.명칭, 구분: o.구분,
  건수: (기관집계[o.코드] || {}).건수 || 0,
  금액: (기관집계[o.코드] || {}).금액 || 0,
})).filter((o) => o.건수 > 0 || o.코드 === 'JEIL');

// ── 증빙 상태 ───────────────────────────────────────────
const 상태별 = {};
for (const e of evidence) 상태별[e.검토상태] = (상태별[e.검토상태] || 0) + 1;

// ── 준공 ───────────────────────────────────────────────
// 수행사·계약기간은 사업 내용 정본(codes/project-content.json, PR 로 관리)을 우선한다.
// Notion 준공산출물 DB 의 수행사 칸은 비어 있거나 '(미정)'인 경우가 많다.
const 사업내용 = fs.existsSync(path.join(ROOT, 'codes/project-content.json'))
  ? (read('codes/project-content.json').단위공사 || {}) : {};
const 준공 = completion.map((c) => {
  const 필수 = c.문서.filter((d) => d.필수여부 !== false);
  const 확보 = 필수.filter((d) => ['제출완료', '확정'].includes(d.상태)).length;
  const k = 사업내용[c.준공ID] || {};
  const 수행사 = k.계약상대자 || c.수행사 || null;
  return { 준공ID: c.준공ID, 명칭: c.명칭, 유형: c.유형, 수행사, 상태: c.상태,
           계약금액: k.계약금액 ?? null, 계약만료: (k.계약기간 || {}).만료 || null,
           진도율: c.물리적진도율 ?? null, 진도출처: c.진도출처 || null, 문서확보: 확보, 문서필요: 필수.length };
});

// ── 준공 → 이관 → 정산 3축 (codes/lifecycle.json) ────────
const 있으면 = (p, k) => (fs.existsSync(path.join(ROOT, p)) ? read(p)[k] : null);
const lifecycle = 있으면('codes/lifecycle.json', '축') || [];
const inspection = 있으면('data/inspection.json', '레코드') || [];
const handover = 있으면('data/handover.json', '레코드') || [];
const 단계집계 = (축코드, recs) => {
  const 축 = lifecycle.find((x) => x.코드 === 축코드);
  if (!축) return [];
  return 축.단계.map((st) => {
    const c = { 코드: st.코드, 명칭: st.명칭, 완료: 0, 진행중: 0, 대상: 0 };
    for (const r of recs) {
      const d = (r.단계 || []).find((x) => x.코드 === st.코드);
      if (!d || d.상태 === '해당없음') continue;
      c.대상++;
      if (d.상태 === '완료') c.완료++;
      else if (d.상태 === '진행중') c.진행중++;
    }
    return c;
  });
};
const 자산수by단위 = {};
for (const a of assets) 자산수by단위[a.단위사업] = (자산수by단위[a.단위사업] || 0) + 1;
const 준공검사 = inspection.map((x) => ({
  검사ID: x.검사ID, 준공ID: x.준공ID, 대상명: x.대상명, 수행사: x.수행사 || null,
  검사기간: x.검사기간 || null, 준공계제출일: x.준공계제출일 || null,
  검사기관: (x.검사자 || {}).기관 || null,
  단계: (x.단계 || []).map((d) => ({ 코드: d.코드, 상태: d.상태, 일자: d.일자 || null })),
  설비: (x.대상설비 || []).length,
  판정완료: (x.대상설비 || []).filter((e) => e.판정).length,
  불합격: (x.대상설비 || []).filter((e) => e.판정 === 'U/A').length,
  지적: (x.지적사항 || []).length,
  지적미조치: (x.지적사항 || []).filter((f) => !['조치완료', '재검사합격'].includes(f.상태)).length,
  검토의견: x.계획서검토의견 || [],
  결과: (x.결과 || {}).판정 || null,
}));
const 이관 = handover.map((h) => ({
  이관ID: h.이관ID, 준공ID: h.준공ID, 단위사업: h.단위사업, 명칭: h.명칭, 상태: h.상태,
  인수기관: h.인수기관, 운영주체: h.운영주체 || null,
  단계완료: (h.단계 || []).filter((d) => d.상태 === '완료').length, 단계전체: (h.단계 || []).length,
  패키지: (h.패키지 || []).map((p) => ({ 구분: p.구분, 상태: p.상태 })),
  단위자산: 자산수by단위[h.단위사업] || 0,
  무상유지보수_년: (h.하자담보 || {}).무상유지보수_년 ?? null,
}));
const 확정증빙 = evidence.filter((e) => e.검토상태 === '확정').length;

// ── 사업비 정본: BMS (scripts/import-bms.js) ─────────────
const bmsExec = 있으면('data/bms-execution.json', '합계') ? read('data/bms-execution.json') : null;
const 증빙집행 = evidence.reduce((s, e) => s + (e.집행금액 || 0), 0);
const 사업비 = bmsExec ? {
  출처: 'BMS', 기준일시: bmsExec.BMS기준일시, 총사업비: bmsExec.총사업비,
  합계: bmsExec.합계, 재원: bmsExec.재원 || [], 비목별: bmsExec.비목별,
  주요항목: [...bmsExec.항목].sort((a, b) => b.예산 - a.예산).slice(0, 15)
    .map((i) => ({ 항목명: i.항목명, 비목: i.비목, 비목코드: i.비목코드, 예산: i.예산, 집행: i.집행, 집행률: i.집행률, 상태: i.상태 })),
  품질경고: bmsExec.항목.filter((i) => i.품질경고).length,
  증빙반영: { 집행: 증빙집행, 비율: bmsExec.합계.집행 ? 증빙집행 / bmsExec.합계.집행 : 0 },
} : null;
// ── 사업 프로필 · 공정 · 단위사업 종합 (디지털 OASIS) ─────────
const profile = fs.existsSync(path.join(ROOT, 'codes/project-profile.json')) ? read('codes/project-profile.json') : null;
const wbsP = fs.existsSync(path.join(ROOT, 'data/wbs-progress.json')) ? read('data/wbs-progress.json') : null;
const unitMap = fs.existsSync(path.join(ROOT, 'codes/bms-unit-map.json')) ? read('codes/bms-unit-map.json') : { 매핑: {}, 기본값: 'SP-PMO' };
const subprojects = read('codes/subprojects.json').코드;
const 단위비 = {};
for (const i of (bmsExec ? bmsExec.항목 : [])) {
  const k = unitMap.매핑[i.항목명] || unitMap.기본값;
  const u = (단위비[k] = 단위비[k] || { 예산: 0, 집행: 0 });
  u.예산 += i.예산; u.집행 += i.집행;
}
const 기관명 = Object.fromEntries(orgs.map((o) => [o.코드, o.명칭]));
const 단위사업 = subprojects.map((sp) => {
  const cps = completion.filter((c) => c.단위사업 === sp.코드);
  const hos = handover.filter((h) => h.단위사업 === sp.코드);
  const 검사 = inspection.filter((x) => x.단위사업 === sp.코드);
  const 비 = 단위비[sp.코드] || { 예산: 0, 집행: 0 };
  const 진행중검사 = 검사.map((x) => { const on = (x.단계 || []).find((d) => d.상태 !== '완료' && d.상태 !== '해당없음'); return on ? on.코드 : '완료'; });
  return {
    코드: sp.코드, 명칭: sp.명칭, 주관: 기관명[sp.주관] || sp.주관, 비고: sp.비고 || '',
    예산: 비.예산, 집행: 비.집행, 집행률: 비.예산 ? 비.집행 / 비.예산 : 0,
    공사: cps.length, 준공완료: cps.filter((c) => ['준공완료', '인계완료'].includes(c.상태)).length,
    진도: cps.length ? Math.round(cps.reduce((s, c) => s + (c.물리적진도율 || 0), 0) / cps.length) : null,
    // 준공검사 일정이 잡힌 건은 검사 종료일을, 아니면 계약 만료일(사업내용 정본), 그것도 없으면 Notion 비고의 준공예정
    준공예정: (검사.map((x) => (x.검사기간 || {}).종료).filter(Boolean).sort().pop())
      || cps.map((c) => ((사업내용[c.준공ID] || {}).계약기간 || {}).만료
        || ((c.비고 || '').match(/준공예정\s*(\d{4}-\d{2}-\d{2})/) || [])[1]).filter(Boolean).sort().pop() || null,
    검사단계: 진행중검사,
    인수완료: hos.filter((h) => h.상태 === '인수완료').length, 이관대상: hos.length,
    자산: 자산수by단위[sp.코드] || 0,
  };
});
const 배분 = profile && bmsExec ? profile.수행체계.map((o) => {
  const it = o.BMS항목 ? bmsExec.항목.find((i) => i.항목명 === o.BMS항목) : null;
  return { 코드: o.코드, 기관: o.기관, 역할: o.역할, 배분: it ? it.예산 : null, 집행: it ? it.집행 : null };
}) : null;
// 직접보조사업자(JEIL) 몫 = 총액 − 간접보조 배분 합계. 아산시는 배분 없음(보조사업자)
if (배분) {
  const 간접 = 배분.filter((o) => o.배분 != null);
  const j = 배분.find((o) => o.코드 === 'JEIL');
  if (j) { j.배분 = bmsExec.합계.예산 - 간접.reduce((s2, o) => s2 + o.배분, 0); j.집행 = bmsExec.합계.집행 - 간접.reduce((s2, o) => s2 + o.집행, 0); }
}
const 개요 = profile ? {
  사업명: profile.사업명, 브랜드: profile.브랜드, 부제: profile.부제, 비전: profile.비전,
  사업기간: profile.사업기간, 운영기간: profile.운영기간, 재원: profile.재원,
  수행체계: 배분 || profile.수행체계, 핵심시설: profile.핵심시설,
  공정: wbsP ? { 기준일시: wbsP.WBS기준일시, 전체: wbsP.전체, 대분류: wbsP.대분류 } : null,
} : null;

const 생애주기 = {
  축: lifecycle.map((x) => ({ 코드: x.코드, 명칭: x.명칭, 목적: x.목적 })),
  준공: {
    대상: completion.length,
    완료: completion.filter((c) => ['준공완료', '인계완료'].includes(c.상태)).length,
    검사기록: inspection.length,
    문서확보: completion.reduce((s, c) => s + c.문서.filter((d) => d.필수여부 !== false && ['제출완료', '확정'].includes(d.상태)).length, 0),
    문서필요: completion.reduce((s, c) => s + c.문서.filter((d) => d.필수여부 !== false).length, 0),
    단계: 단계집계('C', inspection),
  },
  이관: {
    대상: handover.length,
    인수완료: handover.filter((h) => h.상태 === '인수완료').length,
    운영주체지정: handover.filter((h) => h.운영주체).length,
    단계: 단계집계('H', handover),
  },
  정산: {
    집행률: 사업비 ? 사업비.합계.집행률 : null,
    증빙반영률: 사업비 ? 사업비.증빙반영.비율 : null,
    증빙: evidence.length, 확정: 확정증빙,
    중요재산: assets.length, 취득보고: assets.filter((a) => a.보고 && a.보고.취득보고일).length,
    기준정보미확정: (base.미확정사항 || []).filter((x) => x.상태 !== '회신완료').length,
  },
};

// ── 산출물 목록 ───────────────────────────────────────
// output/ 의 파일을 대시보드에서 바로 받을 수 있도록 목록을 만든다.
const 분류 = (n0) => { const n = n0.normalize('NFC'); return (
  n.startsWith('아산_정산_종합내역') ? '종합 내역 (엑셀)'
  : n.startsWith('[별지1호]') ? '법정서식 · 실적보고서'
  : n.startsWith('[별지2호]') ? '법정서식 · 정산보고서'
  : n.startsWith('[별지3호]') ? '법정서식 · 총괄명세서'
  : n.startsWith('[별지4호]') ? '법정서식 · 일자별 집행내역'
  : n.startsWith('중요재산현황') ? '법정서식 · 중요재산 현황'
  : n.startsWith('보조사업_집행결과') ? '집행결과 제출 양식(사업 자체 양식)'
  : n.startsWith('사업종결_추진현황') ? '사업 종결 추진현황(3축 종합)'
  : n.startsWith('준공검사_개별검사표') ? 'Ⅰ 준공 · 개별 검사표'
  : n.startsWith('준공검사_') ? 'Ⅰ 준공 · 검사 실시현황/결과보고'
  : n.startsWith('이관_총괄표') ? 'Ⅱ 이관 · 총괄표'
  : n.startsWith('이관_인계인수패키지') ? 'Ⅱ 이관 · 인계·인수 패키지'
  : n.startsWith('준공서류_확보현황') ? '준공서류 확보 현황'
  : n.startsWith('준공검사조서') ? '준공검사조서'
  : n.startsWith('검수조서') ? '검수조서'
  : n.startsWith('인계인수서') ? '시설물 인계·인수서'
  : '기타'); };
// 산출물 종류별 서식 근거 — 공식 서식(법령·지침 별지)인지, 사업 자체 양식인지 표시한다
const 서식근거 = {
  '법정서식 · 실적보고서': '공식 — 보조사업 정산보고서 작성지침 별지 제1호(보조금법 제27조)',
  '법정서식 · 정산보고서': '공식 — 작성지침 별지 제2호(ⓐ~ⓤ 반환액 산출)',
  '법정서식 · 총괄명세서': '공식 — 작성지침 별지 제3호 보조비목별 총괄명세서',
  '법정서식 · 일자별 집행내역': '공식 — 작성지침 별지 제4호 보조비목별 일자별 집행내역',
  '법정서식 · 중요재산 현황': '공식 — 국고보조금 운영관리지침 중요재산 현황(보조금법 제35조)',
  '집행결과 제출 양식(사업 자체 양식)': '국토부·협회 제출 양식(별첨4)',
  '준공검사조서': '지방계약법 제17조 준용 — 검사조서 표준 항목 + 사업 특기사항',
  '검수조서': '지방계약법 제17조 준용 — 납품 검수',
  '시설물 인계·인수서': '협약서 제5조①(아산시 귀속)·제14조②(운영 3년)',
  'Ⅰ 준공 · 개별 검사표': '준공검사 실시계획(KISCA 통 26-0189호) 4장',
  'Ⅰ 준공 · 검사 실시현황/결과보고': '준공검사 실시계획 기반 내부 보고',
  'Ⅱ 이관 · 총괄표': '내부 관리 — 이관 단계(H1~H7)',
  'Ⅱ 이관 · 인계·인수 패키지': '내부 관리 — 인계 패키지',
  '준공서류 확보 현황': '내부 관리 — 유형별 필수서류',
  '사업 종결 추진현황(3축 종합)': '내부 보고(경영진·아산시)',
  '종합 내역 (엑셀)': '내부 관리',
};
let 산출물 = [];
try {
  const dir = path.join(ROOT, 'output');
  산출물 = fs.readdirSync(dir)
    .filter((f) => /\.(docx?|xlsx|pdf)$/i.test(f) && !f.startsWith('~$'))
    .map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { 파일: f, 종류: 분류(f), 근거: 서식근거[분류(f)] || '', 크기: st.size, 생성: st.mtime.toISOString().slice(0, 10) };
    })
    .sort((a, b) => (a.종류 === b.종류 ? a.파일.localeCompare(b.파일) : a.종류.localeCompare(b.종류)));
} catch (e) { 산출물 = []; }

// ── D-day ──────────────────────────────────────────────
const 종료일 = base.사업.사업기간.종료일;
const dday = Math.ceil((new Date(종료일) - new Date()) / 86400000);

const 총예산 = 비목별.reduce((s, x) => s + x.예산, 0);
const 총집행 = 비목별.reduce((s, x) => s + x.집행, 0);

// 데이터 출처 집계 — 무엇이 자동이고 무엇이 수동인지
const 출처집계 = (list) => {
  const c = {};
  for (const r of list) { const o = (r.감사추적 || {}).출처 || '?'; c[o] = (c[o] || 0) + 1; }
  return c;
};
const 출처요약 = {
  정산증빙: 출처집계(evidence),
  계약: 출처집계(contracts),
  중요재산: 출처집계(assets),
  준공: 출처집계(completion),
};

const out = {
  생성일시: new Date().toISOString(),
  사업: {
    사업명: base.사업.사업명,
    세부사업명: base.사업.세부사업명,
    기간: { 개시: base.사업.사업기간.개시일, 종료: 종료일, 확정: base.사업.사업기간.confirmed },
    총사업비: base.사업.총사업비.금액,
    총사업비확정: base.사업.총사업비.confirmed,
    dday,
  },
  집행: { 예산: 총예산, 집행: 총집행, 잔액: 총예산 - 총집행, 집행률: 총예산 > 0 ? 총집행 / 총예산 : 0 },
  비목별, 재원별, 기관별,
  증빙: { 총건수: evidence.length, 상태별 },
  계약: { 건수: contracts.length, 계약금액: contracts.reduce((s, c) => s + (c.계약금액 || 0), 0), 낙찰차액: contracts.reduce((s, c) => s + (c.낙찰차액 || 0), 0) },
  자산: {
    건수: assets.length,
    취득가액: assets.reduce((s, a) => s + (a.취득가액 || 0), 0),
    미보고: assets.filter((a) => !a.보고 || !a.보고.취득보고일).length,
    유형별: (() => {
      const m = {};
      for (const a of assets) {
        const k = /무형자산/.test(a.비고 || '') ? '무형자산(SW)' : '기계·장비';
        m[k] = m[k] || { 건수: 0, 금액: 0 };
        m[k].건수++; m[k].금액 += a.취득가액 || 0;
      }
      return m;
    })(),
    상위: [...assets].sort((a, b) => (b.취득가액 || 0) - (a.취득가액 || 0)).slice(0, 12)
      .map((a) => ({ 재산명: a.재산명, 구분: /무형자산/.test(a.비고 || '') ? '무형자산' : '기계·장비',
        취득가액: a.취득가액, 취득일: a.취득일, 처분제한: (a.처분제한 || {}).기간_년, 보고: !!(a.보고 && a.보고.취득보고일) })),
  },
  준공,
  개요,
  단위사업,
  사업비,
  생애주기,
  준공검사,
  이관,
  산출물,
  출처요약,
  검증,
  미확정사항: (base.미확정사항 || []).map((x) => ({ 항목: x.항목, 확인처: x.확인처, 중요도: x.중요도, 상태: x.상태, 질의번호: x.질의번호 || null })),
};

// 개인정보 유출 방어 — 집계 데이터에 금지 키가 섞이면 즉시 중단한다
const 금지 = ['생년월일', '사업자등록번호', '지급처', '성명', '참여율'];
const 직렬 = JSON.stringify(out);
for (const k of 금지) {
  if (직렬.indexOf(`"${k}"`) >= 0) {
    console.error(`중단: 집계 데이터에 「${k}」가 포함되어 있습니다. 공개 배포할 수 없습니다.`);
    process.exit(1);
  }
}

fs.mkdirSync(path.join(ROOT, 'dashboard'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'dashboard/data.json'), 직렬.length > 0 ? JSON.stringify(out, null, 2) + '\n' : '');

console.log('dashboard/data.json 생성 완료');
console.log(`  비목 ${비목별.length}개 · 증빙 ${evidence.length}건 · 검증 오류 ${검증.오류} 경고 ${검증.경고}`);
console.log(`  집행률 ${(out.집행.집행률 * 100).toFixed(1)}% (${총집행.toLocaleString('ko-KR')} / ${총예산.toLocaleString('ko-KR')})`);
if (사업비) console.log(`  사업비(BMS) 집행률 ${(사업비.합계.집행률 * 100).toFixed(1)}% · 증빙 반영 ${(사업비.증빙반영.비율 * 100).toFixed(1)}%`);
console.log('  개인정보 검사 통과 — 성명·생년월일·사업자등록번호 미포함');
