/* Villa Cottajolo — visite en photos */
(() => {
  'use strict';

  const opener = document.getElementById('tour-open');
  const dialog = document.getElementById('villa-tour');
  if (!opener || typeof dialog?.showModal !== 'function') return;

  const close = document.getElementById('tour-close');
  const groups = document.getElementById('tour-groups');
  const thumbnails = document.getElementById('tour-scenes');
  const photoWrap = document.getElementById('tour-photo-wrap');
  const photo = document.getElementById('tour-image');
  const hotspots = document.getElementById('tour-hotspots');
  const photoError = document.getElementById('tour-error');
  const title = document.getElementById('tour-title');
  const description = document.getElementById('tour-description');
  const count = document.getElementById('tour-count');
  const previous = document.getElementById('tour-previous');
  const next = document.getElementById('tour-next');
  const announcement = document.getElementById('tour-announce');

  const tour = [
    { name: 'Extérieur', scenes: [
      { id: 'overview', name: 'Vue d’ensemble', photos: [
        { id: '31df0da5-7ea5-4347-9180-427eb6a87bc7', alt: 'Vue en hauteur de la villa, de la piscine et des montagnes',
          description: 'La villa, la piscine et la terrasse, face aux montagnes corses.', hotspots: [
            { scene: 'pool', name: 'Piscine', x: 54, y: 67 },
            { scene: 'terrace', name: 'Terrasse', x: 77, y: 57 },
          ] },
      ] },
      { id: 'pool', name: 'Piscine', photos: [
        { id: 'c01bf7d8-cbaf-45af-a79c-40a56ea9e478', alt: 'La piscine et ses chaises longues devant la façade',
          description: 'Le bassin au sel de dix mètres longe la terrasse de la villa.' },
        { id: '64735d72-0f2b-45f0-be25-596eb3412666', alt: 'La piscine vue depuis son bord, face à la pergola',
          description: 'Depuis le bord du bassin, on aperçoit la pergola à l’autre bout de la piscine.' },
      ] },
      { id: 'terrace', name: 'Terrasse', photos: [
        { id: 'f7fd690b-ebd8-4f9b-94de-bc2d4a17d030', alt: 'Canapés de jardin sous la terrasse couverte, près du bassin',
          description: 'Le salon de jardin donne sur la piscine et les montagnes.' },
      ] },
      { id: 'summer-kitchen', name: 'Cuisine d’été', photos: [
        { id: 'f232b05a-f323-477a-8724-414aaa3641ce', alt: 'La grande table de la cuisine d’été, sous la pergola',
          description: 'Une grande table sous la pergola pour prendre les repas au bord de la piscine.' },
        { id: '78f842b4-a5d7-49d6-bd42-2a5f369634d2', alt: 'Le bar de la cuisine d’été et ses tabourets',
          description: 'Le comptoir du bar, sous la même pergola.' },
      ] },
      { id: 'garden', name: 'Jardin', photos: [
        { id: '5033a5eb-8008-495b-a329-99ab8eea50a5', alt: 'Un olivier au milieu de la pelouse',
          description: 'L’olivier dans le jardin de la villa.' },
      ] },
    ] },
    { name: 'Pièces de vie', scenes: [
      { id: 'living-room', name: 'Salon', photos: [
        { id: 'bfc7a475-6e9b-40bb-8918-ca809fdc1152', alt: 'Le salon, avec ses canapés et sa table basse',
          description: 'Un espace pour se retrouver autour de la table basse.' },
        { id: '32a05ac6-8988-4c29-b6cd-020604a33bcc', alt: 'Autre vue du salon, côté télévision',
          description: 'Le salon vu depuis l’autre côté du canapé.' },
      ] },
      { id: 'kitchen', name: 'Cuisine et repas', photos: [
        { id: 'b80c9e5c-97dc-414c-95b0-6e108d69ad83', alt: 'La table à manger devant la cuisine ouverte',
          description: 'La grande table en bois et la cuisine ouverte.' },
        { id: '0e90d86f-8d3b-46e0-90c9-023a1dfbb669', alt: 'Le plan de travail et les équipements de la cuisine',
          description: 'La cuisine équipée, vue de près depuis le plan de travail.' },
      ] },
    ] },
    { name: 'Chambres', scenes: [
      { id: 'bedroom-1', name: 'Chambre 1', photos: [
        { id: '8659cd94-da1a-43be-819d-738e67c2370f', alt: 'Lit double avec un banc vert au pied du lit', description: 'Un lit double.' },
      ] },
      { id: 'bedroom-2', name: 'Chambre 2', photos: [
        { id: '837e4982-2617-4ed5-9e3e-04c33f08093b', alt: 'Lit double devant un mur terracotta', description: 'Un lit double.' },
      ] },
      { id: 'bedroom-3', name: 'Chambre 3', photos: [
        { id: '66c449e4-942b-4817-aeb7-7a8c63c394c5', alt: 'Grand lit avec une tête en bois tressé', description: 'Un lit king size.' },
      ] },
      { id: 'bedroom-4', name: 'Chambre 4', photos: [
        { id: 'da441b10-187a-47d1-8f47-bf97c155b19b', alt: 'Lit double et lampes de chevet sur fond ocre', description: 'Un lit double.' },
      ] },
      { id: 'bedroom-5', name: 'Chambre 5', photos: [
        { id: '70355a56-78bf-44b8-b8af-43cf64c97d76', alt: 'Deux lits superposés dans la cinquième chambre', description: 'Des lits superposés.' },
      ] },
    ] },
    { name: 'Salles de bain', scenes: [
      { id: 'bathroom-1', name: 'Salle de bain 1', photos: [
        { id: '2f62a7f3-8585-4582-bf1f-f43862c46d92', alt: 'Première salle de bain, avec douche vitrée et baignoire',
          description: 'La première salle de bain de la villa.' },
      ] },
      { id: 'bathroom-2', name: 'Salle de bain 2', photos: [
        { id: '2170111d-b65a-421e-8a57-4d37a256f65d', alt: 'Seconde salle de bain, avec douche vitrée et meuble vasque',
          description: 'La seconde salle de bain de la villa.' },
      ] },
    ] },
  ];

  const views = tour.flatMap((group, groupIndex) => group.scenes.flatMap((scene) =>
    scene.photos.map((image, angle) => ({ groupIndex, scene, image, angle }))));
  const widths = [480, 960, 1440];
  const asset = (id, width) => `photos/${id}-${width}.jpg`;
  let selectedView = 0;
  let selectedGroup = -1;

  const buttons = tour.map((group, groupIndex) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pill tour__group';
    button.textContent = group.name;
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      if (groupIndex !== selectedGroup) showView(views.findIndex((view) => view.groupIndex === groupIndex));
    });
    groups.append(button);
    return button;
  });

  function setPressed(button, pressed) {
    button.setAttribute('aria-pressed', String(pressed));
    button.classList.toggle('is-on', pressed);
  }

  function selectScene(sceneId) {
    showView(views.findIndex((view) => view.scene.id === sceneId));
  }

  function renderThumbnails(groupIndex) {
    const items = tour[groupIndex].scenes.map((scene) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tour__scene';
      button.dataset.scene = scene.id;

      const thumbnail = document.createElement('img');
      thumbnail.alt = '';
      thumbnail.loading = 'lazy';
      thumbnail.decoding = 'async';
      thumbnail.src = asset(scene.photos[0].id, 480);

      const label = document.createElement('span');
      label.textContent = scene.name;
      button.append(thumbnail, label);
      button.addEventListener('click', () => selectScene(scene.id));
      return button;
    });
    thumbnails.replaceChildren(...items);
    thumbnails.scrollTop = 0;
    thumbnails.scrollLeft = 0;
  }

  function renderHotspots(points = []) {
    hotspots.replaceChildren(...points.map((point) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tour__hotspot';
      button.setAttribute('aria-label', point.name);
      button.style.setProperty('--x', `${point.x}%`);
      button.style.setProperty('--y', `${point.y}%`);
      const label = document.createElement('span');
      label.className = 'tour__hotspot-label';
      label.textContent = point.name;
      button.append(label);
      button.addEventListener('click', () => {
        selectScene(point.scene);
        title.focus();
      });
      return button;
    }));
  }

  function finishPhoto(loaded) {
    photoWrap.setAttribute('aria-busy', 'false');
    photoWrap.classList.remove('is-loading');
    photoWrap.classList.toggle('is-unavailable', !loaded);
    photo.hidden = !loaded;
    if (photoError) photoError.hidden = loaded;

    if (!loaded) {
      hotspots.replaceChildren();
      if (!photoError) announcement.textContent = `${title.textContent}. La photo est momentanément indisponible.`;
    }
    hotspots.hidden = !loaded || !hotspots.childElementCount;
  }

  function showView(index) {
    if (index < 0 || index >= views.length) return;
    selectedView = index;
    const { groupIndex, scene, image, angle } = views[index];
    if (selectedGroup !== groupIndex) {
      selectedGroup = groupIndex;
      buttons.forEach((button, i) => setPressed(button, i === groupIndex));
      renderThumbnails(groupIndex);
    }
    for (const button of thumbnails.children) setPressed(button, button.dataset.scene === scene.id);

    title.textContent = scene.name;
    description.textContent = image.description;
    count.textContent = `Vue ${index + 1} sur ${views.length}`;
    const angleNotice = scene.photos.length > 1 ? ` Angle ${angle + 1} sur ${scene.photos.length}.` : '';
    announcement.textContent = `${scene.name}.${angleNotice} ${count.textContent}.`;

    renderHotspots(image.hotspots);
    hotspots.hidden = true;
    photoWrap.setAttribute('aria-busy', 'true');
    photoWrap.classList.add('is-loading');
    photoWrap.classList.remove('is-unavailable');
    if (photoError) photoError.hidden = true;
    photo.hidden = false;
    photo.alt = image.alt;
    photo.sizes = '(min-width: 1280px) 920px, (min-width: 950px) 67vw, calc(100vw - 32px)';
    photo.srcset = widths.map((width) => `${asset(image.id, width)} ${width}w`).join(', ');
    photo.src = asset(image.id, 960);
    if (photo.complete && photo.naturalWidth && photo.currentSrc.includes(image.id)) finishPhoto(true);
  }

  function step(direction) {
    showView((selectedView + direction + views.length) % views.length);
  }

  const isCurrentPhoto = () => (photo.currentSrc || photo.src).includes(views[selectedView].image.id);
  photo.addEventListener('load', () => { if (isCurrentPhoto()) finishPhoto(true); });
  photo.addEventListener('error', () => { if (isCurrentPhoto()) finishPhoto(false); });
  title.tabIndex = -1;
  opener.addEventListener('click', () => {
    if (dialog.open) return;
    dialog.showModal();
    dialog.scrollTop = 0;
    showView(0);
    close.focus({ preventScroll: true });
  });
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => opener.focus({ preventScroll: true }));
  previous.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  dialog.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    step(event.key === 'ArrowLeft' ? -1 : 1);
  });

  opener.hidden = false;
})();
