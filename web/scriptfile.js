// Turning whatever the user hands us into clean script text.
// Handles pasted text, .txt / .md / .rtf-free plain files and Word .docx (read in the browser, no upload).

(function () {
  // Tidy pasted or loaded text: unify line breaks, drop markdown decoration,
  // collapse runs of blank lines. Each remaining non-empty line is one paragraph.
  function clean(text) {
    return String(text || "")
      .replace(/\r\n?/g, "\n")
      .replace(/\u00a0/g, " ")
      .replace(/[\u200b\ufeff]/g, "")
      .split("\n")
      .map((line) => line
        .replace(/^\s{0,3}#{1,6}\s+/, "")          // markdown headings
        .replace(/(\*\*|__)(.+?)\1/g, "$2")        // bold
        .replace(/^\s*[-*•]\s+/, "• ")             // bullets keep a dot
        .replace(/[ \t]+$/g, "")
        .replace(/^[ \t]+/g, ""))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  // --- tiny zip reader (enough for .docx) -------------------------------
  async function inflateRaw(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function readZipEntry(buffer, wanted) {
    const view = new DataView(buffer);
    // find "end of central directory" record
    let eocd = -1;
    for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 66000); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("Not a zip file");
    const count = view.getUint16(eocd + 10, true);
    let p = view.getUint32(eocd + 16, true);
    const dec = new TextDecoder();
    for (let n = 0; n < count; n++) {
      if (view.getUint32(p, true) !== 0x02014b50) break;
      const method = view.getUint16(p + 10, true);
      const compSize = view.getUint32(p + 20, true);
      const nameLen = view.getUint16(p + 28, true);
      const extraLen = view.getUint16(p + 30, true);
      const commentLen = view.getUint16(p + 32, true);
      const localOffset = view.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(buffer, p + 46, nameLen));
      if (name === wanted) {
        const lNameLen = view.getUint16(localOffset + 26, true);
        const lExtraLen = view.getUint16(localOffset + 28, true);
        const start = localOffset + 30 + lNameLen + lExtraLen;
        const data = new Uint8Array(buffer, start, compSize);
        if (method === 0) return data;
        if (method === 8) return inflateRaw(data);
        throw new Error("Unsupported compression");
      }
      p += 46 + nameLen + extraLen + commentLen;
    }
    throw new Error(wanted + " not found");
  }

  async function docxToText(buffer) {
    const xmlBytes = await readZipEntry(buffer, "word/document.xml");
    const xml = new TextDecoder().decode(xmlBytes);
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    const paras = doc.getElementsByTagNameNS(W, "p");
    const out = [];
    for (const p of paras) {
      let line = "";
      const walker = doc.createTreeWalker(p, NodeFilter.SHOW_ELEMENT);
      let node = walker.currentNode;
      while (node) {
        if (node.namespaceURI === W) {
          if (node.localName === "t") line += node.textContent;
          else if (node.localName === "tab") line += " ";
          else if (node.localName === "br" || node.localName === "cr") line += "\n";
        }
        node = walker.nextNode();
      }
      out.push(line);
    }
    return out.join("\n");
  }

  async function fileToText(file) {
    const name = (file.name || "").toLowerCase();
    if (name.endsWith(".docx")) return clean(await docxToText(await file.arrayBuffer()));
    if (name.endsWith(".doc") || name.endsWith(".pages") || name.endsWith(".pdf")) {
      throw new Error("This file type can't be read here. Save it as .docx or .txt, or copy the text and paste it.");
    }
    return clean(await file.text());
  }

  function titleOf(text) {
    const first = String(text || "").split("\n").find((l) => l.trim()) || "Untitled";
    return first.replace(/^•\s*/, "").slice(0, 60);
  }

  window.ScriptFile = { clean, fileToText, titleOf };
})();
