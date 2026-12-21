#!/usr/bin/env node
/**
 * 준공서류 생성기 — 단위공사별 준공검사조서 · 검수조서 · 시설물 인계·인수서 + 준공서류 확보 현황
 *
 * 빈 양식이 아니라 사업 실제 내용으로 채운다. 읽는 자료:
 *   codes/project-content.json   단위공사별 과업 개요·구축 내용·검사 착안점·인계 특기·확인필요 (사업 내용 정본)
 *   data/completion.json         준공대장(필수서류 상태·공정)        data/contracts.json   계약대장
 *   data/inspection.json         준공검사 실시대장(일정·검사자·지적)  data/handover.json    이관대장(인계 패키지)
 *   data/assets.json             취득자산(품목·규격·가액)            data/bms-execution.json BMS 사업비(예산·집행)
 *   data/source-register.json    Slack #준공서류 채널 원본 접수대장
 *
 * 공개 저장소이므로 성명·사업자등록번호는 넣지 않는다.
 *
 * 사용법:
 *   node scripts/generate-completion.js                     현황표만
 *   node scripts/generate-completion.js --id CP-2026-0005   해당 건의 조서·검수·인계 서류
 *   node scripts/generate-completion.js --all               전체
 */
const fs = require('fs');
const path = require('path');
const K = require('./lib/docx-kit');
const { p, title, h2, table, kv, 서명란, pageBreak, kdate, AlignmentType } = K;

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const ONLY = arg('--id', null);
const ALL = argv.includes('--all');

const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const has = (f) => fs.existsSync(path.join(ROOT, f));
const base = read('data/baseline.json');
const comp = read('data/completion.json').레코드;
const contracts = read('data/contracts.json').레코드;
const docsets = read('codes/completion-documents.json').유형별필수문서;
const assets = read('data/assets.json').레코드;
const content = read('codes/project-content.json');
const plan = has('codes/plan-items.json') ? read('codes/plan-items.json') : { 단위공사: {} };
const ins = has('data/inspection.json') ? read('data/inspection.json').레코드 : [];
const ho = has('data/handover.json') ? read('data/handover.json').레코드 : [];
const bms = has('data/bms-execution.json') ? read('data/bms-execution.json') : null;
const src = has('data/source-register.json') ? read('data/source-register.json').레코드 : [];
const life = read('codes/lifecycle.json').축;
const subs = read('codes/subprojects.json').코드;
const subName = (c) => (subs.find((s) => s.코드 === c) || {}).명칭 || c;
const 단계명 = (code) => { for (const a of life) { const s = a.단계.find((x) => x.코드 === code); if (s) return s.명칭; } return code; };

const 오늘 = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // KST
const 머리 = '아산시 강소형 스마트시티 조성사업(디지털 OASIS)';
const won = (n) => (n || 0).toLocaleString('ko-KR');
const 억 = (n) => (n / 1e8).toFixed(2) + '억원';
const 확보 = (s) => ['제출완료', '확정'].includes(s);
const 미기재 = '원본 확인 후 기재';
const 공통 = content.공통;

const 자산by단위 = {};
for (const a of assets) (자산by단위[a.단위사업] = 자산by단위[a.단위사업] || []).push(a);
const 원본by = (cp) => src.filter((s) => s.준공ID === cp);

// 같은 단위사업에 준공건이 여럿이면 자산은 첫 건(대표)에만 붙인다 — 중복 계상 방지
const 대표 = {};
for (const x of comp) if (!대표[x.단위사업]) 대표[x.단위사업] = x.준공ID;
const 자산of = (x) => {
  const own = assets.filter((a) => a.계약ID && a.계약ID === x.계약ID);
  if (own.length) return own;
  return 대표[x.단위사업] === x.준공ID ? (자산by단위[x.단위사업] || []) : [];
};

function bmsOf(c) {
  if (!bms || !c || !c.BMS항목 || !c.BMS항목.length) return null;
  const rows = c.BMS항목.map((n) => bms.항목.find((i) => i.항목명 === n)).filter(Boolean);
  if (!rows.length) return null;
  const 예산 = rows.reduce((s, i) => s + i.예산, 0);
  const 집행 = rows.reduce((s, i) => s + i.집행, 0);
  return { rows, 예산, 집행, 률: 예산 ? 집행 / 예산 : 0 };
}

