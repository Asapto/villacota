/* Villa Cottajolo — interactions */
(() => {
  'use strict';

  const isModifiedClick = (event) => event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

  /* ---------- Photos ----------
     Fichiers locaux dans /photos, nommés <identifiant>-<largeur>.jpg,
     en trois largeurs : 480, 960 et 1440 px.
     Pour remplacer une photo : garder le même nom de fichier.            */
  const WIDTHS = [480, 960, 1440];
  const nearest = (w) => WIDTHS.find((x) => x >= w) || WIDTHS[WIDTHS.length - 1];
  const url = (p, w) => `photos/${p.split('/')[1].replace(/\.jpg$/, '')}-${nearest(w)}.jpg`;
  const srcset = (p) => WIDTHS.map((w) => `${url(p, w)} ${w}w`).join(', ');
  const GALLERY_SIZES = 'auto, (min-width: 1336px) 415px, (width > 1000px) 31vw, 47vw';

  const hydrate = (img, p) => {
    img.loading = 'lazy';
    img.decoding = 'async';
    img.sizes = GALLERY_SIZES;
    img.srcset = srcset(p);
    img.src = url(p, 960);
    const done = () => img.classList.add('is-loaded');
    if (img.complete && img.naturalWidth) done();
    else img.addEventListener('load', done, { once: true });
  };

  /* ---------- Galerie ---------- */
  const PHOTOS = [
    ['m/04832260-6cec-4d9e-a20d-2178a5f32070', 'ext', 'La piscine et la villa vues du jardin', 'l'],
    ['h/f08b0662-5995-48bd-8eda-b78c56c1a0fb', 'ext', 'Le bassin de dix mètres'],
    ['h/bfc7a475-6e9b-40bb-8918-ca809fdc1152', 'int', 'Le salon'],
    ['m/f7fd690b-ebd8-4f9b-94de-bc2d4a17d030', 'ext', 'Le salon de jardin au bord de la piscine', 'l'],
    ['h/8659cd94-da1a-43be-819d-738e67c2370f', 'ch', 'Chambre 1'],
    ['h/a37d6065-dd4d-4072-8074-4ee718994e32', 'env', 'Coucher de soleil sur les montagnes'],
    ['m/90a96bed-fca5-4d6e-9bb0-15c526b2d546', 'ext', "La cuisine d'été sous la pergola"],
    ['m/b80c9e5c-97dc-414c-95b0-6e108d69ad83', 'int', 'La cuisine et la table à manger'],
    ['h/c01bf7d8-cbaf-45af-a79c-40a56ea9e478', 'ext', 'La terrasse et la piscine', 'l'],
    ['h/66c449e4-942b-4817-aeb7-7a8c63c394c5', 'ch', 'Chambre 3, lit king size'],
    ['m/17451d84-4435-4822-8aac-ebc20e6bc17c', 'ext', "La piscine au sel"],
    ['h/4e610034-9e70-4f41-b915-e7c44b97e059', 'env', 'Les agrumes du jardin'],
    ['h/32a05ac6-8988-4c29-b6cd-020604a33bcc', 'int', 'Le séjour'],
    ['h/31df0da5-7ea5-4347-9180-427eb6a87bc7', 'ext', 'Vue d’ensemble de la propriété', 'l'],
    ['h/837e4982-2617-4ed5-9e3e-04c33f08093b', 'ch', 'Chambre 2'],
    ['h/78f842b4-a5d7-49d6-bd42-2a5f369634d2', 'ext', 'Le bar de la cuisine d’été'],
    ['x/eedca414-2a60-46d2-a365-2f79cf132fa2.jpg', 'env', 'Ciel du soir à Ghisonaccia'],
    ['m/0e90d86f-8d3b-46e0-90c9-023a1dfbb669', 'int', 'La cuisine équipée'],
    ['h/64735d72-0f2b-45f0-be25-596eb3412666', 'ext', 'Chaises longues au bord du bassin'],
    ['h/da441b10-187a-47d1-8f47-bf97c155b19b', 'ch', 'Chambre 4'],
    ['h/f232b05a-f323-477a-8724-414aaa3641ce', 'ext', "La cuisine d'été ouverte sur la piscine", 'l'],
    ['x/686c5de7-646b-4e11-af4a-5330afd9a1e4.jpg', 'env', 'Les vélos à disposition'],
    ['h/9d6d672b-1339-4d98-8e7e-53ecc4564622', 'int', 'Le coin repas'],
    ['h/d593ce18-f8e9-49a3-bc1d-9d970a5b84dd', 'ext', 'La piscine depuis le jardin'],
    ['h/70355a56-78bf-44b8-b8af-43cf64c97d76', 'ch', 'Chambre 5, lits superposés'],
    ['x/5033a5eb-8008-495b-a329-99ab8eea50a5.jpg', 'env', 'L’olivier du jardin'],
    ['m/2f62a7f3-8585-4582-bf1f-f43862c46d92', 'int', 'Salle de bain'],
    ['h/bf86f2f8-a034-4b20-b0b6-799f6556c643', 'ext', 'La pergola'],
    ['h/7c28f2e8-4246-4066-872d-e6a895f21aa4', 'env', 'Fin de journée sur la plaine'],
    ['h/2170111d-b65a-421e-8a57-4d37a256f65d', 'int', 'Seconde salle de bain', 'l'],
  ];

  const gallery = document.getElementById('gallery');
  const moreBtn = document.getElementById('galleryMore');
  const FIRST = 9; // nombre de photos affichées avant « Afficher toutes les photos »
  let visible = PHOTOS.map((_, i) => i);
  let curFilter = 'all';
  let expanded = false;

  const renderGallery = (filter = curFilter) => {
    if (filter !== curFilter) expanded = false;
    curFilter = filter;
    visible = PHOTOS.map((ph, i) => (filter === 'all' || ph[1] === filter ? i : -1)).filter((i) => i >= 0);
    const shown = expanded ? visible : visible.slice(0, FIRST);
    moreBtn.hidden = expanded || visible.length <= FIRST;
    moreBtn.textContent = `Afficher les ${visible.length} photos`;
    gallery.innerHTML = '';
    shown.forEach((i, n) => {
      const [p, , alt, shape] = PHOTOS[i];
      const b = document.createElement('button');
      b.className = 'shot' + (shape === 'l' ? ' shot--l' : '');
      b.type = 'button';
      b.setAttribute('aria-label', `Agrandir : ${alt}`);
      b.style.setProperty('--d', `${Math.min(n, 8) * 40}ms`);
      const img = document.createElement('img');
      img.alt = alt;
      b.appendChild(img);
      b.addEventListener('click', () => openLb(visible.indexOf(i)));
      gallery.appendChild(b);
      hydrate(img, p);
    });
  };
  renderGallery();
  moreBtn.addEventListener('click', () => {
    expanded = true;
    renderGallery();
    gallery.children[FIRST]?.focus();
  });

  const filters = document.querySelector('.filters');
  const filterButtons = filters.querySelectorAll('.pill');
  filterButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      filterButtons.forEach((b) => {
        const on = b === btn;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      renderGallery(btn.dataset.filter);
    });
  });
  filters.hidden = false;

  /* ---------- Lightbox ---------- */
  const lb = document.getElementById('lb');
  const lbImg = document.getElementById('lbImg');
  const lbCap = document.getElementById('lbCap');
  let cur = 0;
  let list = visible;

  const showLb = () => {
    const [p, , alt] = PHOTOS[list[cur]];
    lbImg.classList.remove('is-loaded');
    lbImg.srcset = '';
    lbImg.src = url(p, 1440);
    lbImg.alt = alt;
    lbCap.textContent = `${alt} — ${cur + 1} / ${list.length}`;
    // précharge la suivante
    const nxt = PHOTOS[list[(cur + 1) % list.length]];
    new Image().src = url(nxt[0], 1440);
  };
  lbImg.addEventListener('load', () => lbImg.classList.add('is-loaded'));

  function openLb(n, custom) {
    list = custom || visible;
    cur = Math.max(0, n);
    showLb();
    if (!lb.open) lb.showModal();
  }
  const step = (d) => { cur = (cur + d + list.length) % list.length; showLb(); };

  document.getElementById('lbPrev').addEventListener('click', () => step(-1));
  document.getElementById('lbNext').addEventListener('click', () => step(1));
  document.getElementById('lbClose').addEventListener('click', () => lb.close());
  lb.addEventListener('click', (e) => { if (e.target === lb) lb.close(); });
  lb.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
  });
  let tx = null;
  lb.addEventListener('touchstart', (e) => { tx = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener('touchend', (e) => {
    if (tx === null) return;
    const dx = e.changedTouches[0].clientX - tx;
    if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
    tx = null;
  });

  // Vignettes hors galerie (villa, chambres) : ouvrent la photo en grand
  document.querySelectorAll('[data-open]').forEach((a) => {
    a.addEventListener('click', (event) => {
      if (isModifiedClick(event)) return;
      event.preventDefault();
      const all = PHOTOS.map((_, i) => i);
      let idx = PHOTOS.findIndex((ph) => ph[0] === a.dataset.open);
      if (idx < 0) {
        PHOTOS.push([a.dataset.open, 'hidden', a.querySelector('img')?.alt || '']);
        idx = PHOTOS.length - 1;
        all.push(idx);
      }
      openLb(all.indexOf(idx), all);
    });
  });

  /* ---------- Navigation ---------- */
  const nav = document.getElementById('nav');
  const toggle = document.getElementById('navToggle');
  const links = document.getElementById('navLinks');
  const hero = document.querySelector('.hero');
  const mobileNav = matchMedia('(max-width: 900px)');
  const menuOpen = () => nav.classList.contains('is-open');

  const onScroll = () => {
    nav.classList.toggle('is-solid', window.scrollY > (hero.offsetHeight - 120));
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const setMenu = (open) => {
    nav.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
  };
  toggle.addEventListener('click', () => {
    const open = !menuOpen();
    setMenu(open);
    if (open) links.querySelector('a')?.focus();
  });
  nav.addEventListener('click', (event) => {
    const link = event.target.closest('a[href]');
    if (!link || !menuOpen() || isModifiedClick(event)) return;

    setMenu(false);
    const href = link.getAttribute('href');
    const destination = href.startsWith('#') && document.getElementById(href.slice(1));
    if (!destination) return;

    if (!destination.hasAttribute('tabindex')) {
      destination.setAttribute('tabindex', '-1');
      destination.addEventListener('blur', () => destination.removeAttribute('tabindex'), { once: true });
    }
    destination.focus({ preventScroll: true });
  });
  document.addEventListener('click', (event) => {
    if (menuOpen() && !nav.contains(event.target)) setMenu(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !menuOpen()) return;
    setMenu(false);
    toggle.focus();
  });
  mobileNav.addEventListener('change', () => setMenu(false));
  nav.classList.add('nav--enhanced');

  /* ---------- Rail des chambres ---------- */
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const rail = document.getElementById('rail');
  const railStep = () => (rail.querySelector('.room')?.offsetWidth || 300) + 20;
  const scrollRail = (direction) => rail.scrollBy({
    left: direction * railStep(),
    behavior: reducedMotion.matches ? 'auto' : 'smooth',
  });
  document.getElementById('railPrev').addEventListener('click', () => scrollRail(-1));
  document.getElementById('railNext').addEventListener('click', () => scrollRail(1));
  document.querySelector('.rail__nav').hidden = false;

  /* ---------- Apparition au défilement ---------- */
  const reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && !reducedMotion.matches) {
    document.documentElement.classList.add('has-reveal');
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    reveals.forEach((el) => {
      const sibs = [...el.parentElement.children].filter((c) => c.classList.contains('reveal'));
      el.style.setProperty('--d', `${Math.min(sibs.indexOf(el), 5) * 70}ms`);
      io.observe(el);
    });
  }

  document.getElementById('year').textContent = new Date().getFullYear();
})();
