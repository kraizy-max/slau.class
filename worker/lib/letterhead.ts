// Puts the university's name and logo on the PDF documents students open or download.
// A branded cover page goes in front, and a small footer is added to every page, so the
// lecturer's own pages are never covered. Anything that is not a readable PDF is returned untouched.

import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export interface LetterheadInfo {
  brand: string;
  logo: Uint8Array | null;
  title: string;
  unitCode: string;
  unitTitle: string;
  lecturer: string | null;
  fileName: string;
  /** Who the copy was opened or downloaded for. */
  forName: string;
  forReg: string | null;
  when: string;
}

const CRIMSON = rgb(0.62, 0.04, 0.12);
const GREY = rgb(0.4, 0.45, 0.52);
const A4: [number, number] = [595.28, 841.89];

/** Keeps the letters and punctuation the standard PDF font can draw; anything else becomes "?". */
function safe(text: string): string {
  return text.replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '?');
}

export async function addLetterhead(bytes: ArrayBuffer, info: LetterheadInfo): Promise<Uint8Array | null> {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
    const regular = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const forLine = safe(`Copy for ${info.forName}${info.forReg ? ` (${info.forReg})` : ''} - ${info.when}`);

    // A small footer on every original page.
    for (const page of doc.getPages()) {
      const { width } = page.getSize();
      page.drawText(safe(`${info.brand}  |  ${info.unitCode}  |  ${forLine}`), { x: 24, y: 10, size: 6.5, font: regular, color: GREY, maxWidth: width - 48 });
    }

    // The cover page.
    const cover = doc.insertPage(0, A4);
    const [w, h] = A4;
    let y = h - 70;
    if (info.logo) {
      try {
        const image = info.logo[0] === 0x89 ? await doc.embedPng(info.logo) : await doc.embedJpg(info.logo);
        const scaled = image.scaleToFit(240, 80);
        cover.drawImage(image, { x: 50, y: y - scaled.height + 20, width: scaled.width, height: scaled.height });
        y -= scaled.height + 10;
      } catch {
        // No logo: the name below still brands the page.
      }
    }
    cover.drawText(safe(info.brand), { x: 50, y: y - 10, size: 20, font: bold, color: CRIMSON, maxWidth: w - 100 });
    cover.drawRectangle({ x: 50, y: y - 24, width: w - 100, height: 2, color: CRIMSON });

    y -= 90;
    cover.drawText('COURSE DOCUMENT', { x: 50, y, size: 9, font: bold, color: GREY });
    y -= 30;
    cover.drawText(safe(info.title), { x: 50, y, size: 22, font: bold, color: rgb(0.06, 0.09, 0.16), maxWidth: w - 100, lineHeight: 26 });
    y -= 60;
    const rows: Array<[string, string]> = [
      ['Module', `${info.unitCode} - ${info.unitTitle}`],
      ['Lecturer', info.lecturer ?? '-'],
      ['File', info.fileName],
      ['Opened for', `${info.forName}${info.forReg ? ` (${info.forReg})` : ''}`],
      ['Date', info.when],
    ];
    for (const [label, value] of rows) {
      cover.drawText(label.toUpperCase(), { x: 50, y, size: 8, font: bold, color: GREY });
      cover.drawText(safe(value), { x: 150, y, size: 11, font: regular, color: rgb(0.06, 0.09, 0.16), maxWidth: w - 200 });
      y -= 26;
    }
    cover.drawText('For the use of registered students only. Please do not share this document.', { x: 50, y: 70, size: 9, font: regular, color: GREY });
    cover.drawText('Kawempe, Kampala, Uganda (Next to Kabaka\'s Lake)  |  www.slau.ac.ug', { x: 50, y: 52, size: 8, font: regular, color: GREY });

    return await doc.save();
  } catch {
    // Encrypted, damaged or unusual PDF: serve the original unchanged.
    return null;
  }
}
