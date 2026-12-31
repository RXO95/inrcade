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
  const tries = history.state?.recover ?? 0;
  if ((started && styled) || tries >= 2) return;

  // 'reload' asks the server and replaces whatever copy the browser kept.
  const arrives = (f) => fetch(f.src || f.href, { cache: 'reload' }).then((r) => r.ok && !r.headers.get('Content-Type')?.startsWith('text/html'), () => false);
  for (let i = 0; i < 8 && !(await Promise.all(files.map(arrives))).every(Boolean); i++) await new Promise((next) => setTimeout(next, 2000));
  history.replaceState({ ...history.state, recover: tries + 1 }, '');
  location.reload();
})();
