import { zipSync, strToU8 } from "fflate";
import { scan } from "./scan.mjs";
import { reject } from "./http.mjs";
const escape = (s) =>
  s.replace(/[&<>]/g, (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[x]);
function office(word, body) {
  const base = "http://schemas.openxmlformats.org",
    rel = base + "/officeDocument/2006/relationships",
    mime =
      "application/vnd.openxmlformats-officedocument." +
      (word ? "wordprocessingml.document" : "spreadsheetml.sheet");
  const main = word ? "word/document.xml" : "xl/workbook.xml";
  const sheet = "xl/worksheets/sheet1.xml";
  const link = (kind, target) =>
    `<Relationships xmlns="${base}/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${kind}" Target="${target}"/></Relationships>`;
  const xml = {
    "[Content_Types].xml": `<Types xmlns="${base}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/${main}" ContentType="${mime}.main+xml"/>${word ? "" : `<Override PartName="/${sheet}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`}</Types>`,
    "_rels/.rels": link("officeDocument", main),
  };
  const ns = base + "/spreadsheetml/2006/main";
  if (word)
    xml[main] =
      `<w:document xmlns:w="${base}/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
  else {
    xml[main] =
      `<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`;
    xml["xl/_rels/workbook.xml.rels"] = link(
      "worksheet",
      "worksheets/sheet1.xml",
    );
    xml[sheet] =
      `<worksheet xmlns="${ns}"><sheetData>${body}</sheetData></worksheet>`;
  }
  return [
    mime,
    Buffer.from(
      zipSync(
        Object.fromEntries(
          Object.entries(xml).map(([k, v]) => [k, strToU8(v)]),
        ),
      ),
    ),
  ];
}
function csv(text) {
  const rows = [];
  let row = [],
    field = "",
    quoted = false,
    count = 0;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && [",", "\n", undefined].includes(c)) {
      if (++count > 100000 || field.length > 32767 || row.length >= 16384)
        reject(422, "Table too large.");
      row.push(field);
      field = "";
      if (c !== ",") {
        rows.push(row);
        row = [];
      }
    } else if (c) field += c;
  }
  if (quoted) reject(422, "Invalid CSV.");
  return rows;
}
export async function convert(format, buffer) {
  if (
    !["Pandas", "Plotly", "openpyxl", "python-docx", "PyMuPDF"].includes(format)
  )
    reject(
      501,
      "Only PyMuPDF, openpyxl, python-docx, Pandas and Plotly are available. All other formats require an isolated external processor that is not installed.",
    );
  const pdf = format === "PyMuPDF";
  if (pdf && buffer.toString("ascii", 0, 5) !== "%PDF-")
    reject(422, "Expected a PDF.");
  await scan(buffer);
  if (!pdf && buffer.includes(0)) reject(422, "Expected UTF-8 text.");
  const text = pdf
    ? (
        await (
          await import("unpdf")
        ).extractText(new Uint8Array(buffer), { mergePages: true })
      ).text
    : buffer.toString();
  if (!text.trim()) reject(422, "No readable content detected.");
  const plain = "text/plain; charset=utf-8";
  if (pdf) return [plain, text];
  const clean = text
    .replace(/\r\n?/g, "\n")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
  if (format === "python-docx") {
    const lines = clean.split("\n");
    if (lines.length > 50000) reject(422, "Too many lines.");
    return office(
      true,
      lines
        .map(
          (l) =>
            `<w:p><w:r><w:t xml:space="preserve">${escape(l)}</w:t></w:r></w:p>`,
        )
        .join(""),
    );
  }
  const rows = csv(clean.trimEnd());
  if (format === "Pandas")
    return [plain, rows.map((r) => r.join("\t")).join("\n")];
  if (format === "openpyxl")
    return office(
      false,
      rows
        .map(
          (r) =>
            "<row>" +
            r
              .map(
                (c) =>
                  `<c t="inlineStr"><is><t xml:space="preserve">${escape(c)}</t></is></c>`,
              )
              .join("") +
            "</row>",
        )
        .join(""),
    );
  if (!Number.isFinite(Number(rows[0]?.[1]))) rows.shift();
  if (
    !rows.length ||
    rows.length > 2000 ||
    rows.some((r) => r.length !== 2 || !Number.isFinite(+r[1]))
  )
    reject(422, "Expected labels and numbers.");
  const max = Math.max(1, ...rows.map((r) => Math.abs(+r[1])));
  return [
    "text/html; charset=utf-8",
    '<!doctype html><meta charset="utf-8"><title>Nexus chart</title>' +
      rows
        .map(
          ([l, n]) =>
            `<p>${escape(l)} <meter min="${-max}" max="${max}" value="${+n}"></meter> ${+n}</p>`,
        )
        .join(""),
  ];
}
