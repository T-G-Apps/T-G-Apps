// The "Show Ad" player. The videos have no writing in them: this script draws
// the words on top, in the language chosen on the page, in step with the video.
// Texts: videos/text/<language>.json. Positions are in a 1080 x 1920 frame.
// The sound (narrator and music) is a separate file per language, played beside
// the muted video: videos/voices/<language>/<game>.m4a. The game screens in the
// videos are English; in other languages the page's own pictures of the same
// scenes go over them: videos/screens/<language>/<game>_<scene>.webp.
(function () {
  const TEXT_VERSION = '3';
  const PICTURE_VERSION = '3';
  const VOICE_VERSION = '2';
  const modal = document.getElementById('trailerModal');
  const box = document.getElementById('trailerBox');
  const video = document.getElementById('trailerVideo');
  const stage = document.getElementById('trailerStage');
  const closeButton = document.getElementById('trailerClose');
  const playButton = document.getElementById('trailerPlay');
  const muteButton = document.getElementById('trailerMute');
  const seek = document.getElementById('trailerSeek');
  const notice = document.getElementById('trailerNotice');
  const voice = new Audio();
  voice.preload = 'auto';
  const texts = {};
  let paused = [];
  let opener = null;
  let game = '';
  let shown = '';
  let parts = [];
  let frame = 0;
  let scrubbing = false;
  let voiceLanguage = '';
  let lastSync = 0;
  let sceneLanguage = 'en';
  let idleTimer = 0;

  const clamp = function (x) { return Math.min(Math.max(x, 0), 1); };
  const ease = function (x) { return 1 - Math.pow(1 - clamp(x), 3); };
  const back = function (x) { const u = clamp(x) - 1; return 1 + 2.2 * u * u * u + 1.2 * u * u; };

  function language() { return (document.documentElement.lang || 'en').replace('-', '_'); }

  function loadTexts(code) {
    if (texts[code]) return;
    texts[code] = 'loading';
    fetch('videos/text/' + code + '.json?v=' + TEXT_VERSION).then(function (response) {
      if (!response.ok) throw new Error(response.status);
      return response.json();
    }).then(function (table) { texts[code] = table; }).catch(function () {
      // Try again in a moment; English shows meanwhile if it is here.
      setTimeout(function () { texts[code] = null; }, 3000);
    });
  }

  function currentTexts() {
    const code = language();
    loadTexts(code);
    if (texts[code] && texts[code].games) return [code, texts[code]];
    if (code !== 'en' && texts.en && texts.en.games && texts[code] === null) return ['en', texts.en];
    return null;
  }

  function loadVoice() {
    voiceLanguage = language();
    voice.src = 'videos/voices/' + voiceLanguage + '/' + game + '.m4a?v=' + VOICE_VERSION;
  }

  function playVoice() {
    const playing = voice.play();
    if (playing) playing.catch(function () {});
  }

  // Keeps the sound with the picture: it waits while the video loads, and
  // jumps to the video's place after a skip or if the two drift apart.
  function keepVoiceInStep() {
    if (voiceLanguage !== language()) loadVoice();
    const running = !video.paused && !video.seeking && video.readyState > 2 && !scrubbing;
    if (!running) { if (!voice.paused && video.currentTime > 0) voice.pause(); return; }
    const now = performance.now();
    if (voice.readyState > 0 && now - lastSync > 1000 && Math.abs(voice.currentTime - video.currentTime) > (voice.paused ? 0.05 : 0.25)) {
      lastSync = now;
      voice.currentTime = video.currentTime;
    }
    if (voice.paused && !voice.ended) playVoice();
  }

  // Card suits: drawn as text (never emoji), with the rank kept beside the suit.
  function writeText(element, text) {
    element.textContent = '';
    text.split(/([♠♥♦♣]\s?(?:10|[2-9AKQJ]))/).forEach(function (piece) {
      if (/^[♠♥♦♣]/.test(piece)) {
        const card = document.createElement('span');
        card.className = 'trailer-card';
        const suit = document.createElement('span');
        if (/[♥♦]/.test(piece[0])) suit.className = 'trailer-red';
        suit.textContent = piece[0] + '\uFE0E';
        card.append(suit, piece.slice(1));
        element.append(card);
      } else if (piece) {
        element.append(piece);
      }
    });
  }

  function add(parent, className, text) {
    const element = document.createElement('div');
    element.className = className;
    if (text !== undefined) {
      if (/[♠♥♦♣]/.test(text)) writeText(element, text);
      else element.textContent = text;
      // The dark outline behind the letters is a copy of the text (see the CSS).
      element.dataset.text = text;
    }
    parent.append(element);
    return element;
  }

  function place(element, x, y, width, height) {
    element.style.left = x + 'px';
    element.style.top = y + 'px';
    element.style.width = width + 'px';
    if (height) element.style.height = height + 'px';
  }

  // Shrinks the text, all sizes together, until it fits its box.
  function fit(container, items, maxHeight) {
    for (let scale = 1; scale > 0.35; scale -= 0.04) {
      items.forEach(function (item) { item[0].style.fontSize = Math.round(item[1] * scale) + 'px'; });
      const fits = items.every(function (item) {
        const size = item[1] * scale;
        const lines = Math.round(item[0].offsetHeight / (size * item[3]));
        return item[0].scrollWidth <= item[0].clientWidth + 1 && lines <= item[2];
      });
      if (fits && container.offsetHeight <= maxHeight) return;
    }
  }

  function show(element, opacity, transform) {
    element.style.opacity = opacity;
    element.style.transform = transform || 'none';
  }

  function heads(title, detail, bottom) {
    const group = add(stage, 'trailer-heads');
    place(group, 65, 390, 950);
    const h = add(group, 'trailer-title trailer-gold', title);
    const s = add(group, 'trailer-sub', detail);
    fit(group, [[h, 84, 2, 1.12], [s, 50, 2, 1.18]], bottom - 390);
    parts.push(function (time) {
      show(h, ease(time / 0.2), 'scale(' + (0.6 + 0.4 * back(time / 0.35)) + ')');
      show(s, ease((time - 0.2) / 0.3));
    });
  }

  const pictures = {};
  function picture(url) {
    if (!pictures[url]) { pictures[url] = new Image(); pictures[url].src = url + '?v=' + PICTURE_VERSION; }
    return pictures[url];
  }
  const isReady = function (image) { return image.complete && image.naturalWidth > 0; };
  function screenPicture(scene) { return picture('videos/screens/' + sceneLanguage + '/' + game + '_' + scene + '.webp'); }
  function loadPictures() {
    sceneLanguage = language();
    if (sceneLanguage === 'en') return;
    ['during', 'showdown'].forEach(screenPicture);
  }

  // A phone showing one of the game's screens, exactly over the one in the
  // video. Hidden (the video's own shows) until its picture is here.
  function phone(scene, width, move) {
    const element = add(stage, 'trailer-phone');
    const image = screenPicture(scene).cloneNode();
    element.append(image);
    place(element, 540 - 332, 960 - 638, 664, 1276);
    parts.push(function (time) {
      const at = move(time);
      image.style.transform = 'scale(' + (1 + 0.004 * time) + ')';
      show(element, isReady(image) ? (at.opacity === undefined ? 1 : at.opacity) : 0, 'translate(' + (at.x - 540) + 'px,' + (at.y - 960) + 'px) rotate(' + (at.turn || 0) + 'deg) scale(' + width / 754 + ')');
    });
    return image;
  }

  // A scene drawn completely by the page: background, then what is added to it.
  function pageScene(app, needed) {
    const back = add(stage, 'trailer-back');
    place(back, 0, 0, 1080, 1920);
    const image = picture('videos/art/back_' + app + '.webp').cloneNode();
    back.append(image);
    const ready = function () { return isReady(image) && needed.every(isReady); };
    const group = add(stage, 'trailer-page');
    place(group, 0, 0, 1080, 1920);
    parts.push(function () { back.style.visibility = group.style.visibility = ready() ? 'visible' : 'hidden'; });
    return group;
  }

  function max(group, app, x, height) {
    const adult = app === 'casino';
    const image = picture('videos/art/max_' + (adult ? 'adult' : 'kid') + '.webp').cloneNode();
    const width = height * (adult ? 682 / 997 : 748 / 900);
    image.className = 'trailer-max';
    group.append(image);
    place(image, x - width / 2, 1890 - height, width, height);
    parts.push(function (time) { show(image, ease(time / 0.4), 'translateY(' + 6 * Math.sin(time * 4) + 'px)'); });
  }

  function robotScene(item, x, height) {
    const group = pageScene(item.app, [screenPicture('showdown'), picture('videos/art/max_' + (item.app === 'casino' ? 'adult' : 'kid') + '.webp')]);
    phone('showdown', 754, function (time) { return { x: x, y: 1296 + (1 - ease(time / 0.35)) * 900 }; });
    group.append(stage.lastElementChild);
    max(group, item.app, item.app === 'casino' || x < 540 ? 830 : 850, height);
  }

  function glassScene(item) {
    const group = pageScene(item.app, [screenPicture('during'), screenPicture('glass'), picture('videos/art/detective.webp')]);
    const card = add(group, 'trailer-glass');
    place(card, 71, 668, 938, 1024);
    const looks = ['during', 'glass'].map(function (scene) {
      const image = screenPicture(scene).cloneNode();
      card.append(image);
      image.style.top = -item.y0 * 920 / 640 + 'px';
      return image;
    });
    const badge = picture('videos/art/detective.webp').cloneNode();
    badge.className = 'trailer-max';
    group.append(badge);
    place(badge, 880 - 238, (item.low ? 1690 : 790) - 238, 476, 476);
    parts.push(function (time) {
      show(card, 1, 'translateY(' + (1 - ease(time / 0.35)) * 900 + 'px)');
      looks[1].style.opacity = clamp((time - 1.2) / 0.4);
      show(badge, time > 0.5 ? 1 : 0, 'scale(' + Math.max(0.02, back((time - 0.5) / 0.35)) + ')');
    });
  }

  const scenes = [
    [0, function (words, item) {
      const hook = add(stage, 'trailer-heads trailer-middle');
      place(hook, 65, 372, 950, 240);
      const h = add(hook, 'trailer-title trailer-gold', item.lines[0]);
      fit(h, [[h, 92, 2, 1.12]], 215);
      const row = add(stage, 'trailer-heads trailer-middle');
      place(row, 40, 590, 1000, 200);
      const tag = add(row, 'trailer-tag');
      const name = add(tag, 'trailer-tag-name', item.title);
      for (let size = 120; size >= 40; size -= 4) {
        name.style.fontSize = size + 'px';
        if (name.offsetWidth <= 850) break;
      }
      parts.push(function (time) {
        show(hook, ease(time / 0.15), 'scale(' + Math.max(0.02, back(time / 0.35)) + ')');
        show(row, ease((time - 0.7) / 0.15), 'scale(' + Math.max(0.02, back((time - 0.7) / 0.35)) + ')');
      });
    }],
    [6, function (words, item) {
      if (sceneLanguage !== 'en') phone('during', 754, function (time) { return { x: 540, y: 1296 + (1 - ease(time / 0.35)) * 900 }; });
      heads(item.lines[1], item.lines[2], 650);
    }],
    [12, function (words, item) {
      if (sceneLanguage !== 'en') phone('showdown', 754, function () { return { x: 540, y: 1296 }; });
      heads(item.lines[3], item.lines[4], 650);
    }],
    [18, function (words, item) {
      heads(words[0], words[1], 672);
      const adult = item.app === 'casino';
      const middle = adult ? 1180 : 1250;
      const board = add(stage, 'trailer-board');
      place(board, 0, 0, 1080, 1920);
      board.style.transformOrigin = '540px ' + middle + 'px';
      const title = add(board, 'trailer-chalk', item.hint[0]);
      const body = add(board, 'trailer-chalk', item.hint[1]);
      if (adult) { place(title, 285, 800, 640); place(body, 470, 0, 455); } else { place(title, 330, 828, 595); place(body, 575, 0, 355); }
      fit(title, [[title, 76, 2, 1.12]], 150);
      const top = title.offsetTop + title.offsetHeight + 14;
      body.style.top = top + 'px';
      fit(body, [[body, 58, 12, 1.12]], (adult ? 1262 : 1352) - top);
      parts.push(function (time) {
        show(board, 1, 'translateY(' + (1 - ease(time / 0.35)) * 900 + 'px) scale(' + (0.96 + 0.0075 * time) + ')');
      });
    }],
    [26, function (words, item, key) {
      if (key === 'mahjong_solitaire') {
        if (sceneLanguage !== 'en') robotScene(item, 540, 600);
        heads(words[11], words[12], 650);
        return;
      }
      if (sceneLanguage !== 'en') {
        const spread = function (time) { return 250 * back((time - 0.1) / 0.5); };
        const left = phone('during', 560, function (time) { return { x: 540 - spread(time), y: 1330, turn: -9, opacity: ease(time / 0.3) }; });
        const right = phone('showdown', 560, function (time) { return { x: 540 + spread(time), y: 1330, turn: 9, opacity: ease(time / 0.3) }; });
        const middle = phone('during', 600, function (time) { return { x: 540, y: 1360 + (1 - ease(time / 0.35)) * 900 }; });
        // The room code sits on top of the phones, so it is drawn again too.
        const card = add(stage, 'trailer-room');
        place(card, 260, 1025, 560, 210);
        const code = add(card, 'trailer-room-code');
        const letters = add(code, 'trailer-title trailer-gold', 'K7M2QX');
        letters.style.fontSize = '100px';
        parts.push(function (time) {
          const typed = 'K7M2QX'.slice(0, Math.max(1, Math.min(6, Math.floor((time - 1) * 9) + 1)));
          if (letters.dataset.text !== typed) { letters.textContent = typed; letters.dataset.text = typed; }
          show(card, time > 1 && [left, right, middle].every(isReady) ? 1 : 0, 'scale(' + Math.max(0.02, back((time - 1) / 0.35)) + ')');
        });
      }
      heads(words[2], words[3], 800);
      const plate = add(stage, 'trailer-heads trailer-middle');
      place(plate, 270, 1040, 540, 72);
      plate.style.transformOrigin = '270px 90px';
      const label = add(plate, 'trailer-code', words[13]);
      fit(label, [[label, 40, 1, 1.18]], 60);
      parts.push(function (time) { show(plate, time > 1 ? 1 : 0, 'scale(' + Math.max(0.02, back((time - 1) / 0.35)) + ')'); });
    }],
    [34, function (words) { heads(words[4], words[5], 602); }],
    [42, function (words, item) {
      if (sceneLanguage !== 'en') {
        if (item.feature === 'robots') robotScene(item, 450, item.app === 'casino' ? 760 : 640);
        else glassScene(item);
      }
      if (item.feature === 'robots') heads(words[9], words[10], 650);
      else heads(words[6], words[item.feature === 'glass-piece' ? 8 : 7], 662);
    }],
    [50, function (words, item) {
      const games = { casino: ['T-G-Apps Casino', 8], house_of_cards: ['T-G-Apps House of Cards', 12], boneyard: ['T-G-Apps Boneyard', 14] }[item.app];
      const group = add(stage, 'trailer-heads trailer-middle');
      place(group, 405, 590, 625, 290);
      const inner = add(group, 'trailer-inner');
      const h = add(inner, 'trailer-title trailer-gold', item.title);
      const n = add(inner, 'trailer-sub', games[0]);
      const c = add(inner, 'trailer-sub', words[14].replace('{n}', games[1]));
      fit(inner, [[h, 88, 2, 1.12]], 185);
      fit(n, [[n, 46, 1, 1.18]], 70);
      fit(c, [[c, 40, 2, 1.18]], 100);
      const button = add(stage, 'trailer-heads trailer-middle');
      place(button, 140, 921, 800, 128);
      const label = add(button, 'trailer-call', words[item.app === 'casino' ? 17 : 18]);
      fit(label, [[label, 56, 1, 1.18]], 90);
      const legal = add(stage, 'trailer-heads');
      place(legal, 90, 1075, 900);
      const l = add(legal, 'trailer-sub', '© 2026 T-G-Apps LLC. ' + words[item.app === 'casino' ? 15 : 16]);
      fit(legal, [[l, 34, 2, 1.18]], 95);
      parts.push(function (time) {
        show(group, ease((time - 0.4) / 0.35));
        show(button, ease((time - 0.9) / 0.15), 'scale(' + (1 + 0.025 * Math.sin(time * 6)) * Math.max(0.02, back((time - 0.9) / 0.35)) + ')');
        show(legal, ease((time - 1.1) / 0.3));
      });
    }]
  ];

  function resize() {
    stage.style.transform = 'scale(' + box.clientWidth / 1080 + ')';
  }

  function draw() {
    const time = scrubbing ? Number(seek.value) : video.currentTime;
    const found = currentTexts();
    let index = 0;
    while (index < scenes.length - 1 && scenes[index + 1][0] <= time + 0.001) index++;
    const wanted = found ? [game, found[0], index].join(' ') : '';
    if (wanted !== shown) {
      shown = wanted;
      parts = [];
      stage.textContent = '';
      if (found) {
        stage.lang = found[0].replace('_', '-');
        sceneLanguage = found[0];
        stage.classList.toggle('trailer-casino', found[1].games[game].app === 'casino');
        scenes[index][1](found[1].common, found[1].games[game], game);
        playButton.dataset.play = found[1].ui[0];
        playButton.dataset.pause = found[1].ui[1];
        muteButton.setAttribute('aria-label', found[1].ui[2]);
        seek.setAttribute('aria-label', found[1].ui[3]);
        notice.textContent = found[1].notice;
        notice.lang = stage.lang;
      }
    }
    const inScene = time - scenes[index][0];
    parts.forEach(function (part) { part(inScene); });
    stage.style.opacity = video.readyState < 2 ? 0 : 1 - 0.85 * clamp((time - 59.6) / 0.4);
    if (!scrubbing) seek.value = time;
    const label = (video.paused ? playButton.dataset.play : playButton.dataset.pause) || 'Play';
    if (playButton.getAttribute('aria-label') !== label) playButton.setAttribute('aria-label', label);
  }

  function loop() {
    if (modal.hidden) return;
    draw();
    keepVoiceInStep();
    frame = requestAnimationFrame(loop);
  }

  function wake() {
    box.classList.remove('trailer-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () { if (!video.paused) box.classList.add('trailer-idle'); }, 2500);
  }

  function togglePlay() {
    if (video.paused) { playVoice(); const p = video.play(); if (p) p.catch(function () {}); } else video.pause();
    wake();
  }

  function openTrailer(link) {
    opener = link;
    game = link.dataset.trailer;
    paused = Array.from(document.querySelectorAll('audio, video')).filter(function (media) { return media !== video && !media.paused; });
    paused.forEach(function (media) { media.pause(); });
    video.src = link.getAttribute('href');
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    shown = '';
    seek.value = 0;
    box.classList.add('trailer-waiting');
    // Started here, inside the tap, so phones let them play with sound.
    video.muted = true;
    loadVoice();
    loadPictures();
    lastSync = 0;
    playVoice();
    const playing = video.play();
    if (playing) playing.catch(function () {});
    resize();
    closeButton.focus();
    wake();
    cancelAnimationFrame(frame);
    loop();
    // Sizes were measured before the chalk letters arrived: measure again.
    if (document.fonts && document.fonts.load) document.fonts.load('40px TrailerChalk').then(function () { shown = ''; }).catch(function () {});
  }

  function closeTrailer() {
    if (modal.hidden) return;
    video.pause();
    video.removeAttribute('src');
    video.load();
    voice.pause();
    voice.removeAttribute('src');
    voice.load();
    notice.textContent = '';
    modal.hidden = true;
    stage.textContent = '';
    parts = [];
    shown = '';
    document.body.style.overflow = '';
    paused.forEach(function (media) { if (media.tagName === 'AUDIO') { const p = media.play(); if (p) p.catch(function () {}); } });
    paused = [];
    if (opener) opener.focus({ preventScroll: true });
  }

  document.addEventListener('click', function (event) {
    const link = event.target.closest('a.game-trailer');
    if (link) { event.preventDefault(); openTrailer(link); return; }
    if (event.target === modal) closeTrailer();
  });
  closeButton.addEventListener('click', closeTrailer);
  playButton.addEventListener('click', togglePlay);
  video.addEventListener('click', togglePlay);
  muteButton.addEventListener('click', function () { voice.muted = !voice.muted; wake(); });
  seek.addEventListener('input', function () { scrubbing = true; video.currentTime = Number(seek.value); wake(); });
  seek.addEventListener('change', function () { video.currentTime = Number(seek.value); scrubbing = false; });
  ['play', 'pause'].forEach(function (name) { video.addEventListener(name, function () { box.classList.toggle('trailer-paused', video.paused); if (video.paused) voice.pause(); wake(); }); });
  voice.addEventListener('volumechange', function () { box.classList.toggle('trailer-muted', voice.muted); });
  video.addEventListener('waiting', function () { box.classList.add('trailer-waiting'); });
  ['playing', 'canplay', 'seeked', 'error'].forEach(function (name) { video.addEventListener(name, function () { box.classList.remove('trailer-waiting'); }); });
  video.addEventListener('ended', closeTrailer);
  box.addEventListener('pointermove', wake);
  box.addEventListener('pointerdown', wake);
  window.addEventListener('resize', resize);
  document.addEventListener('keydown', function (event) {
    if (modal.hidden) return;
    if (event.key === 'Escape') closeTrailer();
    else if (event.key === ' ' && !event.target.closest('button')) { event.preventDefault(); togglePlay(); }
    else if (event.key === 'Tab') {
      // Keep the keyboard inside the player while it is open.
      const stops = [closeButton, playButton, seek, muteButton];
      event.preventDefault();
      const next = stops.indexOf(document.activeElement) + (event.shiftKey ? -1 : 1);
      stops[(next + stops.length) % stops.length].focus();
      wake();
    }
  });
}());
