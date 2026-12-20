import { tool, string } from "./core.mjs";
import { MAX_ARTIFACT_BYTES } from "./sections.mjs";
import { fail } from "./web.mjs";
const formats = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
};
async function render(format, lines) {
  if (format === "xlsx") {
    const { default: excel } = await import("write-excel-file/node");
    const rows = lines.map((line) =>
      line.split("\t").map((value) => ({ type: String, value })),
    );
    if (
      rows.some((r) => r.length > 256) ||
      rows.reduce((n, r) => n + r.length, 0) > 20000
    )
      fail("Use at most 256 columns and 20,000 cells.");
    return excel(rows).toBuffer();
  }
  if (format === "docx") {
    const { Document, Paragraph, Packer } = await import("docx");
    return Packer.toBuffer(
      new Document({
        sections: [{ children: lines.map((text) => new Paragraph(text)) }],
      }),
    );
  }
  const { PDFDocument, StandardFonts } = await import("@cantoo/pdf-lib");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Courier);
  let page = doc.addPage(),
    y = 790;
  for (const line of lines) {
    for (const part of line.replaceAll("\t", "    ").match(/.{1,82}/gu) || [
      "",
    ]) {
      if (y < 48) {
        page = doc.addPage();
        y = 790;
      }
      try {
        page.drawText(part, { font, size: 10, x: 42, y });
      } catch {
        fail("PDF requires WinAnsi text. For other characters request DOCX.");
      }
      y -= 14;
    }
  }
  return Buffer.from(await doc.save());
}
export const documentTool = tool(
  "create_document",
  "Generate DOCX paragraphs, tab-separated XLSX rows (literal text only) or a WinAnsi text PDF. Supply a base name without extension and newline-separated content.",
  {
    format: { type: "string", enum: Object.keys(formats) },
    name: { type: "string", pattern: "^[a-zA-Z0-9][a-zA-Z0-9 _-]{0,79}$" },
    content: string(100000),
  },
  ["format", "name", "content"],
  async ({ name, format, content }, emit) => {
    if (process.env.NEXUS_DOCUMENTS !== "1")
      fail("Document generation disabled.");
    const lines = content.replace(/\r\n?/g, "\n").split("\n");
    if (lines.length > 2000) fail("Use at most 2,000 rows.");
    const bytes = await render(format, lines);
    if (bytes.length > MAX_ARTIFACT_BYTES)
      fail("Generated document exceeds 2 MB.");
    const filename = name + "." + format;
    emit({
      artifact: {
        name: filename,
        mime: formats[format],
        data: bytes.toString("base64"),
      },
    });
    return { name: filename, bytes: bytes.length };
  },
);
