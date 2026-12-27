
(() => {
  const cards = document.querySelectorAll('#research-map .home-flow-steps > li');
  const narrow = matchMedia('(max-width: 740px)');
  for (const [index, card] of Array.from(cards).entries()) {
    const heading = card.querySelector(':scope > h4');
    const links = card.querySelector(':scope > ul');
    if (!heading || !links) continue;

    const title = document.createElement('span');
    title.append(...heading.childNodes);
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'gp-group-toggle';
    links.id ||= 'gp-directory-links-' + (index + 1);
    toggle.setAttribute('aria-controls', links.id);
    heading.append(title);
    let expanded = false;

    function sync() {
      if (links.contains(document.activeElement)) expanded = true;
      if (narrow.matches && title.parentNode === heading) {
        title.replaceWith(toggle);
        toggle.append(title);
      } else if (!narrow.matches && toggle.parentNode === heading) {
        const retainFocus = document.activeElement === toggle;
        toggle.replaceWith(title);
        links.hidden = false;
        if (retainFocus) links.querySelector('a[href]')?.focus({preventScroll: true});
      }
      links.hidden = narrow.matches && !expanded;
      toggle.setAttribute('aria-expanded', String(!links.hidden));
    }
    toggle.addEventListener('click', () => {
      expanded = !expanded;
      sync();
    });
    narrow.addEventListener('change', sync);
    sync();
  }
})();

