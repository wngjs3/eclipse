// Helpers shared by the service worker and the popup.

/** PDF-looking URLs: *.pdf, arXiv abs/pdf pages, and Chrome's local file PDFs. */
export function looksLikePaper(url) {
  if (!url) return false;
  try {
    const u = new URL(url);
    if (!/^(https?|file):$/.test(u.protocol)) return false;
    if (/\.pdf$/i.test(u.pathname)) return true;
    if (/(^|\.)arxiv\.org$/.test(u.hostname) && /^\/(abs|pdf)\//.test(u.pathname)) return true;
    return false;
  } catch {
    return false;
  }
}
