// Gets a visitor going again when the app's files didn't load. For a moment after a deploy, a page from one version can
// ask for a script of the other, and until
// 31 Dec 2026 browsers were told to keep the wrong answer for a year.
// A file of its own, because the security policy allows no inline scripts. It does nothing when the app has started.
(async () => {
  if (document.readyState !== 'complete') await new Promise((done) => addEventListener('load', done, { once: true }));
  const files = [...document.querySelectorAll('script[type="module"][src^="/assets/"], link[rel="stylesheet"][href^="/assets/"]')];
  const started = document.documentElement.dataset.app === 'started';
  // A refused stylesheet still counts as loaded: empty in some browsers, and an error to look into in Chrome.
  const hasRules = (link) => {
    try {
      return link.sheet.cssRules.length > 0;
    } catch {
      return false;
    }
  };
  const styled = files.every((f) => f.tagName !== 'LINK' || hasRules(f));
  if (started && styled) return;

  // 'reload' asks the server and replaces whatever copy the browser kept.
  const arrives = (f) => fetch(f.src || f.href, { cache: 'reload' }).then((r) => r.ok && !r.headers.get('Content-Type')?.startsWith('text/html'), () => false);
  const here = (await Promise.all(files.map(arrives))).every(Boolean);
  // Files that arrive should work after one reload. Files that don't belong to another version, and a page from before the
  // deploy asks for ones that are gone for good: wait a moment and get the page again rather than the files.
  const tries = history.state?.recover ?? 0;
  if (tries >= (here ? 2 : 8)) return;
  if (!here) await new Promise((next) => setTimeout(next, 1500));
  history.replaceState({ ...history.state, recover: tries + 1 }, '');
  location.reload();
})();
