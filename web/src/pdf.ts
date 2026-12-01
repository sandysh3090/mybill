import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export async function downloadBillPdf(lines: string[], filename: string) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([420, 680]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  let y = 640;
  for (const line of lines) {
    const text = line.replaceAll("₹", "Rs ").replace(/[^\x20-\x7E]/g, "").slice(0, 72);
    page.drawText(text || " ", { x: 28, y, size: 11, font, color: rgb(0.12, 0.1, 0.08) });
    y -= 18;
    if (y < 36) break;
  }
  const bytes = await pdf.save();
  const blob = new Blob([bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
