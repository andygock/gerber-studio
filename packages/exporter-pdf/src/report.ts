import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

// Separate from artwork plotting: printable reports use A4 text pages and never encode manufacturing geometry.
export async function exportTextReport(
  title: string,
  lines: readonly string[],
): Promise<Uint8Array> {
  if (
    title.length > 500 ||
    lines.length > 100000 ||
    lines.reduce((n, l) => n + l.length, 0) > 2000000
  )
    throw new Error('Text report exceeds resource limits.');
  const pdf = await PDFDocument.create(),
    font = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  // Standard PDF fonts cannot encode arbitrary Unicode. Escapes preserve every unsupported code point,
  // rather than silently changing a customer/source identity; CSV retains the original Unicode verbatim.
  const ascii = (value: string) =>
    value.replace(/[^\x20-\x7e]/gu, (c) =>
      c === '\n' ? ' ' : `\\u{${c.codePointAt(0)?.toString(16)}}`,
    );
  const width = 595.276,
    height = 841.89,
    margin = 36,
    size = 9,
    step = 13;
  let page = pdf.addPage([width, height]),
    y = height - margin - 40;
  const pages = [page];
  const next = () => {
    if (pages.length >= 500) throw new Error('Text report exceeds 500 pages.');
    page = pdf.addPage([width, height]);
    pages.push(page);
    y = height - margin - 40;
  };
  for (const original of lines) {
    const text = ascii(original);
    let line = '';
    // Measured glyph advances bound each line, including long unbroken parameter/source names.
    for (const char of text) {
      if (font.widthOfTextAtSize(line + char, size) > width - 2 * margin) {
        if (y < margin + 25) next();
        page.drawText(line, { x: margin, y, size, font });
        y -= step;
        line = '';
      }
      line += char;
    }
    if (y < margin + 25) next();
    page.drawText(line || ' ', { x: margin, y, size, font });
    y -= step;
  }
  for (const [index, p] of pages.entries()) {
    const label = ascii(title);
    let heading = label;
    while (bold.widthOfTextAtSize(heading, 12) > width - 2 * margin) heading = heading.slice(0, -1);
    p.drawText(heading, { x: margin, y: height - margin, size: 12, font: bold });
    p.drawLine({
      start: { x: margin, y: height - margin - 12 },
      end: { x: width - margin, y: height - margin - 12 },
      thickness: 0.5,
      color: rgb(0.4, 0.4, 0.4),
    });
    p.drawText(
      `${index + 1} / ${pages.length} | Unsupported Unicode is printed as code-point escapes.`,
      { x: margin, y: margin - 12, size: 7, font },
    );
  }
  pdf.setTitle(ascii(title));
  pdf.setCreator('Gerber Studio');
  const bytes = await pdf.save();
  if (bytes.length > 8000000) throw new Error('Text report exceeds 8 MB.');
  return bytes;
}