function 계약정보(x) {
  const c = content.단위공사[x.준공ID] || {};
  const ct = contracts.find((k) => k.계약ID === x.계약ID) || {};
  const 기간 = c.계약기간 || {};
  const 착수 = 기간.착수 || ct.계약일 || null;
  const 만료 = 기간.만료 || ct.준공예정일 || null;
  const 금액 = ct.계약금액 || c.계약금액 || null;
  return {
    c, ct,
    상대자: c.계약상대자 || x.수행사 || (ct.계약상대자 || {}).상호 || 미기재,
    번호: c.계약번호 || x.계약ID || 미기재,
    금액: 금액 ? won(금액) + '원' + (c.계약금액비고 ? `\n(${c.계약금액비고})` : '') : 미기재,
    기간: `${착수 ? kdate(착수) : '(착수일 ' + 미기재 + ')'} ~ ${만료 ? kdate(만료) : '(' + 미기재 + ')'}`,
  };
}

function 표지(제목, x) {
  return [
    p(머리, { align: AlignmentType.CENTER, size: 22, color: '2E5496', bold: true }),
    title(제목),
    p(`${x.준공ID}  ·  ${subName(x.단위사업)}  ·  작성일 ${kdate(오늘)}`, { align: AlignmentType.CENTER, size: 18, color: '595959', after: 200 }),
  ];
}

function 개요블록(x, info) {
  const b = bmsOf(info.c);
  const out = [kv([
    ['사 업 명', 공통.사업명],
    ['사업기관', 공통.사업기관],
    ['보조사업자', 공통.직접보조사업자 + ' (간접보조사업자 · 상위보조사업자 아산시)'],
    ['단위사업', subName(x.단위사업) + ` (${x.단위사업})`],
    ['공사·용역명', x.명칭],
    ['계약상대자', info.상대자],
    ['계약번호', info.번호],
    ['계약금액', info.금액],
    ['계약기간', info.기간],
    ['위　　치', info.c.위치 || 미기재],
    ['사 업 비', b ? `BMS 예산 ${won(b.예산)}원 / 집행 ${won(b.집행)}원 (${(b.률 * 100).toFixed(1)}%)` : 'BMS 대응 항목 없음 — 상위 단위사업 사업비에 포함'],
    ['공　　정', `${x.물리적진도율 ?? 0}% (${x.진도출처 || '준공대장'})`],
  ], 18)];
  if (info.c.개요) out.push(p(info.c.개요, { size: 19, before: 120, left: 200 }));
  return out;
}

function 구축내용표(c) {
  if (!c.구축내용 || !c.구축내용.length) return [p('구축 내용이 정리되지 않았습니다(codes/project-content.json).', { color: 'C00000', left: 200 })];
  return [table(['No', '구　분', '세부 내용', '수량'],
    c.구축내용.map((k, i) => [{ t: i + 1, align: 'c' }, k.항목, k.세부, { t: k.수량, align: 'c' }]),
    [7, 25, 52, 16])];
}

function 서류현황표(x) {
  const 원본 = 원본by(x.준공ID);
  return table(['No', '서　류', '원장 상태', 'Slack 원본', '비고'],
    x.문서.filter((d) => d.필수여부 !== false).map((d, i) => {
      const hit = 원본.filter((s) => s.문서명 === d.문서명);
      return [
        { t: i + 1, align: 'c' }, d.문서명,
        { t: d.상태, align: 'c', color: 확보(d.상태) ? '1A6B3C' : 'C00000', bold: !확보(d.상태) },
        { t: hit.length ? `접수 ${hit.length}건` : '-', align: 'c', color: hit.length ? '2E5496' : '888888' },
        hit.length ? hit.map((s) => s.파일명).join('\n') : (d.보완사유 || ''),
      ];
    }), [7, 28, 14, 14, 37]);
}

function 자산표(list, 최대) {
  const 정렬 = [...list].sort((a, b) => (b.취득가액 || 0) - (a.취득가액 || 0));
  const 보일 = 최대 ? 정렬.slice(0, 최대) : 정렬;
  const 합 = list.reduce((s, a) => s + (a.취득가액 || 0), 0);
  const rows = 보일.map((a, i) => [
    { t: i + 1, align: 'c' }, a.재산명, a.규격 || '', { t: a.수량 || 1, align: 'c' },
    { t: won(a.취득가액), align: 'r' }, a.설치장소 || '', { t: '□', align: 'c' },
  ]);
  if (최대 && 정렬.length > 최대) rows.push([{ t: `외 ${정렬.length - 최대}건 — 검수조서 전체 목록 참조`, span: 7, align: 'c', color: '595959' }]);
  rows.push([{ t: `계 ${list.length}건`, span: 4, align: 'c', bold: true, fill: 'F2F2F2' },
    { t: won(합), align: 'r', bold: true, fill: 'F2F2F2' }, { t: '', span: 2, fill: 'F2F2F2' }]);
  return table(['No', '품　명', '규격·모델', '수량', '취득가액(원)', '설치장소', '확인'], rows, [6, 23, 21, 7, 17, 18, 8]);
}

