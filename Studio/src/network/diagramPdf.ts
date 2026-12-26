import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import type { Diagram } from "./diagrams.ts";

const ink = rgb(0.14, 0.17, 0.18);
const blue = rgb(0.66, 0.27, 0.16);
const muted = rgb(0.33, 0.43, 0.55);
const border = rgb(0.78, 0.83, 0.89);

function printable(value: string, font: PDFFont) {
  return [...value].map((char) => {
    try { font.encodeText(char); return char; } catch { return "?"; }
  }).join("");
}
function fit(value: string, size: number, width: number, font: PDFFont) {
  let result = printable(value, font);
  if (font.widthOfTextAtSize(result, size) <= width) return result;
  while (result && font.widthOfTextAtSize(result + "…", size) > width)
    result = result.slice(0, -1);
  return result + "…";
}

/** Vector diagram and paginated link register, with landscape paper dimensions. */
export async function diagramPdf(diagram: Diagram, paper: "A4" | "A3" = "A4") {
  const document = await PDFDocument.create();
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const regular = await document.embedFont(StandardFonts.Helvetica);
  const [width, height] = paper === "A3" ? [1190.55, 841.89] : [841.89, 595.28];
  const margin = 30;
  document.setTitle(printable(diagram.title, bold));
  const page = document.addPage([width, height]);
  page.drawText(fit(diagram.title, 20, width - margin * 2, bold), { x: margin, y: height - 38, font: bold, size: 20, color: ink });
  const scale = Math.min((width - margin * 2) / diagram.width, (height - 110) / (diagram.graphHeight - 80));
  const x = (value: number) => margin + value * scale;
  const y = (value: number) => height - 60 - (value - 80) * scale;
  for (const group of diagram.groups) {
    page.drawRectangle({ x: x(group.x), y: y(group.y + group.height), width: group.width * scale, height: group.height * scale, borderColor: border, borderWidth: 0.7 });
    page.drawText(fit(group.name, 14 * scale, group.width * scale - 12, bold), { x: x(group.x + 12), y: y(group.y + 24), size: 14 * scale, font: bold, color: blue });
  }
  for (const link of diagram.links) {
    page.drawLine({
      start: { x: x(link.source.x + 125), y: y(link.source.y + 54) },
      end: { x: x(link.target.x + 125), y: y(link.target.y + 54) },
      thickness: Math.max(0.5, 2 * scale), color: link.logical ? rgb(0.5, 0.35, 0.7) : muted,
      ...(link.logical ? { dashArray: [4, 3] } : {}),
    });
  }
  for (const node of diagram.nodes) {
    page.drawRectangle({ x: x(node.x), y: y(node.y + 108), width: 250 * scale, height: 108 * scale, color: rgb(1,1,1), borderColor: border, borderWidth: 0.8 });
    page.drawText(fit(node.hostname, 18 * scale, 222 * scale, bold), { x: x(node.x + 12), y: y(node.y + 26), font: bold, size: 18 * scale, color: ink });
    page.drawText(fit(node.model, 12 * scale, 222 * scale, regular), { x: x(node.x + 12), y: y(node.y + 48), font: regular, size: 12 * scale, color: muted });
    page.drawText(fit(node.detail, 12 * scale, 222 * scale, regular), { x: x(node.x + 12), y: y(node.y + 78), font: regular, size: 12 * scale, color: blue });
  }
  for (const link of diagram.links) {
    const cx = x((link.source.x + link.target.x + 250) / 2);
    const cy = y((link.source.y + link.target.y + 108) / 2);
    page.drawCircle({ x: cx, y: cy, size: 9 * scale, color: rgb(1,1,1), borderColor: muted, borderWidth: 0.5 });
    const label = String(link.number), size = 10 * scale;
    page.drawText(label, { x: cx - bold.widthOfTextAtSize(label, size) / 2, y: cy - 3 * scale, font: bold, size, color: ink });
  }
  page.drawText("Network Studio · Design topology · See numbered links in register", { x: margin, y: 25, size: 9, font: regular, color: muted });
  if (diagram.links.length) {
    let list = document.addPage([width, height]), cursor = height - 48;
    function header() {
      list.drawText("Link register", { x: margin, y: cursor, size: 16, font: bold, color: blue });
      cursor -= 30;
    }
    header();
    for (const link of diagram.links) {
      // Split long labels on their measured width rather than silently truncating cable details.
      let remaining = printable(`#${link.number}  ${link.detail}`, regular);
      while (remaining.length) {
        if (cursor < margin + 18) { list = document.addPage([width, height]); cursor = height - 48; header(); }
        let count = remaining.length;
        while (count > 1 && regular.widthOfTextAtSize(remaining.slice(0, count), 11) > width - 2 * margin) count--;
        list.drawText(remaining.slice(0, count), { x: margin, y: cursor, font: regular, size: 11, color: ink });
        remaining = remaining.slice(count);
        cursor -= 17;
      }
    }
  }
  return document.save();
}
