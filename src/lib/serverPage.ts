// The Worker puts each page's main content in the HTML (worker/meta.ts). React clears it when it starts, so it is kept
// here and shown again until the catalogue has loaded: visitors read real prices instead of grey placeholders.
const el = document.getElementById('server-page');
const first = el ? { path: window.location.pathname, html: el.innerHTML } : null;

/** The HTML the visit arrived with, if it was for `path`. */
export const serverPage = (path: string) => (first?.path === path ? first.html : null);