function bms표(b) {
  return table(['BMS 세부항목', '예산(원)', '집행(원)', '집행률'],
    [...b.rows.map((i) => [i.항목명, { t: won(i.예산), align: 'r' }, { t: won(i.집행), align: 'r' }, { t: (i.집행률 * 100).toFixed(1) + '%', align: 'c' }]),
      [{ t: '계', align: 'c', bold: true, fill: 'F2F2F2' }, { t: won(b.예산), align: 'r', bold: true, fill: 'F2F2F2' },
        { t: won(b.집행), align: 'r', bold: true, fill: 'F2F2F2' }, { t: (b.률 * 100).toFixed(1) + '%', align: 'c', bold: true, fill: 'F2F2F2' }]],
    [46, 20, 20, 14]);
}

function 종합의견(x, info, 검사) {
  const req = x.문서.filter((d) => d.필수여부 !== false);
  const got = req.filter((d) => 확보(d.상태)).length;
  const 원본수 = 원본by(x.준공ID).length;
  const 진도 = x.물리적진도율 ?? 0;
  const 문장 = [];
  문장.push(`○ 공정은 ${진도}%이며, 필수 준공서류 ${req.length}종 중 ${got}종이 확보되었다` + (원본수 ? `(Slack #준공서류 채널 원본 ${원본수}건 접수).` : '.'));
  if (x.상태 === '준공완료') 문장.push('○ 준공대장상 준공완료 상태이다. 결손 서류가 있으면 정산 검증(R-09)에서 지적되므로 보완한다.');
  else if (진도 < 100) 문장.push(`○ 공정 미완료(${진도}%)로 현시점에서는 준공검사 요건을 충족하지 못한다. 잔여 공정 완료와 준공계 제출 후 검사를 실시한다.`);
  if (got < req.length) 문장.push(`○ 미확보 서류(${req.filter((d) => !확보(d.상태)).map((d) => d.문서명).join(', ')})는 준공검사 전까지 계약상대자로부터 제출받는다.`);
  if (검사) 문장.push(`○ 준공검사는 ${kdate(검사.검사기간.시작)}~${kdate(검사.검사기간.종료)} ${검사.검사자.기관}(${검사.검사자.자격})이 실시한다. 보완·재검사는 사업기간(${kdate(base.사업.사업기간.종료일)}) 내 완료를 원칙으로 한다.`);
  if ((info.c.확인필요 || []).length) 문장.push(`○ 원본 확인 필요: ${info.c.확인필요.join('; ')}.`);
  return 문장;
}

// ── 검사조서 본문(지방계약 검사조서 기재사항) — 1쪽 서식 ─────────
function 검사조서본문(종류, x, info, 검사) {
  const ct = info.ct || {};
  const 기간 = (info.c.계약기간 || {});
  const 검사일 = 검사 ? `${kdate(검사.검사기간.시작)} ~ ${kdate(검사.검사기간.종료)}` : '        .     .     .';
  const 대상 = 종류 === '검수' ? '납품(설치)' : '준공(완료)';
  const out = [kv([
    ['계 약 건 명', x.명칭],
    ['계 약 번 호', info.번호],
    ['계약상대자', info.상대자],
    ['계 약 금 액', info.금액],
    ['계 약 일 자', ct.계약일 ? kdate(ct.계약일) : (기간.착수 ? kdate(기간.착수) : 미기재)],
    [`${대상} 기한`, 기간.만료 ? kdate(기간.만료) : 미기재],
    [`${대상} 일자`, 검사 && 검사.준공계제출일 ? kdate(검사.준공계제출일) + ' (준공계 접수)' : '        .     .     .  (준공계 접수일)'],
    [`${종류 === '검수' ? '검수' : '검사'} 일자`, 검사일],
    [`${종류 === '검수' ? '검수' : '검사'} 장소`, info.c.위치 || 미기재],
    [`${종류 === '검수' ? '검수' : '검사'} 결과`, '□ 합격(적합)      □ 불합격(부적합)      □ 조건부 합격(보완 후 재검사)'],
    ['실시계획 근거', ((plan.단위공사[x.준공ID] || {}).실시계획) || '-'],
  ], 20)];
  const 문 = 종류 === '검수'
    ? '위 계약건의 납품 물품·성과물에 대하여 계약서, 규격서(과업지시서), 기술협상 결과서 및 그 밖의 관계서류에 따라 수량·규격·성능을 검수한 결과 위와 같이 판정합니다.'
    : '위 계약건에 대하여 계약서, 설계서(과업지시서), 기술협상 결과서, 승인 실시계획서 및 그 밖의 관계서류에 따라 준공검사를 실시한 결과 위와 같이 판정합니다.';
  out.push(p(문, { before: 240, size: 20, left: 100 }));
  out.push(p('※ 판정 근거와 세부 결과는 붙임「검사 세부내역」에 따른다. 불합격 시 보완 지시일과 재검사 일자를 지적사항란에 기재한다.', { size: 16, color: '595959', before: 60 }));
  return out;
}

