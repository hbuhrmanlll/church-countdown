// Turn a PDF into pictures, one per page, using Mozilla's PDF reader (pdf.js),
// which ships with Jericho in js/vendor/pdfjs. It loads only when you import a PDF.

let libP = null;
function lib() {
  if (!libP) {
    const base = new URL('./vendor/pdfjs/', import.meta.url);
    libP = import(new URL('pdf.min.mjs', base).href).then((m) => {
      m.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', base).href;
      return { m, fonts: new URL('standard_fonts/', base).href };
    });
  }
  return libP;
}

export async function openPdf(file) {
  const { m, fonts } = await lib();
  let doc, task;
  try {
    task = m.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, standardFontDataUrl: fonts, enableXfa: false });
    doc = await task.promise;
  } catch (e) {
    if (e && e.name === 'PasswordException') throw Object.assign(new Error('That PDF has a password. Save a copy without one, then try again.'), { friendly: true });
    throw Object.assign(new Error('That PDF couldn’t be opened. It may be damaged.'), { friendly: true });
  }
  const first = await doc.getPage(1);
  const v1 = first.getViewport({ scale: 1 });
  return {
    count: doc.numPages,
    notes: [],
    ratio: v1.width / v1.height,
    async render(index, width = 1920) {
      const page = await doc.getPage(index + 1);
      const base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: width / base.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
      const g = canvas.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: g, canvas, viewport: vp }).promise;
      page.cleanup();
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/webp', 0.92));
      return { blob, hidden: false, width: canvas.width, height: canvas.height };
    },
    close: () => { try { task.destroy(); } catch { /* already closed */ } },
  };
}
