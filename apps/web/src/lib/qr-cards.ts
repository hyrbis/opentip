import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { toBuffer } from "qrcode";
import { toLatin } from "@opentip/core";

export interface QrCard {
  venueName: string;
  staffName: string;
  role: string | null;
  url: string;
}

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 28;
const GUTTER = 14;
const COLS = 2;
const ROWS = 3;
const PER_PAGE = COLS * ROWS;
const CARD_W = (PAGE_W - 2 * MARGIN - GUTTER) / COLS;
const CARD_H = (PAGE_H - 2 * MARGIN - 2 * GUTTER) / ROWS;
const RADIUS = 10;
const PADDING = 14;
const QR_SIZE = 128;
const NAME_MAX = 28;
const TAGLINE = "Scan to tip · goes straight to my wallet";

const BLACK = rgb(0, 0, 0);
const GRAY = rgb(0.45, 0.45, 0.5);
const BORDER = rgb(0.83, 0.83, 0.85);
const WHITE = rgb(1, 1, 1);

/** Rounded rectangle as an SVG path. drawSvgPath puts the origin at the top-left corner, y down. */
function roundedRect(w: number, h: number, r: number): string {
  const k = r * 0.5523; // cubic Bezier handle for a quarter circle
  return [
    `M ${r} 0`,
    `H ${w - r}`,
    `C ${w - r + k} 0 ${w} ${r - k} ${w} ${r}`,
    `V ${h - r}`,
    `C ${w} ${h - r + k} ${w - r + k} ${h} ${w - r} ${h}`,
    `H ${r}`,
    `C ${r - k} ${h} 0 ${h - r + k} 0 ${h - r}`,
    `V ${r}`,
    `C 0 ${r - k} ${r - k} 0 ${r} 0`,
    "Z",
  ].join(" ");
}

/** Shortens the text with "..." until it fits the width. */
function fit(text: string, font: PDFFont, size: number, maxWidth: number): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  let cut = text;
  while (cut.length > 0 && font.widthOfTextAtSize(`${cut}...`, size) > maxWidth) cut = cut.slice(0, -1);
  return `${cut}...`;
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

/** Draws one line centered on the card. `top` is the top of the line box. Returns the bottom. */
function line(page: PDFPage, text: string, font: PDFFont, size: number, cardX: number, top: number, color = GRAY) {
  const safe = fit(text, font, size, CARD_W - 2 * PADDING);
  const width = font.widthOfTextAtSize(safe, size);
  page.drawText(safe, { x: cardX + (CARD_W - width) / 2, y: top - size, size, font, color });
  return top - size;
}

/**
 * Builds an A4 PDF with six QR cards per page (2 x 3).
 * Standard fonts cover WinAnsi only, so user text goes through `toLatin` first.
 */
export async function buildQrCardsPdf(cards: QrCard[]): Promise<Uint8Array<ArrayBuffer>> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const border = roundedRect(CARD_W, CARD_H, RADIUS);

  let page: PDFPage | null = null;
  for (const [index, card] of cards.entries()) {
    const slot = index % PER_PAGE;
    if (slot === 0 || !page) page = pdf.addPage([PAGE_W, PAGE_H]);
    const col = slot % COLS;
    const row = Math.floor(slot / COLS);
    const x = MARGIN + col * (CARD_W + GUTTER);
    const top = PAGE_H - MARGIN - row * (CARD_H + GUTTER);
    const bottom = top - CARD_H;

    page.drawSvgPath(border, { x, y: top, color: WHITE, borderColor: BORDER, borderWidth: 1 });

    let cursor = top - PADDING;
    cursor = line(page, toLatin(card.venueName), regular, 9, x, cursor);

    cursor -= 10;
    const png = await toBuffer(card.url, { type: "png", width: 512, margin: 0 });
    const qr = await pdf.embedPng(png);
    page.drawImage(qr, { x: x + (CARD_W - QR_SIZE) / 2, y: cursor - QR_SIZE, width: QR_SIZE, height: QR_SIZE });
    cursor -= QR_SIZE;

    cursor -= 12;
    cursor = line(page, truncate(toLatin(card.staffName), NAME_MAX), bold, 16, x, cursor, BLACK);
    if (card.role !== null) {
      cursor -= 4;
      cursor = line(page, toLatin(card.role), regular, 10, x, cursor);
    }
    cursor -= 10;
    // The tagline is a fixed WinAnsi string. The middle dot is in WinAnsi, so it skips toLatin.
    line(page, TAGLINE, regular, 9, x, cursor);

    line(page, toLatin(card.url.replace(/^https?:\/\//, "")), regular, 7, x, bottom + 12 + 7);
  }
  // Copy into a plain ArrayBuffer, so the bytes fit `BodyInit` of `Response`.
  return new Uint8Array(await pdf.save());
}