// ── 실시계획 대비 이행 확인 (승인 실시계획서 산출내역) ───────────
function 실시계획대비(x, b) {
  const pl = plan.단위공사[x.준공ID];
  if (!pl) return [p('승인 실시계획서 산출내역이 연결되지 않았습니다(codes/plan-items.json).', { left: 200, color: 'C00000' })];
  const 금 = (v) => (v === null || v === undefined ? '-' : Number(v).toLocaleString('ko-KR'));
  const out = [p(`근거: ${pl.실시계획}  (단위: 백만원, VAT 별도)`, { size: 17, color: '2E5496', after: 60 })];
  const rows = pl.항목.map((k, i) => [{ t: i + 1, align: 'c' }, k.항목 + (k.비고 ? `\n(${k.비고})` : ''), { t: k.수량 || '-', align: 'c' }, { t: 금(k.금액), align: 'r' }, '', { t: '이행 □\n변경 □\n미이행 □', align: 'c', size: 15 }]);
  rows.push([{ t: '계획 합계', span: 3, align: 'c', bold: true, fill: 'F2F2F2' }, { t: 금(pl.계획금액), align: 'r', bold: true, fill: 'F2F2F2' },
    { t: b ? `BMS 예산 ${(b.예산 / 1e6).toLocaleString('ko-KR')}\n집행 ${(b.집행 / 1e6).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}` : '', align: 'c', fill: 'F2F2F2', size: 15 }, { t: '', fill: 'F2F2F2' }]);
  out.push(table(['No', '실시계획 항목', '계획 수량', '계획 금액', '계약·납품 실적\n(수량·규격)', '판정'], rows, [6, 38, 12, 11, 20, 13]));
  if (pl.주의) out.push(p('※ ' + pl.주의, { size: 16, color: 'C00000', before: 60 }));
  out.push(p('□ 실시계획상 산출물', { bold: true, before: 140 }));
  pl.산출물.forEach((t) => out.push(p('○ ' + t + '   □ 제출', { left: 200, size: 18 })));
  if ((pl.성과지표 || []).length) {
    out.push(p('□ 관련 성과지표(실시계획 Ⅱ.1.2)', { bold: true, before: 120 }));
    pl.성과지표.forEach((t) => out.push(p('○ ' + t, { left: 200, size: 18 })));
  }
  if (pl.유지보수) out.push(p('□ 운영기간 유지보수: ' + pl.유지보수, { size: 18, before: 120 }));
  out.push(p('※ 계획 대비 수량·규격이 변경된 항목은 실시계획 변경 승인 또는 설계변경 근거를 확인자료로 첨부한다(보조금법 제22조 용도 외 사용 금지).', { size: 16, color: '595959', before: 60 }));
  return out;
}

