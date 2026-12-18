#!/usr/bin/env node
/**
 * output/ 정리 — 대시보드 '산출물 내려받기'에 최신본만 남긴다.
 *  1. 파일명이 NFD(맥 등에서 올린 자모 분리형)인 옛 파일 삭제 — 같은 이름의 NFC 파일과 중복됨
 *  2. 날짜(YYYYMMDD)가 붙은 같은 종류 파일은 가장 최근 날짜만 남김
 *     (단, 보조사업_집행결과_제출_*_20261231 처럼 사업 종료일 기준 파일은 그대로)
 *  지운 파일은 git 이력에 남는다.
 */
const fs = require('fs');
const path = require('path');
const DIR = path.resolve(__dirname, '..', 'output');
if (!fs.existsSync(DIR)) process.exit(0);
const files = fs.readdirSync(DIR).filter((f) => fs.statSync(path.join(DIR, f)).isFile());
const del = new Set();
for (const f of files) if (f !== f.normalize('NFC')) del.add(f);
const groups = {};
for (const f of files) {
  if (del.has(f)) continue;
  const m = f.match(/^(.*)_(\d{8})(\.[a-z]+)$/);
  if (!m || f.startsWith('보조사업_집행결과_제출')) continue;
  (groups[m[1] + m[3]] = groups[m[1] + m[3]] || []).push({ f, d: m[2] });
}
for (const list of Object.values(groups)) {
  const max = list.reduce((a, b) => (b.d > a ? b.d : a), '');
  list.filter((x) => x.d < max).forEach((x) => del.add(x.f));
}
// 이름이 바뀐 옛 서식 (별지4호 일자별집행명세서 → 일자별집행내역)
for (const f of files) if (/^\[별지4호\]일자별집행명세서_/.test(f.normalize('NFC')) && files.some((g) => g.startsWith('[별지4호]일자별집행내역_'))) del.add(f);
for (const f of del) fs.unlinkSync(path.join(DIR, f));
console.log(`output/ 정리: ${del.size}건 삭제, ${files.length - del.size}건 유지`);
