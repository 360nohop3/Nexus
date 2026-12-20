import { load } from "cheerio";
import { inspectZip, openZipEntry } from "./sections.mjs";
import { fail } from "./web.mjs";
export function documentText(buffer, ext) {
  if (ext === "rtf")
    return buffer
      .toString()
      .replace(/\\(?:par|line)\b/g, "\n")
      .replace(/\\'[a-f\d]{2}/gi, (v) =>
        String.fromCharCode(parseInt(v.slice(2), 16)),
      )
      .replace(/\\[a-z]+-?\d* ?|[{}]/gi, "");
  const files = inspectZip(buffer)
    .items.filter((x) => x.type === "file")
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const match = {
    xlsx: /^xl\/worksheets\/sheet\d+\.xml$/,
    ods: /^content\.xml$/,
    odt: /^content\.xml$/,
    pptx: /^ppt\/slides\/slide\d+\.xml$/,
    epub: /\.x?html?$/i,
  }[ext];
  let bytes = 0,
    chars = 0;
  const read = (item) => {
    bytes += item.size;
    if (bytes > 12_000_000) fail("Document XML is too large.");
    return load(openZipEntry(buffer, item.name).toString(), { xml: true });
  };
  const strings = files.find((x) => x.name === "xl/sharedStrings.xml");
  let shared = [];
  if (ext === "xlsx" && strings) {
    const $ = read(strings);
    shared = $("si")
      .toArray()
      .map((el) => $(el).text());
  }
  const lines = [];
  const push = (value) => {
    chars += value.length + 1;
    if (chars > 12000000) fail("Document text too large.");
    lines.push(value);
  };
  for (const item of files.filter((x) => match.test(x.name))) {
    const $ = read(item);
    if (ext === "xlsx" || ext === "ods") {
      $(ext === "xlsx" ? "row" : "table\\:table-row").each((_, row) => {
        let line = "";
        $(row)
          .children()
          .each((i, cell) => {
            const c = $(cell);
            const val =
              c.attr("t") === "s"
                ? shared[Number(c.find("v").text())]
                : c.find("v").first().text() ||
                  c.text() ||
                  c.attr("office:value");
            line += (i ? "\t" : "") + (val || "");
            if (line.length > 12000000) fail("Row too large.");
          });
        push(line);
      });
    } else if (ext === "epub") {
      $("script,style,head").remove();
      push($.root().text());
    } else
      $(ext === "pptx" ? "a\\:t" : "text\\:p,text\\:h").each((_, el) => {
        push($(el).text());
      });
  }
  return lines.join("\n");
}
