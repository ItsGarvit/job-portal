// Dynamic header: compacts after a little scrolling, hides on scroll down,
// reappears on scroll up, and shows a reading-progress bar.
(function () {
  const header = document.querySelector('header.top');
  if (!header) return;

  const bar = document.createElement('div');
  bar.className = 'scroll-progress';
  bar.setAttribute('aria-hidden', 'true');
  header.appendChild(bar);

  const COMPACT_AT = 24;   // px scrolled before the header shrinks
  const HIDE_AFTER = 160;  // px scrolled before it may hide
  const DELTA = 6;         // ignore tiny scroll jitters
  let lastY = window.scrollY;
  let ticking = false;

  function menuIsOpen() {
    return document.body.classList.contains('nav-open') ||
      header.querySelector('details[open]') ||
      header.contains(document.activeElement) && document.activeElement.matches('input, button[aria-expanded="true"]');
  }

  function update() {
    ticking = false;
    const y = Math.max(window.scrollY, 0);
    const max = document.documentElement.scrollHeight - window.innerHeight;

    header.classList.toggle('is-scrolled', y > COMPACT_AT);
    bar.style.transform = 'scaleX(' + (max > 0 ? Math.min(y / max, 1) : 0) + ')';

    if (Math.abs(y - lastY) >= DELTA) {
      const goingDown = y > lastY;
      header.classList.toggle('is-hidden', goingDown && y > HIDE_AFTER && !menuIsOpen());
      lastY = y;
    }
    if (y <= COMPACT_AT) header.classList.remove('is-hidden');
  }

  function request() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  }

  window.addEventListener('scroll', request, { passive: true });
  window.addEventListener('resize', request);
  // Keyboard users tabbing into the header should always see it.
  header.addEventListener('focusin', () => header.classList.remove('is-hidden'));
  window.addEventListener('hashchange', () => header.classList.remove('is-hidden'));
  update();
})();
