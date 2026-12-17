/**
 * DOCX 조립 도구 — generate-closeout.js 공용.
 * generate-completion.js 의 서식(맑은 고딕, A4, 20mm 여백, 표 머리 D9E2F3)과 같게 맞췄다.
 */
const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  WidthType, ShadingType, AlignmentType, BorderStyle, VerticalAlign,
  Footer, PageNumber, PageBreak, convertMillimetersToTwip,
} = require('docx');

const FONT = '맑은 고딕';
const W = 9639;

// ── 문서 조립 도구 ──────────────────────────────────────
const r = (t, o = {}) => new TextRun({
  text: String(t), font: FONT, size: o.size || 20, bold: !!o.bold, color: o.color || '000000',
});
const p = (t, o = {}) => new Paragraph({
  alignment: o.align || AlignmentType.LEFT,
  spacing: { before: o.before ?? 40, after: o.after ?? 40, line: o.size > 24 ? undefined : 300 },
  indent: o.left ? { left: o.left } : undefined,
  children: [r(t, o)],
});
const title = (t) => new Paragraph({
  alignment: AlignmentType.CENTER, spacing: { before: 200, after: 320 },
  children: [new TextRun({ text: t, font: FONT, size: 40, bold: true, characterSpacing: 60 })],
});
const h2 = (t) => new Paragraph({
  spacing: { before: 300, after: 120 },
  border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: '1F3864', space: 3 } },
  children: [r(t, { size: 24, bold: true, color: '1F3864' })],
});
function cell(t, o = {}) {
  return new TableCell({
    width: { size: o.w, type: WidthType.DXA },
    columnSpan: o.span, rowSpan: o.rspan,
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 60, bottom: 60, left: 90, right: 90 },
    shading: o.fill ? { type: ShadingType.CLEAR, fill: o.fill, color: 'auto' } : undefined,
    children: String(t).split('\n').map((line) => new Paragraph({
      alignment: o.align === 'c' ? AlignmentType.CENTER : o.align === 'r' ? AlignmentType.RIGHT : AlignmentType.LEFT,
      spacing: { before: 20, after: 20 },
      children: [r(line, { size: o.size || 18, bold: o.bold, color: o.color })],
    })),
  });
}
function table(headers, rows, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const cols = weights.map((x) => Math.round(W * x / sum));
  cols[cols.length - 1] = W - cols.slice(0, -1).reduce((a, b) => a + b, 0);
  const body = rows.map((row) => new TableRow({
    children: row.map((c, i) => {
      const o = typeof c === 'object' && c !== null ? c : { t: c };
      return cell(o.t, { w: cols[i], align: o.align, bold: o.bold, fill: o.fill, color: o.color, span: o.span });
    }),
  }));
  const head = headers ? [new TableRow({
    tableHeader: true,
    children: headers.map((h, i) => cell(h, { w: cols[i], align: 'c', bold: true, fill: 'D9E2F3' })),
  })] : [];
  return new Table({ columnWidths: cols, width: { size: W, type: WidthType.DXA }, rows: [...head, ...body] });
}
/** 라벨-값 2열 표 */
function kv(rows, labelW = 20) {
  return table(null, rows.map(([k, v]) => [
    { t: k, align: 'c', bold: true, fill: 'F2F2F2' }, { t: v },
  ]), [labelW, 100 - labelW]);
}
function 서명란(항목) {
  return table(null, [항목.map((x) => ({ t: x + '\n\n\n(서명 또는 인)', align: 'c' }))],
    항목.map(() => 100 / 항목.length));
}
const pageBreak = () => new Paragraph({ children: [new PageBreak()] });
const kdate = (s) => (s ? String(s).replace(/-/g, '. ') + '.' : '        .     .     .');

/** 문서를 output/<file> 로 저장 */
function build(ROOT, children, file, header) {
  const doc = new Document({
    styles: { default: { document: { run: { font: FONT, size: 20 } } } },
    sections: [{
      properties: { page: { margin: {
        top: convertMillimetersToTwip(20), bottom: convertMillimetersToTwip(20),
        left: convertMillimetersToTwip(20), right: convertMillimetersToTwip(20) } } },
      footers: { default: new Footer({ children: [new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: (header ? header + '   ' : ''), font: FONT, size: 16, color: '595959' }),
          new TextRun({ children: ['- ', PageNumber.CURRENT, ' -'], font: FONT, size: 16, color: '595959' })],
      })] }) },
      children,
    }],
  });
  return Packer.toBuffer(doc).then((b) => {
    const out = path.join(ROOT, 'output', file);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, b);
    console.log('  ' + file);
    return file;
  });
}

module.exports = { r, p, title, h2, cell, table, kv, 서명란, pageBreak, kdate, build, AlignmentType, FONT };