// ══════════════════════════════════════════════════════════
// 단위공사별 서류
// ══════════════════════════════════════════════════════════
function 단위서류(x) {
  const info = 계약정보(x);
  const c = info.c;
  const 검사 = ins.find((i) => i.준공ID === x.준공ID);
  const 이관 = ho.find((h) => h.준공ID === x.준공ID);
  const 자산 = 자산of(x);
  const b = bmsOf(c);
  const 검사항목 = [
    ...(content.유형별검사항목.공통 || []),
    ...(content.유형별검사항목[x.유형] || []),
    ...(c.특기검사 || []).map((k) => ({ ...k, 구분: '특기·' + k.구분 })),
  ];
  const files = [];
  const 꼬리 = `${x.준공ID} ${x.명칭}`;

  // ── 준공검사조서 ──
  {
    const d = [...표지('준 공 검 사 조 서', x)];
    d.push(...검사조서본문('준공', x, info, 검사));
    d.push(p('        .     .     .', { align: AlignmentType.CENTER, before: 200, after: 200, size: 21 }));
    d.push(서명란([공통.서명.검사자, 공통.서명.감리, 공통.서명.입회자, 공통.서명.확인]));
    d.push(pageBreak(), p('붙임', { bold: true, size: 22 }), p('준공검사 세부내역', { align: AlignmentType.CENTER, bold: true, size: 26, after: 160 }));
    d.push(h2('1. 사업 개요'), ...개요블록(x, info));
    d.push(h2('2. 과업 범위 및 구축 내용'), ...구축내용표(c));
    d.push(h2('3. 실시계획 대비 이행 확인'), ...실시계획대비(x, b));
    d.push(h2('3-1. 검사 근거'));
    공통.검사근거.forEach((g) => d.push(p('○ ' + g, { left: 200, size: 19 })));
    d.push(h2('4. 검사 실시 개요'));
    d.push(kv([
      ['검사기간', 검사 ? `${kdate(검사.검사기간.시작)} ~ ${kdate(검사.검사기간.종료)}` : '준공계 접수 후 기재'],
      ['검 사 자', 검사 ? `${검사.검사자.기관} (${검사.검사자.자격})` : '감리원 또는 PMO 지정 검사자'],
      ['입　　회', 검사 ? 검사.입회.join(', ') : '아산시 스마트도시팀, 제일엔지니어링 PMO, 계약상대자 현장대리인'],
      ['준 공 계', 검사 && 검사.준공계제출일 ? kdate(검사.준공계제출일) : '미제출'],
      ['검사 계획', 검사 && 검사.계획보고 ? `${검사.계획보고.문서번호 || ''} ${검사.계획보고.비고 || ''}`.trim() : '-'],
    ], 18));
    if (검사 && 검사.일정) {
      d.push(p('□ 검사 일정', { bold: true, before: 160 }));
      d.push(table(['차수', '일자', '내　용'], 검사.일정.map((s) => [{ t: s.차수, align: 'c' }, { t: kdate(s.일자), align: 'c' }, s.내용]), [10, 18, 72]));
    }
    d.push(h2('5. 검사 항목 및 결과'));
    d.push(table(['No', '구분', '검사 항목', '판정 기준', '확인 자료', '판정'],
      검사항목.map((k, i) => [{ t: i + 1, align: 'c' }, { t: k.구분, align: 'c' }, k.항목, k.기준, k.확인자료, { t: '적합 □\n부적합 □', align: 'c' }]),
      [5, 12, 17, 35, 20, 11]));
    if (검사) d.push(p(`※ 설비별 세부 판정은 「준공검사 개별검사표(${검사.검사ID})」에 따른다.`, { size: 17, color: '2E5496', before: 60 }));
    d.push(h2('6. 준공서류 제출 현황'), 서류현황표(x));
    d.push(h2('7. 주요 장비·자산'));
    d.push(자산.length ? 자산표(자산, 10) : p('자산관리 시스템에 연결된 취득자산이 없습니다. 장비 취득 건이면 자산 등록 후 다시 생성됩니다.', { left: 200, color: '595959' }));
    d.push(h2('8. 사업비 집행 현황 (BMS)'));
    d.push(b ? bms표(b) : p('BMS에 이 공사에 대응하는 세부항목이 없습니다.', { left: 200, color: '595959' }));
    d.push(h2('9. 지적사항 및 조치'));
    const 지적 = [
      ...((검사 && 검사.지적사항) || []).map((j) => [`[${j.대상ID}] ${j.내용}` + (j.근거 ? ` (근거: ${j.근거})` : ''), (j.조치 || '') + (j.기한 ? `\n기한 ${kdate(j.기한)}` : ''), j.상태 || '']),
      ...((검사 && 검사.계획서검토의견) || []).map((j) => ['(검사계획 검토) ' + j, '검사 전 보완', '']),
    ];
    d.push(table(['No', '지적 사항', '조치 내용', '조치 상태'],
      (지적.length ? 지적 : [['', '', ''], ['', '', ''], ['', '', '']]).map((r2, i) => [{ t: i + 1, align: 'c' }, r2[0], r2[1], { t: r2[2], align: 'c' }]),
      [6, 52, 28, 14]));
    d.push(h2('10. 종합 의견'));
    종합의견(x, info, 검사).forEach((s) => d.push(p(s, { left: 200, size: 19 })));
    d.push(p('※ 위 의견은 원장 기준 자동 작성 초안이며 검사자가 검사 결과로 확정한다.', { size: 16, color: '888888', before: 60 }));
    files.push(K.build(ROOT, d, `준공검사조서_${x.준공ID}.docx`, 꼬리));
  }

  // ── 검수조서 ──
  {
    const d = [...표지('검 수 조 서', x)];
    d.push(...검사조서본문('검수', x, info, 검사));
    d.push(p('        .     .     .', { align: AlignmentType.CENTER, before: 200, after: 200, size: 21 }));
    d.push(서명란(['검수자\n(㈜제일엔지니어링 PMO)', 공통.서명.입회자, 공통.서명.확인]));
    d.push(pageBreak(), p('붙임', { bold: true, size: 22 }), p('검수 세부내역', { align: AlignmentType.CENTER, bold: true, size: 26, after: 160 }));
    d.push(h2('1. 과업 구성'), ...구축내용표(c));
    d.push(h2('1-1. 실시계획 대비 수량·규격 확인'), ...실시계획대비(x, b));
    d.push(h2('2. 납품 물품 검수'));
    if (자산.length) {
      d.push(자산표(자산));
      d.push(p(`※ 자산관리 시스템 연동 — ${x.단위사업} 취득자산 ${자산.length}건. 모델명·S/N을 실물과 대조하고 '확인'란에 표시한다.`, { size: 16, color: '2E5496', before: 60 }));
    } else d.push(p('자산관리 시스템에 등록된 납품 물품이 없습니다. 납품확인서 기준으로 검수 후 자산 등록합니다.', { left: 200, color: '595959' }));
    if (x.유형 === 'SW·플랫폼' || x.유형 === '용역·연구') {
      d.push(h2('3. 성과물(산출물) 검수'));
      const 산출 = (docsets[x.유형] || []).filter((n) => n !== '검수조서');
      d.push(table(['No', '산출물', '제출 형태', '확인'],
        산출.map((n, i) => [{ t: i + 1, align: 'c' }, n, { t: '문서 1부 + 전자파일', align: 'c' }, { t: '□', align: 'c' }]), [7, 53, 25, 15]));
    }
    d.push(h2((x.유형 === 'SW·플랫폼' || x.유형 === '용역·연구') ? '4. 검수 확인 항목' : '3. 검수 확인 항목'));
    d.push(table(['구분', '확인 항목', '기　준', '확인'],
      (content.유형별검사항목[x.유형] || content.유형별검사항목.공통).map((k) => [{ t: k.구분, align: 'c' }, k.항목, k.기준, { t: '□', align: 'c' }]),
      [13, 20, 55, 12]));
    d.push(p('※ ' + 공통.중요재산, { size: 17, color: 'C00000', before: 100 }));
    files.push(K.build(ROOT, d, `검수조서_${x.준공ID}.docx`, 꼬리));
  }

  // ── 시설물 인계·인수서 ──
  {
    const d = [...표지('시설물 인계 · 인수서', x)];
    d.push(h2('1. 인계 개요'));
    d.push(kv([
      ['공사·용역명', x.명칭],
      ['인 계 자', (이관 && 이관.인계기관) || 공통.직접보조사업자],
      ['인 수 자', (이관 && 이관.인수기관) || 공통.인수기관],
      ['시공·납품', info.상대자],
      ['운영주체', (이관 && 이관.운영주체) || '운영 세부협약으로 확정'],
      ['운영기간', `${kdate(공통.운영기간.개시)} ~ ${kdate(공통.운영기간.종료)} (${공통.운영기간.근거})`],
      ['소유권', '협약서 제5조①에 따라 아산시 귀속'],
    ], 18));
    if (c.인계특기) d.push(p('○ ' + c.인계특기, { left: 200, size: 19, before: 100 }));
    d.push(h2('2. 인계 대상 시설'), ...구축내용표(c));
    if (이관 && 이관.패키지) {
      d.push(h2('3. 인계 패키지'));
      d.push(table(['구분', '인계 내용', '수량', '상태', '인수확인'],
        이관.패키지.map((k) => [{ t: k.구분, align: 'c' }, k.내용, { t: k.수량 ?? '-', align: 'c' }, { t: k.상태, align: 'c' }, { t: '□', align: 'c' }]),
        [15, 50, 9, 12, 14]));
      d.push(p('※ 관리자 계정·비밀번호는 봉인 봉투로 전달하고, 원장에는 전달 여부만 기록한다.', { size: 16, color: '595959', before: 60 }));
    }
    d.push(h2('4. 인계 장비·자산'));
    d.push(자산.length ? 자산표(자산) : p('인계할 취득자산이 자산관리 시스템에 없습니다.', { left: 200, color: '595959' }));
    d.push(h2('5. 인계 문서'), 서류현황표(x));
    d.push(h2('6. 하자담보 및 유지보수'));
    const 하자 = (이관 && 이관.하자담보) || {};
    d.push(kv([
      ['하자담보기간', 하자.기간_개월 ? 하자.기간_개월 + '개월' : (info.ct.보증 && info.ct.보증.하자담보기간_개월 ? info.ct.보증.하자담보기간_개월 + '개월' : '계약서 기준 기재')],
      ['무상 유지보수', 하자.무상유지보수_년 ? `준공 후 ${하자.무상유지보수_년}년` : '계약서 기준 기재'],
      ['하자보수보증', '□ 증권  □ 현금  □ 면제'],
      ['장애 연락체계', '계약상대자 유지보수 담당 → PMO → 아산시 스마트도시팀'],
    ], 18));
    if (이관 && 이관.단계) {
      d.push(h2('7. 이관 절차 이행 현황'));
      d.push(table(['단계', '내　용', '상태', '일자'],
        이관.단계.map((s) => [{ t: s.코드, align: 'c' }, 단계명(s.코드), { t: s.상태, align: 'c' }, { t: s.일자 ? kdate(s.일자) : '', align: 'c' }]),
        [10, 55, 15, 20]));
    }
    d.push(h2('8. 재산 귀속 및 사후관리'));
    const 귀속 = 공통.재산귀속 || [];
    귀속.forEach((t) => d.push(p('○ ' + t, { left: 200, size: 19 })));
    const pl = plan.단위공사[x.준공ID];
    if (pl && pl.유지보수) d.push(p('○ ' + pl.유지보수, { left: 200, size: 19 }));
    if (자산.length) d.push(p(`○ 이 시설의 중요재산(취득가액 50만원 이상) ${자산.filter((a) => (a.취득가액 || 0) >= 500000).length}건은 「중요재산 현황」에 등재되어 있으며, 처분제한기간 내 양도·교환·대여·담보제공은 중앙관서의 장 승인 대상이다.`, { left: 200, size: 19 }));
    d.push(p('위 시설물·장비·문서를 이상 없이 인계·인수하였음을 확인합니다.', { align: AlignmentType.CENTER, before: 360, size: 21 }));
    d.push(p('        .     .     .', { align: AlignmentType.CENTER, before: 160, after: 260, size: 21 }));
    d.push(서명란(['인계자\n(㈜제일엔지니어링)', '인수자\n(아산시 스마트도시팀)', 공통.서명.입회자]));
    files.push(K.build(ROOT, d, `인계인수서_${x.준공ID}.docx`, 꼬리));
  }
  return Promise.all(files);
}

