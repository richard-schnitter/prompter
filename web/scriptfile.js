// Turning whatever the user hands us into clean script text.
// Handles pasted text, .txt / .md files, Word .docx and PDF (all read on the device, nothing is uploaded).
// Only text is taken: pictures, shapes and charts in a document are skipped.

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

  // --- PDF: text only (pictures, shapes and charts are ignored) ---------
  let pdfjs = null;
  async function loadPdfJs() {
    if (!pdfjs) {
      try {
        pdfjs = await import(new URL("vendor/pdfjs/pdf.min.mjs", document.baseURI).href);
      } catch {
        throw new Error("Couldn't load the PDF reader. Check the internet connection and try again.");
      }
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("vendor/pdfjs/pdf.worker.min.mjs", document.baseURI).href;
    }
    return pdfjs;
  }

  const PAGE_NUMBER = /^\s*(page\s*)?\d{1,4}(\s*(of|\/)\s*\d{1,4})?\s*$/i;

  async function pdfToText(buffer) {
    const lib = await loadPdfJs();
    let pdf;
    try {
      pdf = await lib.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false }).promise;
    } catch (err) {
      if (err && err.name === "PasswordException") throw new Error("This PDF is password protected. Open it, copy the text and paste it instead.");
      throw new Error("Couldn't read that PDF.");
    }
    const paragraphs = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      // 1. rebuild visual lines
      const lines = [];
      let cur = { text: "", y: null };
      for (const it of content.items) {
        if (typeof it.str !== "string") continue;
        if (cur.y === null && it.str.trim()) cur.y = it.transform[5];
        cur.text += it.str;
        if (it.hasEOL) { lines.push(cur); cur = { text: "", y: null }; }
      }
      lines.push(cur);
      const real = lines.filter((l) => l.text.trim() && l.y !== null && !PAGE_NUMBER.test(l.text));
      // 2. lines close together belong to one paragraph; a bigger gap starts a new one
      const gaps = [];
      for (let i = 1; i < real.length; i++) { const g = real[i - 1].y - real[i].y; if (g > 0) gaps.push(g); }
      gaps.sort((a, b) => a - b);
      const usual = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;
      let para = "";
      real.forEach((line, i) => {
        const text = line.text.replace(/\s+/g, " ").trim();
        const gap = i ? real[i - 1].y - line.y : 0;
        const newPara = i === 0 || gap <= 0 || gap > usual * 1.45;
        if (newPara) {
          if (para) paragraphs.push(para);
          para = text;
        } else if (/[A-Za-z]-$/.test(para) && /^[a-z]/.test(text)) {
          para = para.slice(0, -1) + text;   // re-join a word split across lines
        } else {
          para += " " + text;
        }
      });
      if (para) paragraphs.push(para);
    }
    if (!paragraphs.length) {
      throw new Error("This PDF is a scanned picture, so there's no text in it to read. Copy the text from the original document instead.");
    }
    return paragraphs.join("\n");
  }

  async function fileToText(file) {
    const name = (file.name || "").toLowerCase();
    if (name.endsWith(".docx")) return clean(await docxToText(await file.arrayBuffer()));
    if (name.endsWith(".pdf") || file.type === "application/pdf") return clean(await pdfToText(await file.arrayBuffer()));
    if (name.endsWith(".doc") || name.endsWith(".pages")) {
      throw new Error("Older .doc and Pages files can't be read here. Save it as .docx or PDF, or copy the text and paste it.");
    }
    return clean(await file.text());
  }

  function titleOf(text) {
    const first = String(text || "").split("\n").find((l) => l.trim()) || "Untitled";
    return first.replace(/^•\s*/, "").slice(0, 60);
  }

  window.ScriptFile = { clean, fileToText, titleOf };
})();
