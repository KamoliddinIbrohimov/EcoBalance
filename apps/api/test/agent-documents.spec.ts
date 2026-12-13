import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

import { csvToMarkdown, pdfToText, xlsxToMarkdown } from '../src/modules/agent/agent-documents';

/** Bitta sahifali matnli PDF (xref ofsetlari hisoblanadi); `image` — sahifaga 120×100 RGB rasm qo'yiladi. */
function makePdf(lines: string[], image = false): Buffer {
  const text = 'BT /F1 12 Tf 50 790 Td 16 TL\n' + lines.map((l) => `(${l.replace(/[\\()]/g, (c) => `\\${c}`)}) Tj T*`).join('\n') + '\nET';
  const stream = image ? `${text}\nq 240 0 0 200 50 400 cm /Im1 Do Q` : text;
  const pixels = '\x22\x8b\x22'.repeat(120 * 100);
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >>${image ? ' /XObject << /Im1 6 0 R >>' : ''} >> /Contents 4 0 R >>`,
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...(image
      ? [`<< /Type /XObject /Subtype /Image /Width 120 /Height 100 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${pixels.length} >>\nstream\n${pixels}\nendstream`]
      : []),
  ];
  let out = '%PDF-1.4\n';
  const offs: number[] = [];
  objs.forEach((o, i) => {
    offs.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

async function makeXlsx(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('xl/workbook.xml', '<workbook><sheets><sheet name="Talabalar" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file('xl/sharedStrings.xml', '<sst><si><t>Familiya</t></si><si><t>Ism</t></si><si><t>Karimov</t></si><si><r><t>Az</t></r><r><t>iz</t></r></si></sst>');
  zip.file(
    'xl/worksheets/sheet1.xml',
    '<worksheet><sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>Yosh</t></is></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c><c r="D2"><v>19</v></c></row>' +
      '<row r="3"></row>' +
      '</sheetData></worksheet>',
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('agent fayllari: Excel va CSV', () => {
  it('xlsx varag‘i markdown jadvalga (shared/inline satrlar, bo‘sh ustun va qator)', async () => {
    const md = await xlsxToMarkdown(await makeXlsx());
    expect(md).toBe('### Talabalar\n\n| Familiya | Ism |  | Yosh |\n| --- | --- | --- | --- |\n| Karimov | Aziz |  | 19 |');
  });

  it('csv: nuqta-vergul, qo‘shtirnoq va BOM', () => {
    const md = csvToMarkdown('﻿F.I.Sh.;Guruh\r\n"Rahimova; Dilnoza";E-21\n\nValiyev Ali;E-21\n');
    expect(md).toBe('| F.I.Sh. | Guruh |\n| --- | --- |\n| Rahimova; Dilnoza | E-21 |\n| Valiyev Ali | E-21 |');
  });

  it('pdf: sahifa matni qatorlari bilan olinadi', async () => {
    // vitest ESM'ni o'zi yuklaydi (ilovada — dinamik import orqali)
    const text = await pdfToText(makePdf(['1. Ozon qatlami nimadan himoya qiladi?', 'A) Ultrabinafsha *', 'B) Infraqizil']), () =>
      import('pdfjs-dist/legacy/build/pdf.mjs'),
    );
    expect(text).toContain('1. Ozon qatlami nimadan himoya qiladi?');
    expect(text.split('\n')).toContain('A) Ultrabinafsha *');
  });

  it('PDF ichidagi rasm: JPEG bo‘lib saqlanadi va sahifa matnidan keyin qo‘yiladi', async () => {
    const saved: Buffer[] = [];
    const text = await pdfToText(
      makePdf(['Kuzatish maydoni'], true),
      () => import('pdfjs-dist/legacy/build/pdf.mjs'),
      async (jpg) => {
        saved.push(jpg);
        return 'http://img/1.jpg';
      },
    );
    expect(saved).toHaveLength(1);
    expect(saved[0]!.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))).toBe(true);
    expect(text).toBe('Kuzatish maydoni\n\n![Rasm](http://img/1.jpg)');
  });
});
