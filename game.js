/*
 * Mosaico — versione PWA
 * Porting fedele del gioco Android originale (Cisano 2015).
 * Logica: immagine divisa in 16 tasselli di forme diverse su una griglia 5x7.
 * Tocca due tasselli per scambiarli: il contenuto si adatta alla forma del tassello.
 * Ricomponi l'immagine entro 40 secondi per sbloccare il livello successivo.
 */
(() => {
  'use strict';

  // ---------------------------------------------------------------- costanti
  const NUM_LEVELS = 60;
  const PER_PAGE = 15;                    // 3 colonne x 5 righe
  const NUM_PAGES = Math.ceil(NUM_LEVELS / PER_PAGE);
  const COLS = 5, ROWS = 7;               // griglia di riferimento (Coord.java)
  const TICK_MS = 50;                     // 20 aggiornamenti al secondo, come l'originale (60/fpsDiv)
  const TICKS_PER_SEC = 1000 / TICK_MS;
  const COUNTDOWN_TICKS = 100;            // Timer.timerPlaySound: 5 s di anteprima / fine partita
  const TIME_LIMIT = 40;                  // secondi per livello
  const SPLASH_MS = 4000;
  const IMG_ASPECT = 851 / 1280;          // proporzioni delle immagini dei livelli
  const MIN_ASPECT = 0.45;                // oltre questo rapporto si lasciano bande sopra/sotto
  const SAVE_KEY = 'mosaico.livelliSbloccati';

  // I due schemi di tasselli dell'originale: [left, top, right, bottom] in celle 5x7
  const SCHEMES = [
    [[0,0,2,2],[2,0,4,1],[4,0,5,2],[2,1,3,4],[3,1,4,2],[0,2,1,5],[1,2,2,4],[3,2,5,3],
     [1,4,3,5],[3,3,5,5],[0,5,1,7],[1,5,2,6],[2,5,4,6],[4,5,5,6],[1,6,3,7],[3,6,5,7]],
    [[0,0,1,2],[1,0,3,1],[3,0,5,2],[1,1,2,2],[2,1,3,4],[0,2,2,3],[3,2,4,4],[4,2,5,5],
     [0,3,2,5],[2,4,4,5],[0,5,1,6],[1,5,3,6],[3,5,4,6],[4,5,5,7],[0,6,2,7],[2,6,4,7]],
  ];

  const pad2 = (n) => String(n).padStart(2, '0');
  const $ = (id) => document.getElementById(id);

  // ---------------------------------------------------------------- salvataggio
  function loadUnlocked() {
    try {
      const v = parseInt(localStorage.getItem(SAVE_KEY), 10);
      if (v >= 1 && v <= NUM_LEVELS) return v;
    } catch (_) { /* storage non disponibile */ }
    return 1;
  }
  function saveUnlocked(v) {
    try { localStorage.setItem(SAVE_KEY, String(v)); } catch (_) {}
  }
  let unlocked = loadUnlocked();          // = dataInt dell'originale

  // ---------------------------------------------------------------- audio
  // I browser fanno partire l'audio solo dopo un gesto dell'utente. Per questo:
  //  - i suoni sono incorporati in audio.js e vengono decodificati subito, all'avvio
  //    (niente download: funziona anche aprendo index.html dal disco);
  //  - l'audio viene sbloccato a ogni tocco, click o tasto finché non è attivo;
  //  - se Web Audio non va, si usano normali elementi <audio>.
  //  Su iPhone l'audio rispetta l'interruttore silenzioso.
  const Sound = (() => {
    const DATA = window.MOSAICO_AUDIO || {};
    const names = Object.keys(DATA);
    const AC = window.AudioContext || window.webkitAudioContext;
    const MAX_DELAY = 1500;               // oltre questo ritardo un suono non ha più senso
    const buffers = {};
    let ctx = null, song = null, useWebAudio = !!AC, elements = null;

    // iPhone (iOS 17+): categoria "ambient" = muto con l'interruttore silenzioso
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (_) {}

    const b64ToBuffer = (b64) => {
      const bin = atob(b64), out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out.buffer;
    };

    if (useWebAudio) {
      try { ctx = new AC(); } catch (_) { ctx = null; useWebAudio = false; }
    }
    const loading = !ctx ? Promise.resolve() : Promise.all(names.map((n) =>
      new Promise((res, rej) => ctx.decodeAudioData(b64ToBuffer(DATA[n]), res, rej))
        .then((buf) => { buffers[n] = buf; })
        .catch((e) => console.warn('Audio non decodificato:', n, e))))
      .then(() => { if (Object.keys(buffers).length < names.length) fallbackToElements(); });

    function fallbackToElements() {
      if (elements) return;
      useWebAudio = false;
      elements = {};
      names.forEach((n) => {
        const el = new Audio('data:audio/mpeg;base64,' + DATA[n]);
        el.preload = 'auto';
        elements[n] = el;
      });
    }
    if (!useWebAudio) fallbackToElements();

    let primed = false;
    function unlock() {
      if (useWebAudio && ctx) {
        if (ctx.state !== 'running') {
          ctx.resume().catch(() => {});
          // vecchi Safari: serve far partire un suono dentro il gesto
          try {
            const s = ctx.createBufferSource();
            s.buffer = ctx.createBuffer(1, 1, 22050);
            s.connect(ctx.destination);
            s.start(0);
          } catch (_) {}
        }
      } else if (elements && !primed) {
        // sblocca ogni elemento <audio> facendolo partire muto dentro il gesto
        primed = true;
        Object.values(elements).forEach((el) => {
          el.muted = true;
          const p = el.play();
          const reset = () => { el.pause(); el.currentTime = 0; el.muted = false; };
          if (p && p.then) p.then(reset, () => { el.muted = false; primed = false; }); else reset();
        });
      }
    }
    ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'click', 'keydown'].forEach((ev) =>
      window.addEventListener(ev, unlock, { capture: true, passive: true }));

    function start(name) {
      if (useWebAudio) {
        const src = ctx.createBufferSource();
        src.buffer = buffers[name];
        src.connect(ctx.destination);
        src.start(0);
        if (name === 'livellisong') {
          song = src;
          src.onended = () => { if (song === src) song = null; };
        }
      } else if (elements && elements[name]) {
        const el = elements[name];
        try { el.currentTime = 0; } catch (_) {}
        el.play().catch(() => {});
        if (name === 'livellisong') song = el;
      }
    }
    function play(name) {
      const asked = performance.now();
      const fresh = () => performance.now() - asked <= MAX_DELAY;
      const go = () => {
        if (!fresh()) return;
        if (!useWebAudio) { start(name); return; }
        if (!buffers[name]) return;
        if (ctx.state !== 'running') {
          ctx.resume().then(() => { if (fresh()) start(name); }).catch(() => {});
          return;
        }
        start(name);
      };
      if (!useWebAudio || buffers[name]) go(); else loading.then(go);
    }
    function stopSong() {
      if (!song) return;
      try {
        if (song instanceof HTMLMediaElement) { song.pause(); song.currentTime = 0; }
        else song.stop();
      } catch (_) {}
      song = null;
    }
    // al ritorno in primo piano (iOS mette il contesto in "interrupted")
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
    });
    return {
      play, stopSong,
      state: () => (useWebAudio ? (ctx ? ctx.state : 'none') : 'html-audio'),
      loaded: () => Object.keys(buffers).length,
    };
  })();

  // ---------------------------------------------------------------- immagini
  const imgCache = new Map();
  function loadImage(src) {
    if (imgCache.has(src)) return imgCache.get(src);
    const p = new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = (e) => { imgCache.delete(src); rej(e); };
      im.src = src;
    });
    imgCache.set(src, p);
    return p;
  }
  const ui = {};
  const uiReady = Promise.all(['levelcompleted', 'tryagain', 'stella'].map((n) =>
    loadImage(`img/ui/${n}.png`).then((im) => { ui[n] = im; })));

  // ---------------------------------------------------------------- schermate
  function show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  }

  // ---------------------------------------------------------------- scelta livelli
  const pagesEl = $('pages'), dotsEl = $('dots'), viewport = $('pages-viewport');
  let currentPage = 0;

  function buildLevels() {
    pagesEl.innerHTML = '';
    for (let p = 0; p < NUM_PAGES; p++) {
      const page = document.createElement('div');
      page.className = 'page';
      for (let i = p * PER_PAGE; i < Math.min(NUM_LEVELS, (p + 1) * PER_PAGE); i++) {
        const b = document.createElement('button');
        const locked = i >= unlocked;
        b.className = 'level' + (locked ? ' locked' : '');
        b.dataset.level = i;
        b.setAttribute('aria-label', locked ? `Livello ${i + 1} bloccato` : `Livello ${i + 1}`);
        const img = document.createElement('img');
        img.src = locked ? 'img/ui/livellolocked.png' : `img/thumbs/${pad2(i)}.webp`;
        img.alt = '';
        img.draggable = false;
        b.appendChild(img);
        page.appendChild(b);
      }
      pagesEl.appendChild(page);
    }
    setPage(currentPage, false);
  }

  function setPage(p, animate = true) {
    currentPage = Math.max(0, Math.min(NUM_PAGES - 1, p));
    pagesEl.style.transition = animate ? '' : 'none';
    pagesEl.style.transform = `translateX(${-currentPage * 100}%)`;
    dotsEl.innerHTML = '';
    for (let i = 0; i < NUM_PAGES; i++) {
      const d = document.createElement('img');
      d.src = i === currentPage ? 'img/ui/punto.png' : 'img/ui/puntopiccolo.png';
      d.alt = '';
      dotsEl.appendChild(d);
    }
  }

  // Swipe come nel ViewFlipper originale: tocco breve = scelta livello, trascinamento = cambio pagina
  (() => {
    let startX = null, startY = 0, pid = null;
    viewport.addEventListener('pointerdown', (e) => {
      startX = e.clientX; startY = e.clientY; pid = e.pointerId;
      pagesEl.style.transition = 'none';
    });
    viewport.addEventListener('pointermove', (e) => {
      if (startX === null || e.pointerId !== pid) return;
      const dx = e.clientX - startX;
      if (Math.abs(dx) > 8 && !viewport.hasPointerCapture(pid)) viewport.setPointerCapture(pid);
      let off = dx;
      if ((currentPage === 0 && dx > 0) || (currentPage === NUM_PAGES - 1 && dx < 0)) off = dx / 3;
      pagesEl.style.transform = `translateX(calc(${-currentPage * 100}% + ${off}px))`;
    });
    const end = (e) => {
      if (startX === null || e.pointerId !== pid) return;
      const dx = e.clientX - startX, dy = e.clientY - startY;
      startX = null;
      const tolerance = viewport.clientWidth / 6;      // tolleranzaTocco dell'originale
      if (e.type === 'pointerup' && Math.abs(dx) >= tolerance && Math.abs(dx) > Math.abs(dy)) {
        setPage(currentPage + (dx < 0 ? 1 : -1));
        return;
      }
      setPage(currentPage);                             // torna in posizione
      if (e.type === 'pointerup' && Math.abs(dx) < tolerance && Math.abs(dy) < tolerance) {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const btn = el && el.closest('.level');
        if (btn && !btn.classList.contains('locked')) startLevel(+btn.dataset.level);
      }
    };
    viewport.addEventListener('pointerup', end);
    viewport.addEventListener('pointercancel', end);
    // Tastiera (desktop)
    window.addEventListener('keydown', (e) => {
      if (!$('levels').classList.contains('active')) return;
      if (e.key === 'ArrowRight') setPage(currentPage + 1);
      if (e.key === 'ArrowLeft') setPage(currentPage - 1);
    });
    // i click da tastiera (Invio/Spazio) sui pulsanti
    pagesEl.addEventListener('click', (e) => {
      if (e.detail !== 0) return;                       // solo click generati da tastiera
      const btn = e.target.closest('.level');
      if (btn && !btn.classList.contains('locked')) startLevel(+btn.dataset.level);
    });
  })();

  // ---------------------------------------------------------------- gioco
  const canvas = $('canvas');
  const g = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1;

  const START = 'start', PLAY = 'play', OVER = 'over';
  const game = {
    active: false,
    level: 0,
    img: null,
    scheme: SCHEMES[0],
    host: [],          // host[i] = quale pezzo d'immagine sta nel tassello i (ospite)
    selected: [],      // tasselli selezionati (max 2)
    phase: START,
    countDown: 0,
    timeLeft: TIME_LIMIT,
    secTicks: TICKS_PER_SEC,
    expired: false,
    particles: [],
    lastTime: 0,
    acc: 0,
    raf: 0,
    pushedHistory: false,
    paused: false,
    justUnlocked: false,
  };
  let ignoreNextPop = false;

  function resize() {
    const vw = window.innerWidth, vh = window.innerHeight;
    // Schermi larghi (tablet/desktop): area con le proporzioni dell'immagine, centrata.
    // Telefoni più allungati: riempie lo schermo ritagliando i lati dell'immagine
    // (l'originale la stirava; qui non si deforma).
    const a = vw / vh;
    if (a > IMG_ASPECT) { H = vh; W = Math.round(vh * IMG_ASPECT); }
    else if (a >= MIN_ASPECT) { W = vw; H = vh; }
    else { W = vw; H = Math.round(vw / MIN_ASPECT); }
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.imageSmoothingQuality = 'high';
  }
  window.addEventListener('resize', () => { if (game.active) { resize(); render(); } });

  // rettangolo del tassello i in pixel CSS
  function rectPx(i) {
    const r = game.scheme[i];
    const cw = W / COLS, ch = H / ROWS;
    return [r[0] * cw, r[1] * ch, (r[2] - r[0]) * cw, (r[3] - r[1]) * ch];
  }
  // rettangolo del pezzo k dentro l'immagine sorgente
  function rectSrc(k) {
    const r = game.scheme[k];
    const iw = game.img.naturalWidth, ih = game.img.naturalHeight;
    // ritaglio centrato con le proporzioni dell'area di gioco
    const vw = Math.min(iw, ih * W / H), vh = Math.min(ih, iw * H / W);
    const ox = (iw - vw) / 2, oy = (ih - vh) / 2;
    const cw = vw / COLS, ch = vh / ROWS;
    return [ox + r[0] * cw, oy + r[1] * ch, (r[2] - r[0]) * cw, (r[3] - r[1]) * ch];
  }

  async function startLevel(level) {
    if (game.active) return;
    game.active = true;
    game.level = level;
    // schema casuale, tranne per l'ultimo livello sbloccato (come nell'originale)
    game.scheme = level < unlocked - 1 ? SCHEMES[Math.random() < 0.5 ? 0 : 1] : SCHEMES[0];
    try {
      const [img] = await Promise.all([
        loadImage(`img/levels/${pad2(level)}.webp`),
        uiReady,
        document.fonts ? document.fonts.load(`20px "Square"`) : null,
      ]);
      game.img = img;
    } catch (_) {
      game.active = false;
      return;
    }
    if (!game.active) return;

    game.host = SCHEMES[0].map((_, i) => i);
    game.selected = [];
    game.phase = START;
    game.countDown = COUNTDOWN_TICKS;
    game.timeLeft = TIME_LIMIT;
    game.secTicks = TICKS_PER_SEC;
    game.expired = false;
    game.particles = [];
    game.paused = false;
    game.justUnlocked = false;

    show('game');
    resize();
    if (!game.pushedHistory) { history.pushState({ mosaico: 'game' }, ''); game.pushedHistory = true; }
    game.lastTime = performance.now();
    game.acc = 0;
    cancelAnimationFrame(game.raf);
    game.raf = requestAnimationFrame(loop);
  }

  function exitToMenu() {
    if (!game.active) return;
    game.active = false;
    game.paused = false;
    cancelAnimationFrame(game.raf);
    Sound.stopSong();
    buildLevels();
    // torna alla pagina del livello appena giocato (o di quello appena sbloccato)
    setPage(Math.floor((game.justUnlocked ? unlocked - 1 : game.level) / PER_PAGE), false);
    show('levels');
  }

  // uscita "programmata" (fine partita / tasto indietro): passa dalla cronologia
  function leaveGame() {
    if (!game.active) return;
    exitToMenu();
    if (game.pushedHistory) {                 // toglie la voce aggiunta all'avvio del livello
      game.pushedHistory = false;
      ignoreNextPop = true;
      history.back();
    }
  }
  // tasto/gesto "indietro" del sistema durante la partita
  window.addEventListener('popstate', () => {
    if (ignoreNextPop) { ignoreNextPop = false; return; }
    game.pushedHistory = false;
    exitToMenu();
  });
  $('back').addEventListener('click', leaveGame);
  window.addEventListener('keydown', (e) => {
    if (game.active && game.paused && e.key !== 'Escape') { resume(); return; }
    if (e.key === 'Escape' && game.active) leaveGame();
  });
  // Se il gioco viene nascosto (altra finestra sopra, app in background, schermo spento)
  // la partita va in pausa: il tempo si ferma e si riprende con un tocco.
  function pause() {
    if (!game.active || game.paused) return;
    if (game.phase === OVER) return;          // la schermata finale prosegue da sola
    game.paused = true;
    game.selected = [];
    Sound.stopSong();
    render();
  }
  function resume() {
    if (!game.paused) return;
    game.paused = false;
    game.lastTime = performance.now();
    game.acc = 0;
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('pagehide', pause);

  function shuffle() {
    const n = game.host.length;
    let p;
    do {
      p = game.host.map((_, i) => i);
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [p[i], p[j]] = [p[j], p[i]];
      }
    } while (p.every((v, i) => v === i));
    game.host = p;
  }

  function solved() { return game.host.every((v, i) => v === i); }

  function makeExplosion(count) {
    const s = W / 720;                       // velocità scalata sulla larghezza (orig. ~720 px)
    game.particles = Array.from({ length: count }, () => {
      let xv = 40 * Math.random(), yv = 40 * Math.random();
      if (xv * xv + yv * yv > 1600) { xv *= 0.7; yv *= 0.7; }
      return { x: 0, y: 0, xv: xv * s, yv: yv * s, a: 255, alive: true };
    });
  }

  // --- input sui tasselli
  canvas.addEventListener('pointerdown', (e) => {
    if (game.paused) { resume(); return; }
    if (!game.active || game.phase !== PLAY) return;
    const b = canvas.getBoundingClientRect();
    const x = e.clientX - b.left, y = e.clientY - b.top;
    for (let i = 0; i < game.host.length; i++) {
      const [rx, ry, rw, rh] = rectPx(i);
      if (x >= rx && x <= rx + rw && y >= ry && y <= ry + rh) {
        const at = game.selected.indexOf(i);
        if (at >= 0) game.selected.splice(at, 1);
        else game.selected.push(i);
        break;
      }
    }
    if (game.selected.length === 2) {
      const [a, c] = game.selected;
      [game.host[a], game.host[c]] = [game.host[c], game.host[a]];
      game.selected = [];
      Sound.play('swap');
      if (solved()) {
        game.phase = OVER;
        game.countDown = COUNTDOWN_TICKS;
        makeExplosion(20);
      }
    }
    render();
  });

  // --- logica a passo fisso (20 Hz, come il MainThread originale)
  function update() {
    switch (game.phase) {
      case START:
        if (game.countDown === COUNTDOWN_TICKS) Sound.play('livellisong');
        if (game.countDown === 0) {
          shuffle();
          game.phase = PLAY;
          return;
        }
        game.countDown--;
        break;

      case PLAY:
        if (--game.secTicks <= 0) {
          game.secTicks = TICKS_PER_SEC;
          game.timeLeft--;
          if (game.timeLeft <= 0) {
            game.timeLeft = 0;
            game.expired = true;
            game.selected = [];
            game.phase = OVER;
            game.countDown = COUNTDOWN_TICKS;
          }
        }
        break;

      case OVER:
        for (const p of game.particles) {
          if (!p.alive) continue;
          p.x += p.xv; p.y += p.yv;
          p.a -= 2;
          if (p.a <= 0) p.alive = false;
        }
        if (game.countDown === COUNTDOWN_TICKS) {
          if (game.expired) Sound.play('dead');
          else {
            Sound.play('vittoria');
            // sblocca il livello successivo solo se era l'ultimo disponibile
            if (game.level < NUM_LEVELS - 1 && game.level === unlocked - 1) {
              unlocked++;
              saveUnlocked(unlocked);
              game.justUnlocked = true;
            }
          }
        }
        game.countDown--;
        if (game.countDown <= 0) { leaveGame(); return; }
        break;
    }
  }

  // --- disegno
  function drawTiles() {
    for (let i = 0; i < game.host.length; i++) {
      const [dx, dy, dw, dh] = rectPx(i);
      const [sx, sy, sw, sh] = rectSrc(game.host[i]);
      g.drawImage(game.img, sx, sy, sw, sh, dx, dy, dw, dh);
    }
  }
  function drawGrid() {
    g.strokeStyle = '#000';
    g.lineWidth = Math.max(2, W / 144);
    for (let i = 0; i < game.host.length; i++) {
      const [x, y, w, h] = rectPx(i);
      g.strokeRect(x, y, w, h);
    }
  }
  function drawSelection() {
    g.fillStyle = 'rgba(255,255,255,0.353)';     // alpha 90/255 dell'originale
    for (const i of game.selected) {
      const [x, y, w, h] = rectPx(i);
      g.fillRect(x, y, w, h);
    }
  }
  function drawTimer() {
    const size = H / 20;
    g.save();
    g.font = `${size}px "Square", sans-serif`;
    g.fillStyle = '#fff';
    g.textAlign = 'right';
    g.textBaseline = 'alphabetic';
    g.shadowColor = '#000';
    g.shadowBlur = 6;
    g.fillText('T ' + pad2(game.timeLeft), W - H * 0.012, H * 0.05);
    g.restore();
  }
  function drawBanner(im) {
    const h = W * im.naturalHeight / im.naturalWidth;
    g.drawImage(im, 0, H / 2, W, h);
  }

  function render() {
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    drawTiles();
    if (game.phase === PLAY) {
      drawSelection();
      drawGrid();
    } else if (game.phase === OVER) {
      if (game.expired) {
        drawGrid();
        drawBanner(ui.tryagain);
      } else {
        const star = W / 10;
        for (const p of game.particles) {
          if (!p.alive) continue;
          g.globalAlpha = p.a / 255;
          g.drawImage(ui.stella, p.x, p.y, star, star);
        }
        g.globalAlpha = 1;
        drawBanner(ui.levelcompleted);
      }
    }
    drawTimer();
    if (game.paused) drawPause();
  }

  function drawPause() {
    // durante la pausa i tasselli si coprono, così non si può studiare l'immagine
    g.fillStyle = 'rgba(0,0,0,0.92)';
    g.fillRect(0, 0, W, H);
    g.save();
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `${H / 12}px "Square", sans-serif`;
    g.fillText('PAUSA', W / 2, H / 2 - H / 30);
    g.font = `${H / 32}px "Square", sans-serif`;
    g.fillText('tocca per continuare', W / 2, H / 2 + H / 22);
    g.restore();
    drawTimer();
  }

  function loop(now) {
    if (!game.active) return;
    if (game.paused) {
      game.lastTime = now;
      game.acc = 0;
      render();
      game.raf = requestAnimationFrame(loop);
      return;
    }
    game.acc += Math.min(now - game.lastTime, 1000);
    game.lastTime = now;
    while (game.acc >= TICK_MS && game.active) {
      update();
      game.acc -= TICK_MS;
    }
    if (!game.active) return;
    render();
    game.raf = requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------- avvio
  buildLevels();
  // precarica le miniature e la grafica di gioco durante lo splash
  for (let i = 0; i < unlocked; i++) loadImage(`img/thumbs/${pad2(i)}.webp`);
  const splashStart = Date.now();
  let splashDone = false;
  function endSplash() {
    if (splashDone) return;
    splashDone = true;
    show('levels');
  }
  setTimeout(endSplash, SPLASH_MS);
  $('splash').addEventListener('pointerup', () => { if (Date.now() - splashStart > 600) endSplash(); });

  // ---------------------------------------------------------------- service worker
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
    // se arriva una versione nuova del gioco, ricarica subito (solo se non si sta giocando)
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      if (!game.active) location.reload();
    });
  }
})();
