#!/usr/bin/env node
/**
 * BMS(예산관리 시스템) → 사업비 집행 원장 (data/bms-execution.json)
 *
 * 사업비 예산·집행의 정본은 BMS 다. 엑셀을 따로 올리지 않아도
 * BMS 저장소의 data/budget.json 을 매일 읽어 정산 집계·대시보드·종결 보고서에 쓴다.
 * 증빙 단위(evidence.json)는 별도 경로로 쌓이며, 두 값의 차이는 R-30 으로 드러난다.
 *
 * 예산 산정: BMS 항목의 '총예산' 은 변경분만 담긴 경우가 있어 쓰지 않는다.
 *            예산 = 집행액 + 잔액  (전 항목 합계가 총사업비 240억과 일치하는 것을 확인)
 *
 * 사용법:  node scripts/import-bms.js                 GitHub 에서 읽기
 *          node scripts/import-bms.js --file <path>   로컬 파일에서 읽기(시험용)
 *          node scripts/import-bms.js --dry-run       기록하지 않음
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const FILE = (() => { const i = argv.indexOf('--file'); return i >= 0 ? argv[i + 1] : null; })();
const DRY = argv.includes('--dry-run');
const URL = 'https://raw.githubusercontent.com/LEESUNGHO-AI/Asan-Smart-City-Budget-Management-System-BMS-/main/data/budget.json';
const OUT = path.join(ROOT, 'data/bms-execution.json');

const cats = JSON.parse(fs.readFileSync(path.join(ROOT, 'codes/expense-categories.json'), 'utf8')).비목;
const 비목명 = (code, fallback) => (cats.find((c) => c.코드 === code) || {}).명칭 || fallback;

async function load() {
  if (FILE) return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  const res = await fetch(URL);
  if (!res.ok) throw new Error(`BMS 조회 실패 HTTP ${res.status}`);
  return res.json();
}

(async () => {
  let bms;
  try { bms = await load(); }
  catch (e) {
    console.log(`BMS: ${e.message} — 기존 data/bms-execution.json 유지`);
    return;
  }
  const items = (bms.items || []).map((i) => {
    const m = /\((\d{3})\)/.exec(i.비목 || '');
    const 코드 = m ? m[1] : null;
    const 집행 = Number(i.집행액) || 0;
    const 잔액 = Number(i.잔액) || 0;
    const 예산 = 집행 + 잔액;
    const 경고 = [];
    if (잔액 < 0) 경고.push('잔액 음수(예산 초과 집행)');
    if (예산 > 0 && Math.abs(집행 / 예산 - (Number(i.집행률) || 0)) > 0.02) 경고.push(`BMS 집행률 ${(i.집행률 * 100).toFixed(1)}%와 산식 불일치`);
    return {
      항목명: i.항목명, 비목: 비목명(코드, i.비목), 비목코드: 코드, 상태: i.상태 || '',
      예산, 집행, 잔액, 집행률: 예산 ? 집행 / 예산 : 0,
      ...(경고.length ? { 품질경고: 경고 } : {}),
    };
  }).filter((i) => i.예산 !== 0 || i.집행 !== 0);

  const 비목 = {};
  for (const i of items) {
    const k = i.비목코드 || '?';
    const b = (비목[k] = 비목[k] || { 비목: i.비목, 비목코드: i.비목코드, 예산: 0, 집행: 0, 잔액: 0, 항목수: 0 });
    b.예산 += i.예산; b.집행 += i.집행; b.잔액 += i.잔액; b.항목수++;
  }
  const 비목별 = Object.values(비목).map((b) => ({ ...b, 집행률: b.예산 ? b.집행 / b.예산 : 0 }))
    .sort((a, b) => String(a.비목코드).localeCompare(String(b.비목코드)));
  const 합 = (k) => items.reduce((s, i) => s + i[k], 0);
  const 총사업비 = Number(bms.project?.total_budget || bms.summary?.총사업비) || 합('예산');

  function 협약재원() {
    const base = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'baseline.json'), 'utf8'));
    const g = base.사업.총사업비.재원별 || {};
    const 총 = base.사업.총사업비.금액 || 1;
    const out0 = ['국비', '시비', '도비'].map((k) => ({ 재원: k, 비율: Math.round((g[k] || 0) / 총 * 1000) / 10, 금액: g[k] || 0 }));
    for (const s of bms.source_summary || []) {
      const c = out0.find((x) => x.재원 === s.재원);
      if (c && c.비율 !== s.비율) console.log(`  ⚠ BMS 재원 표기 ${s.재원} ${s.비율}% ≠ 협약 ${c.비율}% — 협약 기준 사용`);
    }
    return out0;
  }
  const out = {
    $schema: '../schema/bms-execution.schema.json',
    출처: 'BMS 예산관리 시스템 (LEESUNGHO-AI/Asan-Smart-City-Budget-Management-System-BMS-, data/budget.json)',
    BMS기준일시: bms.updated_at || null,
    갱신일시: new Date().toISOString(),
    총사업비,
    합계: { 예산: 합('예산'), 집행: 합('집행'), 잔액: 합('잔액'), 집행률: 합('예산') ? 합('집행') / 합('예산') : 0 },
    // 재원은 협약(승인 실시계획서) 기준을 정본으로 쓴다. BMS 표기와 다르면 경고만 남긴다.
    재원: 협약재원(),
    비목별,
    항목: items,
  };

  console.log(`BMS 사업비 연동 (${out.BMS기준일시 || '?'})`);
  console.log(`  예산 ${out.합계.예산.toLocaleString('ko-KR')} · 집행 ${out.합계.집행.toLocaleString('ko-KR')} (${(out.합계.집행률 * 100).toFixed(1)}%) · 항목 ${items.length}개`);
  if (out.합계.예산 !== 총사업비) console.log(`  ⚠ 항목 예산 합계가 총사업비(${총사업비.toLocaleString('ko-KR')})와 다름`);
  const 경고 = items.filter((i) => i.품질경고);
  if (경고.length) console.log(`  ⚠ BMS 데이터 품질 경고 ${경고.length}건: ${경고.map((i) => i.항목명).join(', ')}`);
  if (DRY) return;
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
  console.log('  data/bms-execution.json 기록');
})().catch((e) => { console.error(e.message); process.exit(1); });