// ══════════════════════════════════════════════════════════
// 준공서류 확보 현황
// ══════════════════════════════════════════════════════════
function 현황표() {
  const d = [p(머리, { align: AlignmentType.CENTER, size: 22, color: '2E5496', bold: true }), title('준공서류 확보 현황')];
  d.push(kv([
    ['기 준 일', kdate(오늘)],
    ['사업기간', `${kdate(base.사업.사업기간.개시일)} ~ ${kdate(base.사업.사업기간.종료일)} (2027. 3. 31.까지 연장 신청, 국토교통부 승인 대기)`],
    ['작　　성', '㈜제일엔지니어링종합건축사사무소 PMO'],
    ['원본 접수', `Slack #준공서류 채널 — ${src.length}건 접수` + (src.length ? ` (미분류 ${src.filter((s) => s.판별 === '미분류').length}건)` : '')],
  ], 18));

  let 필수 = 0, 확 = 0;
  comp.forEach((x) => { const req = x.문서.filter((k) => k.필수여부 !== false); 필수 += req.length; 확 += req.filter((k) => 확보(k.상태)).length; });
  d.push(h2('Ⅰ. 총괄'));
  d.push(table(['단위공사', '필수서류', '확보', '미확보', '확보율', 'Slack 원본'], [[
    { t: comp.length + '건', align: 'c' }, { t: 필수 + '종', align: 'c' }, { t: 확 + '종', align: 'c' },
    { t: (필수 - 확) + '종', align: 'c', color: 'C00000', bold: true },
    { t: 필수 ? ((확 / 필수) * 100).toFixed(1) + '%' : '-', align: 'c', bold: true },
    { t: src.length + '건', align: 'c' },
  ]], [16, 16, 16, 16, 16, 20]));

  d.push(h2('Ⅱ. 단위공사별 현황'));
  d.push(table(['준공ID', '공사·용역명', '계약상대자', '계약만료', '공정', '서류', '원본'],
    comp.map((x) => {
      const req = x.문서.filter((k) => k.필수여부 !== false);
      const got = req.filter((k) => 확보(k.상태)).length;
      const c = content.단위공사[x.준공ID] || {};
      const 만료 = (c.계약기간 || {}).만료;
      return [
        { t: x.준공ID, align: 'c' }, x.명칭, { t: c.계약상대자 || x.수행사 || '-', align: 'c' },
        { t: 만료 ? kdate(만료) : '-', align: 'c' }, { t: (x.물리적진도율 ?? 0) + '%', align: 'c' },
        { t: `${got}/${req.length}`, align: 'c', bold: got < req.length, color: got < req.length ? 'C00000' : '1A6B3C' },
        { t: 원본by(x.준공ID).length || '-', align: 'c' },
      ];
    }), [13, 27, 20, 13, 8, 9, 10]));

  d.push(h2('Ⅲ. 단위공사별 미확보 서류와 확인 필요 사항'));
  comp.forEach((x) => {
    const miss = x.문서.filter((k) => k.필수여부 !== false && !확보(k.상태));
    const c = content.단위공사[x.준공ID] || {};
    if (!miss.length && !(c.확인필요 || []).length) return;
    d.push(p(`□ ${x.명칭} (${x.준공ID}) — ${c.계약상대자 || x.수행사 || ''}`, { bold: true, before: 160, size: 20 }));
    if (miss.length) d.push(p('미확보: ' + miss.map((k) => k.문서명).join(', '), { left: 300, size: 18 }));
    if ((c.확인필요 || []).length) d.push(p('확인 필요: ' + c.확인필요.join('; '), { left: 300, size: 18, color: '7F6000' }));
  });

  d.push(pageBreak());
  d.push(h2('Ⅳ. Slack #준공서류 채널 원본 접수대장'));
  if (!src.length) d.push(p('접수된 원본이 없습니다. 원본을 채널에 올리면 파일명으로 단위공사·서류를 판별해 이 표와 각 조서에 반영합니다.', { left: 200, color: '595959' }));
  else d.push(table(['No', '게시일', '파일명', '준공ID', '서류', '판별'],
    src.map((s, i) => [{ t: i + 1, align: 'c' }, { t: kdate(s.게시일시.slice(0, 10)), align: 'c' }, s.파일명,
      { t: s.준공ID || '-', align: 'c' }, { t: s.문서명 || '-', align: 'c' },
      { t: s.판별, align: 'c', color: s.판별 === '미분류' ? 'C00000' : '000000' }]),
    [6, 13, 37, 14, 18, 12]));

  d.push(h2('붙임. 유형별 준공 필수서류'));
  Object.entries(docsets).forEach(([유형, list]) => {
    d.push(p(`□ ${유형} (${list.length}종)`, { bold: true, before: 120 }));
    d.push(p(list.join(' · '), { left: 400, size: 18 }));
  });
  return K.build(ROOT, d, '준공서류_확보현황_' + 오늘.replace(/-/g, '') + '.docx', '준공서류 확보 현황');
}

(async () => {
  console.log('준공서류 생성');
  await 현황표();
  let 대상 = [];
  if (ONLY) 대상 = comp.filter((x) => x.준공ID === ONLY);
  else if (ALL) 대상 = comp;
  if (ONLY && !대상.length) { console.error(`준공ID ${ONLY} 를 찾을 수 없습니다.`); process.exit(1); }
  const 내용없음 = comp.filter((x) => !content.단위공사[x.준공ID]).map((x) => x.준공ID);
  if (내용없음.length) console.log('⚠ project-content.json 에 내용이 없는 준공건: ' + 내용없음.join(', '));
  for (const x of 대상) { console.log(`\n■ ${x.준공ID} ${x.명칭}`); await 단위서류(x); }
  const 필수 = comp.reduce((s, x) => s + x.문서.filter((k) => k.필수여부 !== false).length, 0);
  const 확 = comp.reduce((s, x) => s + x.문서.filter((k) => k.필수여부 !== false && 확보(k.상태)).length, 0);
  console.log(`\n단위공사 ${comp.length}건 · 필수서류 ${필수}종 · 확보 ${확}종 · Slack 원본 ${src.length}건`);
})().catch((e) => { console.error(e); process.exit(1); });
