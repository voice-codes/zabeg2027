// game.js — каркас игры: масштабирование поля, экран старта,
// бег героя на фоне уровня 1.

(function () {
  'use strict';

  const W = CONFIG.view.width;
  const H = CONFIG.view.height;
  const C = CONFIG.colors;
  const F = CONFIG.fonts;
  const M = CONFIG.layout.menu;

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  // Состояние игры. Экраны: меню, бег, переход, поражение,
  // победа на уровне 2 (win2) и финал с предсказанием.
  const state = {
    screen: 'menu',
    level: 1,         // текущий уровень: 1 «Найти работу» или 2 «Построить карьеру»
    prediction: null, // id категории для предсказания на финале
    hero: 0,          // выбранный герой (индекс в CONTENT.heroes)
    phase: 0,         // фаза анимации бега
    cloudOffset: 0,   // сдвиг облаков
    cityOffset: 0,    // сдвиг домов
    groundOffset: 0,  // сдвиг разметки на земле
    time: 0,          // время уровня в секундах
    decorTime: 0,     // время анимации декора на экранах итогов, с

    // Уровень
    worldX: 0,        // пройденная дистанция
    lives: CONFIG.lives.start,
    invuln: 0,        // остаток неуязвимости после столкновения
    jumpY: 0,         // высота героя над землёй
    jumpVY: 0,        // скорость прыжка
    onGround: true,
    jumped: false,    // был ли уже первый прыжок (для подсказки)
    obstacles: [],
    nextObstacleX: 0,

    // Бонусы
    bonuses: [],
    bonusPlan: [],        // запланированные позиции на уровне
    bonusPool: [],        // все бонусы уровня 1 одним списком
    bonusSpawned: 0,
    bonusTotal: 0,        // общий счётчик для HUD
    bonusByCategory: {},  // счётчики по категориям, игроку не показываются
    levelStart: null,     // счётчики на момент старта уровня (для перезапуска)
    bonusPopups: [],      // всплывающие надписи «+Английский»
    bonusStep: 0,         // средний шаг между бонусами в плане, px
    dashBonusX: null,     // позиция следующего доп. бонуса «Рывка»

    // «Второе дыхание»: доп. жизнь, появляется один раз за уровень
    secondWind: { used: false, started: false, timer: 0 },

    // Мини-события
    eventsDone: [],     // какие события уже прошли
    event: null,        // активное событие: вопрос, варианты, таймер
    eventBanner: null,  // крупная плашка с названием и описанием эффекта
    eventReady: null,   // короткая пауза «Приготовьтесь» после плашки
    eventSpeed: 1,      // доля скорости мира (1 — обычная)
    eventZones: [],     // зоны вокруг событий, где нет препятствий

    // Активный эффект от события: id и остаток времени
    effect: null,

    paused: false,   // пауза по кнопке или при уходе со вкладки

    running: false,
    rafId: 0,
    lastTime: 0
  };

  // Звук: AudioContext создаётся после первого тапа или пробела —
  // без этого звук не включается в iOS Safari.
  const sound = {
    ctx: null,
    master: null,
    muted: !CONFIG.sound.enabled,
    audioTag: null   // запасной беззвучный <audio> для старых iPhone
  };

  // Физика прыжка считается из высоты и времени в воздухе
  const JUMP_VELOCITY = 4 * CONFIG.jump.height / CONFIG.jump.airTime;
  const JUMP_GRAVITY = 8 * CONFIG.jump.height / (CONFIG.jump.airTime * CONFIG.jump.airTime);

  // Настройки текущего уровня: дистанция и скорость
  function levelCfg() {
    return CONFIG.levels[state.level];
  }

  // Цвета фона текущего уровня
  function levelPalette(level) {
    if (level === 2) {
      return { bg: C.level2Sky, cloud: C.level2Cloud, city: C.level2City };
    }
    return { bg: C.sky, cloud: C.cloud, city: C.city };
  }

  // ---------- Фон: облака и дома ----------

  const CLOUD_TILE = 720; // ширина повторяющегося ряда облаков
  const CITY_TILE = 720;  // ширина повторяющегося ряда домов

  const clouds = [
    { x: 40, y: 92, w: 64 },
    { x: 190, y: 58, w: 46 },
    { x: 330, y: 128, w: 70 },
    { x: 470, y: 74, w: 54 },
    { x: 610, y: 118, w: 62 }
  ];

  // Дома создаются один раз при запуске
  const buildings = [];
  (function buildCity() {
    let x = 0;
    while (x < CITY_TILE - 30) {
      const w = 26 + Math.random() * 34;
      const h = 40 + Math.random() * 95;
      buildings.push({ x: x, w: w, h: h, win: Math.random() < 0.45 });
      x += w + 10 + Math.random() * 22;
    }
  })();

  function drawCloud(x, y, w, color) {
    const h = w * 0.42;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, h * 0.6, 0, Math.PI * 2);
    ctx.arc(x + w * 0.25, y - h * 0.25, h * 0.75, 0, Math.PI * 2);
    ctx.arc(x + w * 0.55, y, h * 0.6, 0, Math.PI * 2);
    ctx.arc(x + w * 0.3, y + h * 0.25, h * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawClouds(offset, color) {
    const base = ((offset % CLOUD_TILE) + CLOUD_TILE) % CLOUD_TILE;
    for (let k = -1; k <= 1; k++) {
      for (let i = 0; i < clouds.length; i++) {
        const cl = clouds[i];
        const x = cl.x - base + k * CLOUD_TILE;
        if (x < -120 || x > W + 120) continue;
        drawCloud(x, cl.y, cl.w, color);
      }
    }
  }

  function drawCity(offset, color) {
    const groundY = CONFIG.layout.groundY;
    const base = ((offset % CITY_TILE) + CITY_TILE) % CITY_TILE;
    ctx.fillStyle = color;
    for (let k = -1; k <= 1; k++) {
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        const x = b.x - base + k * CITY_TILE;
        if (x + b.w < 0 || x > W) continue;
        ctx.fillRect(x, groundY - b.h, b.w, b.h);

        // Пара кремовых окон
        if (b.win) {
          ctx.fillStyle = C.cream;
          ctx.fillRect(x + b.w * 0.28, groundY - b.h + 10, 4, 6);
          ctx.fillRect(x + b.w * 0.58, groundY - b.h + 10, 4, 6);
          ctx.fillStyle = color;
        }
      }
    }
  }

  function drawBackground() {
    const p = levelPalette(state.level);
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, W, H);
    drawClouds(state.cloudOffset, p.cloud);
    drawCity(state.cityOffset, p.city);
  }

  function drawGround(showMarks) {
    const groundY = CONFIG.layout.groundY;

    // Широкая тёмно-синяя полоса земли
    ctx.fillStyle = C.navy;
    ctx.fillRect(0, groundY, W, H - groundY);

    if (!showMarks) return;

    // Бегущие штрихи, чтобы чувствовать скорость
    ctx.fillStyle = C.deep;
    const step = 90;
    const base = state.groundOffset % step;
    for (let x = -step; x < W + step; x += step) {
      ctx.fillRect(x - base + 20, groundY + 24, 34, 4);
      ctx.fillRect(x - base + 65, groundY + 48, 20, 4);
    }
  }

  // ---------- Герой ----------

  // cx, feetY — точка по центру у ног; height — рост фигурки
  function drawHero(cx, feetY, height, kind, phase, moving, jumping) {
    const s = height / 100;
    ctx.save();
    ctx.translate(cx, feetY);
    ctx.scale(s, s);

    const bob = moving && !jumping ? Math.sin(phase * 2) * 1.5 : 0;
    const swing = moving && !jumping ? Math.sin(phase) : 0;

    // В прыжке ноги поджаты
    let footAX = -6 + swing * 20;
    let footAY = moving ? -Math.max(0, Math.cos(phase)) * 10 : 0;
    let footBX = 6 - swing * 20;
    let footBY = moving ? -Math.max(0, -Math.cos(phase)) * 10 : 0;
    if (jumping) {
      footAX = -12;
      footAY = -10;
      footBX = 10;
      footBY = -20;
    }

    // Ноги
    ctx.strokeStyle = C.navy;
    ctx.lineCap = 'round';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-6, -40 + bob);
    ctx.lineTo(footAX, footAY);
    ctx.moveTo(6, -40 + bob);
    ctx.lineTo(footBX, footBY);
    ctx.stroke();

    // Кроссовки
    ctx.fillStyle = C.cream;
    ctx.beginPath();
    ctx.arc(footAX, footAY, 4, 0, Math.PI * 2);
    ctx.arc(footBX, footBY, 4, 0, Math.PI * 2);
    ctx.fill();

    // Руки
    const armSwing = moving ? Math.sin(phase + Math.PI) : 0;
    ctx.strokeStyle = C.navy;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-9, -70 + bob);
    ctx.lineTo(-10 + armSwing * 10, -50 + bob);
    ctx.moveTo(9, -70 + bob);
    ctx.lineTo(10 - armSwing * 10, -50 + bob);
    ctx.stroke();

    // Туловище
    const bodyW = kind === 'girl' ? 22 : 26;
    ctx.fillStyle = C.navy;
    roundRect(-bodyW / 2, -78 + bob, bodyW, 38, 7);
    ctx.fill();

    if (kind === 'girl') {
      // Юбка и кремовый поясок
      ctx.beginPath();
      ctx.moveTo(-12, -46 + bob);
      ctx.lineTo(12, -46 + bob);
      ctx.lineTo(19, -26 + bob);
      ctx.lineTo(-19, -26 + bob);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = C.cream;
      ctx.fillRect(-12, -47 + bob, 24, 3);
    } else {
      // Кремовая полоска на футболке
      ctx.fillStyle = C.cream;
      ctx.fillRect(-9, -60 + bob, 18, 4);
    }

    // Длинные волосы и хвост у девушки
    if (kind === 'girl') {
      ctx.fillStyle = C.navy;
      roundRect(-15, -99 + bob, 18, 36, 8);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(-13, -80 + bob, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Голова
    ctx.fillStyle = C.cream;
    ctx.beginPath();
    ctx.arc(0, -86 + bob, 12.5, 0, Math.PI * 2);
    ctx.fill();

    // Волосы сверху
    ctx.fillStyle = C.navy;
    ctx.beginPath();
    ctx.arc(0, -88 + bob, 13, Math.PI * 1.02, Math.PI * 1.98);
    ctx.fill();

    // Глаз
    ctx.fillStyle = C.deep;
    ctx.beginPath();
    ctx.arc(5, -87 + bob, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // ---------- Экран старта ----------

  function heroCardRect(i) {
    return {
      x: M.cardMargin + i * (M.cardWidth + M.cardGap),
      y: M.cardTop,
      w: M.cardWidth,
      h: M.cardHeight
    };
  }

  function startButtonRect() {
    return {
      x: (W - M.startWidth) / 2,
      y: M.startTop,
      w: M.startWidth,
      h: M.startHeight
    };
  }

  // В меню фон спокойнее: небо, облака и земля, без домов,
  // чтобы подсказки внизу читались.
  function drawMenuBackground() {
    ctx.fillStyle = C.sky;
    ctx.fillRect(0, 0, W, H);
    drawClouds(state.cloudOffset, C.cloud);
    drawGround(false);
  }

  function drawMenu() {
    drawMenuBackground();

    drawFitText(CONTENT.title, W / 2, M.titleY, 34, 'bold', F.title, C.deep, W - 32);
    drawFitText(CONTENT.subtitle, W / 2, M.subtitleY, 12, 'normal', F.text, C.deep, W - 32);
    drawFitText(CONTENT.heroLabel, W / 2, M.heroLabelY, 13, 'bold', F.text, C.deep, W - 32);

    // Две карточки героев
    for (let i = 0; i < CONTENT.heroes.length; i++) {
      const r = heroCardRect(i);
      const hero = CONTENT.heroes[i];
      const selected = i === state.hero;

      // Выбранная карточка акцентная, вторая кремовая
      ctx.fillStyle = selected ? C.accent : C.cream;
      roundRect(r.x, r.y, r.w, r.h, 16);
      ctx.fill();

      // Кружок неба за фигуркой, чтобы кремовая голова была видна
      ctx.fillStyle = C.sky;
      ctx.beginPath();
      ctx.arc(r.x + r.w / 2, r.y + 62, 46, 0, Math.PI * 2);
      ctx.fill();

      drawHero(r.x + r.w / 2, r.y + r.h - 38, 92, hero.id, 0, false);
      drawFitText(hero.name, r.x + r.w / 2, r.y + r.h - 14, 14, 'bold', F.text, C.deep, r.w - 16);
    }

    // Кнопка «Старт»
    const btn = startButtonRect();
    ctx.fillStyle = C.navy;
    roundRect(btn.x, btn.y, btn.w, btn.h, 14);
    ctx.fill();
    drawFitText(CONTENT.startButton, W / 2, btn.y + btn.h / 2 + 7, 20, 'bold', F.text, C.cream, btn.w - 24);

    // Подсказка и мини-иконки
    // Подсказка переносится по словам. Одна строка стоит на M.hintY,
    // две строки располагаются симметрично вокруг него.
    // Перенос можно задать вручную символом \n в content.js.
    const hintLines = wrapLines(CONTENT.hint, W - 48, 12, 'normal', F.text);
    const hintLineHeight = 15;
    const hintTop = M.hintY - (hintLines.length - 1) * hintLineHeight / 2;
    for (let i = 0; i < hintLines.length; i++) {
      drawText(hintLines[i], W / 2, hintTop + i * hintLineHeight, 12, 'normal', F.text, C.deep);
    }
    for (let i = 0; i < CONTENT.hintIcons.length; i++) {
      const item = CONTENT.hintIcons[i];
      const x = W / 2 + (i - 1) * 90;
      drawMiniIcon(item.type, x, M.iconsY);
      drawFitText(item.label, x, M.iconLabelY, 10, 'normal', F.text, C.deep, 84);
    }
  }

  function drawMiniIcon(type, cx, cy) {
    if (type === 'bonus') {
      ctx.fillStyle = C.accent;
      ctx.beginPath();
      ctx.arc(cx, cy, 11, 0, Math.PI * 2);
      ctx.fill();

      // Лампочка
      ctx.fillStyle = C.deep;
      ctx.beginPath();
      ctx.arc(cx, cy - 2, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(cx - 2, cy + 2, 4, 3);
    } else if (type === 'obstacle') {
      ctx.fillStyle = C.navy;
      roundRect(cx - 10, cy - 10, 20, 20, 5);
      ctx.fill();
      ctx.fillStyle = C.cream;
      ctx.fillRect(cx - 6, cy - 2, 12, 4);
    } else if (type === 'life') {
      drawHeart(cx, cy, 11, C.navy);
    }
  }

  // ---------- Препятствия и финиш ----------

  function drawObstacles() {
    const groundY = CONFIG.layout.groundY;
    for (let i = 0; i < state.obstacles.length; i++) {
      const o = state.obstacles[i];
      if (o.dead) continue;

      const x = o.x - state.worldX;
      if (x + o.w < -20 || x > W + 20) continue;

      const y = groundY - o.h;
      drawObstacleShape(o.type, x, y, o.w, o.h);
      drawObstaclePlate(o.name, x + o.w / 2, y - 6);
    }
  }

  // Кремовая плашка с названием препятствия
  function drawObstaclePlate(name, cx, bottomY) {
    const fontSize = CONFIG.obstacles.plateFontSize;
    const plateH = CONFIG.obstacles.plateHeight;

    ctx.font = 'bold ' + fontSize + 'px ' + F.text;
    const plateW = ctx.measureText(name).width + 16;
    let x = cx - plateW / 2;
    x = Math.max(4, Math.min(W - plateW - 4, x));
    const y = bottomY - plateH;

    ctx.fillStyle = C.cream;
    roundRect(x, y, plateW, plateH, 6);
    ctx.fill();

    drawText(name, x + plateW / 2, y + plateH - 7, fontSize, 'bold', F.text, C.deep);
  }

  // Каждое препятствие — плоская фигурка из простых форм
  function drawObstacleShape(type, x, y, w, h) {
    if (type === 'ghost') {
      // Призрак-простыня
      ctx.fillStyle = C.navy;
      ctx.beginPath();
      ctx.moveTo(x, y + h);
      ctx.lineTo(x, y + w / 2);
      ctx.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x + w * 0.75, y + h - 8);
      ctx.lineTo(x + w * 0.5, y + h);
      ctx.lineTo(x + w * 0.25, y + h - 8);
      ctx.closePath();
      ctx.fill();

      // Кремовые глаза
      ctx.fillStyle = C.cream;
      ctx.beginPath();
      ctx.arc(x + w * 0.35, y + 26, 4, 0, Math.PI * 2);
      ctx.arc(x + w * 0.65, y + 26, 4, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'papers') {
      // Стопка бумаг
      const sheetH = h * 0.34;
      for (let i = 0; i < 3; i++) {
        const sw = w - i * 8;
        const sx = x + i * 4;
        const sy = y + h - sheetH - i * h * 0.27;

        ctx.fillStyle = C.navy;
        roundRect(sx, sy, sw, sheetH, 2);
        ctx.fill();

        // Кремовые строчки
        ctx.fillStyle = C.cream;
        ctx.fillRect(sx + 6, sy + 5, sw - 12, 2);
        ctx.fillRect(sx + 6, sy + 10, sw - 18, 2);
      }
    } else if (type === 'door') {
      // Дверь с замком
      ctx.fillStyle = C.navy;
      roundRect(x, y, w, h, 10);
      ctx.fill();

      // Кремовый замок
      ctx.fillStyle = C.cream;
      roundRect(x + w / 2 - 7, y + h * 0.45, 14, 12, 3);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h * 0.45, 5, Math.PI, 0);
      ctx.fill();

      ctx.fillStyle = C.deep;
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h * 0.45 + 6, 2.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'sign') {
      // Табличка на столбе
      ctx.fillStyle = C.navy;
      ctx.fillRect(x + w / 2 - 5, y + 20, 10, h - 20);

      roundRect(x, y, w, 26, 4);
      ctx.fill();

      ctx.fillStyle = C.cream;
      ctx.fillRect(x + 7, y + 8, w - 14, 3);
      ctx.fillRect(x + 7, y + 16, w - 22, 3);
    } else if (type === 'call') {
      // Созвон на 2 часа: огромные часы
      const cx = x + w / 2;
      const cy = y + h / 2;

      // Корпус часов
      ctx.fillStyle = C.navy;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.min(w, h) / 2, 0, Math.PI * 2);
      ctx.fill();

      // Кремовый циферблат
      ctx.fillStyle = C.cream;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.min(w, h) * 0.36, 0, Math.PI * 2);
      ctx.fill();

      // Стрелки: часовая и минутная
      ctx.strokeStyle = C.navy;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy - Math.min(w, h) * 0.22);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.min(w, h) * 0.2, cy + 4);
      ctx.stroke();

      // Кнопка сверху
      ctx.fillStyle = C.navy;
      ctx.fillRect(cx - 6, y - 4, 12, 8);
    } else if (type === 'burnout') {
      // Усталость и выгорание: догорающая свеча
      ctx.fillStyle = C.navy;
      roundRect(x + w * 0.2, y + h * 0.34, w * 0.6, h * 0.66, 6);
      ctx.fill();

      // Кремовый воск, стекающий по свече
      ctx.fillStyle = C.cream;
      ctx.fillRect(x + w * 0.28, y + h * 0.42, w * 0.16, h * 0.16);
      ctx.fillRect(x + w * 0.56, y + h * 0.5, w * 0.14, h * 0.24);

      // Пламя — тёмно-силуэтное, как у остальных препятствий,
      // иначе кремовое пламя теряется на бежевом фоне
      ctx.fillStyle = C.navy;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.5, y + h * 0.02);
      ctx.lineTo(x + w * 0.68, y + h * 0.3);
      ctx.lineTo(x + w * 0.5, y + h * 0.34);
      ctx.lineTo(x + w * 0.32, y + h * 0.3);
      ctx.closePath();
      ctx.fill();
    } else if (type === 'deadline') {
      // Дедлайн еще вчера: календарь с «!»
      ctx.fillStyle = C.navy;
      roundRect(x, y + 8, w, h - 8, 6);
      ctx.fill();

      // Кремовая шапка календаря и кольца
      ctx.fillStyle = C.cream;
      ctx.fillRect(x, y + 8, w, 12);
      ctx.fillRect(x + 10, y, 5, 14);
      ctx.fillRect(x + w - 15, y, 5, 14);

      // Восклицательный знак
      drawText('!', x + w / 2, y + h - 10, 26, 'bold', F.text, C.cream);
    } else if (type === 'reorg') {
      // Реорганизация: стопка коробок со стрелками
      ctx.fillStyle = C.navy;

      // Нижняя коробка
      roundRect(x, y + h * 0.55, w * 0.62, h * 0.45, 3);
      ctx.fill();

      // Верхняя коробка
      roundRect(x + w * 0.34, y + h * 0.18, w * 0.62, h * 0.42, 3);
      ctx.fill();

      // Кремовые стрелки на коробках
      ctx.fillStyle = C.cream;
      ctx.fillRect(x + w * 0.16, y + h * 0.72, w * 0.28, 4);
      ctx.beginPath();
      ctx.moveTo(x + w * 0.5, y + h * 0.64);
      ctx.lineTo(x + w * 0.5, y + h * 0.88);
      ctx.lineTo(x + w * 0.58, y + h * 0.76);
      ctx.closePath();
      ctx.fill();

      ctx.fillRect(x + w * 0.5, y + h * 0.36, w * 0.28, 4);
      ctx.beginPath();
      ctx.moveTo(x + w * 0.84, y + h * 0.28);
      ctx.lineTo(x + w * 0.84, y + h * 0.52);
      ctx.lineTo(x + w * 0.92, y + h * 0.4);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Финишная дверь: «Работа мечты» на уровне 1 и «Должность мечты» на уровне 2
  function drawDoor() {
    const d = CONFIG.door;
    const doorWorldX = levelCfg().distance + CONFIG.layout.heroX - d.width / 2;
    const x = doorWorldX - state.worldX;
    if (x > W + 60) return;

    const y = CONFIG.layout.groundY - d.height;

    ctx.fillStyle = C.cream;
    roundRect(x, y, d.width, d.height, 10);
    ctx.fill();

    // Ручка
    ctx.fillStyle = C.accent;
    ctx.beginPath();
    ctx.arc(x + d.width - 18, y + d.height * 0.55, 6, 0, Math.PI * 2);
    ctx.fill();

    // Табличка над дверью
    const label = CONTENT.finishSign['level' + state.level];
    ctx.font = 'bold 13px ' + F.text;
    const plateW = ctx.measureText(label).width + 20;
    const plateX = x + d.width / 2 - plateW / 2;
    const plateY = y - 34;

    ctx.fillStyle = C.deep;
    roundRect(plateX, plateY, plateW, 24, 6);
    ctx.fill();
    drawText(label, x + d.width / 2, plateY + 16, 13, 'bold', F.text, C.cream);
  }

  // ---------- Бонусы ----------

  // Все бонусы уровня одним списком: категория, иконка, название
  function bonusList(level) {
    const list = [];
    const cats = CONTENT.bonuses.categories;
    const key = 'level' + level;
    for (let i = 0; i < cats.length; i++) {
      for (let j = 0; j < cats[i][key].length; j++) {
        list.push({
          category: cats[i].id,
          icon: cats[i].icon,
          name: cats[i][key][j]
        });
      }
    }
    return list;
  }

  // Раскладываем бонусы по дистанции: ровно count штук между первым и финишем
  function planBonusPositions(count) {
    const cfg = CONFIG.bonuses;
    const span = levelCfg().distance - cfg.endMargin - cfg.firstAt;
    const positions = [];
    const weights = [];
    let sum = 0;

    for (let i = 0; i < count; i++) {
      const w = randomBetween(1 - cfg.jitter, 1 + cfg.jitter);
      weights.push(w);
      sum += w;
    }

    let acc = 0;
    for (let i = 0; i < count; i++) {
      positions.push(cfg.firstAt + span * (acc / sum));
      acc += weights[i];
    }
    return positions;
  }

  function drawBonuses() {
    const groundY = CONFIG.layout.groundY;

    for (let i = 0; i < state.bonuses.length; i++) {
      const b = state.bonuses[i];
      if (b.taken) continue;

      const x = b.x - state.worldX;
      if (x < -b.r || x > W + b.r) continue;
      const y = groundY - b.height;

      // Акцентно-жёлтый круг
      ctx.fillStyle = C.accent;
      ctx.beginPath();
      ctx.arc(x, y, b.r, 0, Math.PI * 2);
      ctx.fill();

      if (b.type === 'life') {
        // «Второе дыхание»: сердечко вместо иконки категории
        drawHeart(x, y, b.r * 0.6, C.deep);
      } else {
        // Тёмно-синяя иконка категории, растёт вместе с кругом
        drawBonusIcon(b.icon, x, y - b.r * 0.08, b.r * 0.56);
      }

      // Подпись под кругом
      drawBonusLabel(b.name, x, y + b.r + 4);
    }
  }

  // Простые иконки категорий, рисуются фигурами
  function drawBonusIcon(icon, cx, cy, s) {
    ctx.fillStyle = C.deep;

    if (icon === 'bulb') {
      // Лампочка: колба и цоколь
      ctx.beginPath();
      ctx.arc(cx, cy - s * 0.2, s * 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(cx - s * 0.24, cy + s * 0.3, s * 0.48, s * 0.4);
    } else if (icon === 'people') {
      // Два человечка: головы и плечи
      ctx.beginPath();
      ctx.arc(cx - s * 0.34, cy - s * 0.42, s * 0.28, 0, Math.PI * 2);
      ctx.arc(cx + s * 0.34, cy - s * 0.14, s * 0.28, 0, Math.PI * 2);
      ctx.fill();
      roundRect(cx - s * 0.74, cy - s * 0.06, s * 0.62, s * 0.5, s * 0.2);
      ctx.fill();
      roundRect(cx + s * 0.02, cy + s * 0.2, s * 0.62, s * 0.5, s * 0.2);
      ctx.fill();
    } else if (icon === 'bolt') {
      // Молния
      ctx.beginPath();
      ctx.moveTo(cx + s * 0.22, cy - s * 0.78);
      ctx.lineTo(cx - s * 0.48, cy + s * 0.08);
      ctx.lineTo(cx - s * 0.02, cy + s * 0.08);
      ctx.lineTo(cx - s * 0.22, cy + s * 0.78);
      ctx.lineTo(cx + s * 0.48, cy - s * 0.1);
      ctx.lineTo(cx + s * 0.02, cy - s * 0.1);
      ctx.closePath();
      ctx.fill();
    } else {
      // Бумажный самолётик
      ctx.beginPath();
      ctx.moveTo(cx + s * 0.8, cy - s * 0.62);
      ctx.lineTo(cx - s * 0.8, cy + s * 0.02);
      ctx.lineTo(cx + s * 0.1, cy + s * 0.34);
      ctx.lineTo(cx + s * 0.3, cy + s * 0.8);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Кремовая плашка с названием бонуса. Длинное название переносится
  // на две строки, плашка не выходит за край поля.
  function drawBonusLabel(name, cx, topY) {
    const cfg = CONFIG.bonuses;
    const fontSize = cfg.labelFontSize;
    const lineHeight = fontSize + 3;

    // Строки подписи
    const lines = wrapLines(name, cfg.labelWidthMax - 12, fontSize, 'bold', F.text);

    // Ширина плашки по самой длинной строке
    ctx.font = 'bold ' + fontSize + 'px ' + F.text;
    let w = 0;
    for (let i = 0; i < lines.length; i++) {
      w = Math.max(w, ctx.measureText(lines[i]).width);
    }
    w = Math.min(w + 12, cfg.labelWidthMax);
    const h = lines.length * lineHeight + 6;

    // Держим плашку внутри поля
    const x = Math.max(2, Math.min(W - w - 2, cx - w / 2));

    ctx.fillStyle = C.cream;
    roundRect(x, topY, w, h, 6);
    ctx.fill();

    for (let i = 0; i < lines.length; i++) {
      drawText(lines[i], x + w / 2, topY + 3 + fontSize + i * lineHeight,
        fontSize, 'bold', F.text, C.deep);
    }
  }

  // Всплывающий текст после сбора
  function drawBonusPopups() {
    const cfg = CONFIG.bonuses.popup;
    for (let i = 0; i < state.bonusPopups.length; i++) {
      const p = state.bonusPopups[i];
      // В конце плавно растворяется
      ctx.globalAlpha = Math.min(1, p.life / 0.35);
      drawFitText(p.text, W / 2, p.y, cfg.fontSize, 'bold', F.title, C.deep, W - 24);
      ctx.globalAlpha = 1;
    }
  }

  // ---------- Мини-события ----------

  function eventCardRect(i) {
    const p = CONFIG.events.panel;
    return {
      x: p.x + p.padding,
      y: p.y + p.cardTop + i * (p.cardHeight + p.cardGap),
      w: p.w - p.padding * 2,
      h: p.cardHeight
    };
  }

  // Панель: вопрос, две карточки и полоса таймера
  function drawEventPanel() {
    const ev = state.event;
    if (!ev) return;

    const cfg = CONFIG.events;
    const p = cfg.panel;

    // Затемняем бег, чтобы панель читалась
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = C.navy;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;

    // Кремовая панель
    ctx.fillStyle = C.cream;
    roundRect(p.x, p.y, p.w, p.h, p.radius);
    ctx.fill();

    // Вопрос
    const questionLines = wrapLines(
      ev.question, p.w - p.padding * 2, p.questionFontSize, 'bold', F.title);
    for (let i = 0; i < questionLines.length; i++) {
      drawText(questionLines[i], W / 2,
        p.y + p.questionTop + i * p.questionLineHeight,
        p.questionFontSize, 'bold', F.title, C.deep);
    }

    // Карточки с ответами
    for (let i = 0; i < ev.options.length; i++) {
      const r = eventCardRect(i);

      ctx.fillStyle = C.navy;
      roundRect(r.x, r.y, r.w, r.h, 14);
      ctx.fill();

      // Текст карточки по центру, длинный переносится на две строки
      const lines = wrapLines(
        ev.options[i].text, r.w - 24, p.cardFontSize, 'bold', F.text);
      const firstY = r.y + r.h / 2 -
        ((lines.length - 1) * p.cardLineHeight) / 2 + p.cardFontSize * 0.35;
      for (let j = 0; j < lines.length; j++) {
        drawText(lines[j], r.x + r.w / 2, firstY + j * p.cardLineHeight,
          p.cardFontSize, 'bold', F.text, C.cream);
      }
    }

    // Полоса таймера: заполнена, пока время идёт
    const tx = p.x + p.padding;
    const ty = p.y + p.timerTop;
    const tw = p.w - p.padding * 2;

    ctx.fillStyle = C.city;
    roundRect(tx, ty, tw, p.timerHeight, p.timerHeight / 2);
    ctx.fill();

    const left = Math.max(0, ev.timer) / cfg.timer;
    if (left > 0) {
      ctx.fillStyle = C.deep;
      roundRect(tx, ty, Math.max(tw * left, p.timerHeight), p.timerHeight,
        p.timerHeight / 2);
      ctx.fill();
    }
  }

  // Большая плашка поверх игры: иконка, название и описание эффекта.
  // Пока она видна, мир стоит на паузе (см. updateRun).
  function drawEventBanner() {
    if (!state.eventBanner) return;

    const cfg = CONFIG.events.banner;
    const b = state.eventBanner;
    const maxW = Math.min(cfg.maxWidth, W - 32);
    const innerW = maxW - cfg.paddingX * 2;

    const titleLines = wrapLines(b.title, innerW, cfg.titleFontSize, 'bold', F.title);
    const textLines = wrapLines(b.text, innerW, cfg.textFontSize, 'normal', F.text);

    // Ширина плашки по самой длинной строке
    let textW = 0;
    ctx.font = 'bold ' + cfg.titleFontSize + 'px ' + F.title;
    for (let i = 0; i < titleLines.length; i++) {
      textW = Math.max(textW, ctx.measureText(titleLines[i]).width);
    }
    ctx.font = 'normal ' + cfg.textFontSize + 'px ' + F.text;
    for (let i = 0; i < textLines.length; i++) {
      textW = Math.max(textW, ctx.measureText(textLines[i]).width);
    }

    const w = Math.min(maxW, textW + cfg.paddingX * 2);
    const h = cfg.paddingY * 2 + cfg.iconRadius * 2 + cfg.iconGap +
      titleLines.length * cfg.titleLineHeight + cfg.titleGap +
      textLines.length * cfg.textLineHeight;
    const x = (W - w) / 2;
    const y = cfg.centerY - h / 2;

    // Затемняем игру, чтобы плашку ничто не отвлекало
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = C.navy;
    ctx.fillRect(0, 0, W, H);

    // В конце плашка плавно растворяется
    ctx.globalAlpha = Math.min(1, b.life / 0.3);
    ctx.fillStyle = C.accent;
    roundRect(x, y, w, h, 18);
    ctx.fill();

    // Крупная иконка эффекта в кремовом круге
    const iconCx = W / 2;
    const iconCy = y + cfg.paddingY + cfg.iconRadius;
    ctx.fillStyle = C.cream;
    ctx.beginPath();
    ctx.arc(iconCx, iconCy, cfg.iconRadius, 0, Math.PI * 2);
    ctx.fill();
    drawEffectIcon(b.id, iconCx, iconCy, cfg.iconRadius * 0.62);

    // Название эффекта крупно
    const titleTop = iconCy + cfg.iconRadius + cfg.iconGap;
    let lineY = titleTop + cfg.titleFontSize;
    for (let i = 0; i < titleLines.length; i++) {
      drawText(titleLines[i], W / 2, lineY, cfg.titleFontSize, 'bold', F.title, C.deep);
      lineY += cfg.titleLineHeight;
    }

    // Описание: что даёт эффект
    lineY = titleTop + titleLines.length * cfg.titleLineHeight +
      cfg.titleGap + cfg.textFontSize;
    for (let i = 0; i < textLines.length; i++) {
      drawText(textLines[i], W / 2, lineY, cfg.textFontSize, 'normal', F.text, C.deep);
      lineY += cfg.textLineHeight;
    }
    ctx.globalAlpha = 1;
  }

  // Короткая пауза после плашки: крупная надпись, чтобы собраться
  function drawReadyHint() {
    if (!state.eventReady) return;

    const cfg = CONFIG.events.ready;
    const text = CONTENT.events.readyText;

    ctx.font = 'bold ' + cfg.fontSize + 'px ' + F.title;
    const w = Math.min(W - 40, ctx.measureText(text).width + cfg.paddingX * 2);
    const h = cfg.fontSize + cfg.paddingY * 2;
    const x = (W - w) / 2;
    const y = cfg.centerY - h / 2;

    ctx.globalAlpha = Math.min(1, state.eventReady.life / 0.3);
    ctx.fillStyle = C.cream;
    roundRect(x, y, w, h, 14);
    ctx.fill();

    drawFitText(text, W / 2, y + cfg.paddingY + cfg.fontSize,
      cfg.fontSize, 'bold', F.title, C.deep, w - cfg.paddingX * 2);
    ctx.globalAlpha = 1;
  }

  // Иконка эффекта с таймером в HUD, рядом со счётчиком бонусов
  function drawEffectHud() {
    if (!state.effect) return;

    const cfg = CONFIG.effects.hud;

    // Кремовая плашка, чтобы синяя иконка читалась на фоне
    ctx.fillStyle = C.cream;
    roundRect(cfg.x, cfg.y, cfg.w, cfg.h, 8);
    ctx.fill();

    drawEffectIcon(state.effect.id, cfg.x + cfg.iconOffsetX, cfg.y + cfg.h / 2, 8);

    const seconds = Math.ceil(state.effect.time);
    drawText(String(seconds) + CONTENT.effects.secondsSuffix,
      cfg.x + cfg.timerOffsetX, cfg.y + cfg.h / 2 + 4,
      cfg.fontSize, 'bold', F.text, C.deep);
  }

  // Простые плоские иконки эффектов, рисуются фигурами
  function drawEffectIcon(id, cx, cy, s) {
    ctx.fillStyle = C.navy;

    if (id === 'shield') {
      // Щит
      ctx.beginPath();
      ctx.moveTo(cx, cy - s);
      ctx.lineTo(cx + s * 0.85, cy - s * 0.55);
      ctx.lineTo(cx + s * 0.7, cy + s * 0.35);
      ctx.lineTo(cx, cy + s);
      ctx.lineTo(cx - s * 0.7, cy + s * 0.35);
      ctx.lineTo(cx - s * 0.85, cy - s * 0.55);
      ctx.closePath();
      ctx.fill();
    } else if (id === 'magnet') {
      // Магнит: верхняя дуга и две ножки
      ctx.strokeStyle = C.navy;
      ctx.lineWidth = s * 0.6;
      ctx.beginPath();
      ctx.arc(cx, cy + s * 0.1, s * 0.6, Math.PI, 0);
      ctx.stroke();
      ctx.fillRect(cx - s * 0.9, cy + s * 0.1, s * 0.6, s * 0.65);
      ctx.fillRect(cx + s * 0.3, cy + s * 0.1, s * 0.6, s * 0.65);
    } else if (id === 'double') {
      // Двойные очки: «×2»
      drawText('×2', cx, cy + s * 0.55, s * 1.5, 'bold', F.text, C.navy);
    } else {
      // Рывок: стрелка вправо
      ctx.fillRect(cx - s, cy - s * 0.2, s * 1.1, s * 0.4);
      ctx.beginPath();
      ctx.moveTo(cx + s * 0.1, cy - s * 0.7);
      ctx.lineTo(cx + s, cy);
      ctx.lineTo(cx + s * 0.1, cy + s * 0.7);
      ctx.closePath();
      ctx.fill();
    }
  }

  // ---------- Игра ----------

  function drawHud() {
    // Сердечки: слева сверху
    for (let i = 0; i < CONFIG.lives.start; i++) {
      drawHeart(24 + i * 26, 32, 11, i < state.lives ? C.deep : C.cream);
    }

    // Полоса прогресса
    const barX = 104;
    const barY = 24;
    const barW = 170;
    const barH = 8;

    ctx.fillStyle = C.cream;
    roundRect(barX, barY, barW, barH, 4);
    ctx.fill();

    const progress = Math.min(state.worldX / levelCfg().distance, 1);
    if (progress > 0) {
      ctx.fillStyle = C.deep;
      roundRect(barX, barY, Math.max(barW * progress, 8), barH, 4);
      ctx.fill();
    }

    // Общий счётчик бонусов: под сердечками
    ctx.fillStyle = C.accent;
    ctx.beginPath();
    ctx.arc(24, 66, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = C.deep;
    drawStar(24, 66, 6.5, 3);
    drawText(String(state.bonusTotal), 46, 71, 15, 'bold', F.text, C.deep);
  }

  // Мигающая подсказка «Тап!» до первого прыжка. Только на уровне 1.
  function drawTapHint() {
    if (state.level !== 1) return;
    if (state.jumped || state.time > CONFIG.hint.duration) return;
    if (Math.floor(state.time * 3) % 2 === 1) return;

    const x = CONFIG.layout.heroX;
    const y = CONFIG.layout.groundY - CONFIG.layout.heroHeight - 56;
    const w = 76;
    const h = 32;

    ctx.fillStyle = C.cream;
    roundRect(x - w / 2, y, w, h, 10);
    ctx.fill();
    drawFitText(CONTENT.tapHint, x, y + 22, 20, 'bold', F.text, C.deep, w - 12);
  }

  // ---------- Пауза ----------

  // Кнопка паузы видна только в обычном беге. Во время мини-события
  // её нет: иначе можно было бы остановить таймер ответа.
  function pauseButtonVisible() {
    return state.screen === 'run' && !state.paused &&
      !state.event && !state.eventBanner && !state.eventReady;
  }

  function pauseButtonRect() {
    const b = CONFIG.pause.button;
    return {
      x: b.x - b.radius,
      y: b.y - b.radius,
      w: b.radius * 2,
      h: b.radius * 2
    };
  }

  function pauseResumeRect() {
    const p = CONFIG.pause.panel;
    return {
      x: (W - p.buttonWidth) / 2,
      y: p.y + p.buttonTop,
      w: p.buttonWidth,
      h: p.buttonHeight
    };
  }

  function pauseGame() {
    if (state.screen !== 'run' || state.paused) return;
    if (state.event || state.eventBanner || state.eventReady) return;
    state.paused = true;
    draw();
  }

  function resumeGame() {
    if (!state.paused) return;
    state.paused = false;
    // Время кадра начинаем заново, чтобы мир не прыгнул вперёд
    state.lastTime = performance.now();
    draw();
  }

  // Кремовая кнопка с двумя тёмно-синими полосками
  function drawPauseButton() {
    const b = CONFIG.pause.button;

    ctx.fillStyle = C.cream;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = C.deep;
    ctx.fillRect(b.x - 6, b.y - 7, 4, 14);
    ctx.fillRect(b.x + 2, b.y - 7, 4, 14);
  }

  // Карточка «Пауза» поверх затемнённой игры
  function drawPauseOverlay() {
    const p = CONFIG.pause.panel;

    // Затемняем игру, чтобы карточка читалась
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = C.navy;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;

    // Кремовая карточка
    ctx.fillStyle = C.cream;
    roundRect(p.x, p.y, p.w, p.h, p.radius);
    ctx.fill();

    drawText(CONTENT.pause.title, W / 2, p.y + p.titleTop,
      p.titleFontSize, 'bold', F.title, C.deep);

    const lines = wrapLines(CONTENT.pause.text, p.textWidth,
      p.textFontSize, 'normal', F.text);
    for (let i = 0; i < lines.length; i++) {
      drawText(lines[i], W / 2, p.y + p.textTop + i * p.textLineHeight,
        p.textFontSize, 'normal', F.text, C.deep);
    }

    // Кнопка «Продолжить»
    const btn = pauseResumeRect();
    ctx.fillStyle = C.navy;
    roundRect(btn.x, btn.y, btn.w, btn.h, 14);
    ctx.fill();
    drawFitText(CONTENT.pause.button, W / 2, btn.y + btn.h / 2 + 6,
      p.buttonFontSize, 'bold', F.text, C.cream, btn.w - 24);
  }

  function drawRun() {
    drawBackground();
    drawGround(true);
    drawDoor();
    drawObstacles();
    drawBonuses();

    // После столкновения герой мигает
    const blink = state.invuln > 0 && Math.floor(state.invuln * 10) % 2 === 0;
    if (!blink) {
      const hero = CONTENT.heroes[state.hero];
      drawHero(
        CONFIG.layout.heroX,
        CONFIG.layout.groundY - state.jumpY,
        CONFIG.layout.heroHeight,
        hero.id,
        state.phase,
        true,
        !state.onGround
      );
    }

    drawBonusPopups();
    drawHud();
    drawEffectHud();
    drawTapHint();
    drawEventBanner();
    drawReadyHint();
    drawEventPanel();
    if (pauseButtonVisible()) drawPauseButton();
    if (state.paused) drawPauseOverlay();
  }

  // ---------- Экраны победы и поражения ----------

  // Строки на кнопке: перенос задаётся в content.js символом \n
  function endButtonLines(text) {
    const e = CONFIG.layout.end;
    return wrapLines(text, e.buttonWidth - e.buttonPaddingX * 2, e.buttonFontSize, 'bold', F.text);
  }

  function endButtonRect() {
    const e = CONFIG.layout.end;
    const lines = endButtonLines(endScreenContent().button);
    // Кнопка становится выше по числу строк, шрифт остаётся крупным
    const h = Math.max(
      e.buttonHeight,
      lines.length * e.buttonLineHeight + e.buttonPaddingY * 2
    );
    return { x: (W - e.buttonWidth) / 2, y: e.buttonTop, w: e.buttonWidth, h: h };
  }

  // Тексты экрана в зависимости от исхода и уровня
  function endScreenContent() {
    if (state.screen === 'win2') return CONTENT.screens.win2;
    if (state.screen === 'transition') return CONTENT.screens.transition;
    if (state.screen === 'final') {
      const final = CONTENT.screens.final;
      const prediction = final.predictions[state.prediction];
      return {
        title: final.title,
        text: prediction ? prediction.text : '',
        links: prediction ? prediction.links : [],
        button: final.button
      };
    }
    return state.level === 2 ? CONTENT.screens.lose2 : CONTENT.screens.lose1;
  }

  // Категория с наибольшим счётом за оба уровня.
  // При равенстве выбираем случайную из лидирующих.
  function pickPrediction() {
    const cats = CONTENT.bonuses.categories;
    let best = -1;
    let leaders = [];

    for (let i = 0; i < cats.length; i++) {
      const score = state.bonusByCategory[cats[i].id] || 0;
      if (score > best) {
        best = score;
        leaders = [cats[i].id];
      } else if (score === best) {
        leaders.push(cats[i].id);
      }
    }
    return leaders[Math.floor(Math.random() * leaders.length)];
  }

  // ---------- Сцены экранов: переход, поражения, победа, предсказания ----------

  // Сцена для каждого предсказания: ключ — id категории из content.js
  const FINAL_SCENES = {
    knowledge: 'finalKnowledge',
    contacts: 'finalContacts',
    energy: 'finalEnergy',
    courage: 'finalCourage'
  };

  // Имя сцены для текущего экрана. null — сцены нет.
  function endSceneName() {
    if (state.screen === 'transition') return 'transition';
    if (state.screen === 'win2') return 'win';
    if (state.screen === 'lose') return state.level === 2 ? 'lose2' : 'lose1';
    if (state.screen === 'final') return FINAL_SCENES[state.prediction] || null;
    return null;
  }

  // Цвет из палитры по имени из config.js
  function paletteColor(name) {
    return CONFIG.colors[name] || name;
  }

  // У экранов предсказаний свой набор декора
  function isFinalScene(name) {
    return name.indexOf('final') === 0;
  }

  // Фон, полоса пола, декор, крупный предмет и герой.
  // Всё плоское: только заливки, без градиентов, теней и обводок.
  function drawEndScene(name) {
    const sc = CONFIG.layout.end.scene;
    const scene = CONFIG.scenes[name];
    const final = isFinalScene(name);

    // Ровный фон поля
    ctx.fillStyle = paletteColor(scene.bg);
    ctx.fillRect(0, 0, W, H);

    // Самый дальний слой — ёлка: она за полосой пола, героем и предметом
    if (final) drawDecorTree(scene);

    // Полоса пола под героем и предметом
    ctx.fillStyle = paletteColor(scene.floor);
    ctx.fillRect(0, sc.floorY, W, sc.floorHeight);

    // Верхний край сцены: гирлянда и шары на ниточках
    if (final) {
      drawDecorGarland();
      drawDecorBalls();
    }

    // Один крупный предмет справа
    if (name === 'transition') {
      drawFolderObject(sc.objectX, sc.floorY);
    } else if (name === 'lose1') {
      drawClosedDoorObject(sc.objectX, sc.floorY);
    } else if (name === 'lose2') {
      drawCandleObject(sc.objectX, sc.floorY);
    } else if (name === 'win') {
      drawArchObject(sc.objectX, sc.floorY);
    } else if (name === 'finalKnowledge') {
      drawBulbObject(sc.objectX, sc.floorY);
    } else if (name === 'finalEnergy') {
      drawBoltObject(sc.objectX, sc.floorY);
    } else if (name === 'finalContacts') {
      drawPeopleObject(sc.objectX, sc.floorY);
    } else if (name === 'finalCourage') {
      drawPlaneObject(sc.objectX, sc.floorY);
    }

    // Герой стоит слева в обычной позе (без анимации бега)
    const hero = CONTENT.heroes[state.hero];
    drawHero(sc.heroX, sc.floorY, sc.heroHeight, hero.id, 0, false, false);

    // Передний слой — падающие конфетти и снег
    if (final) drawDecorParticles();
  }

  // Папка с галочкой: оффер получен
  function drawFolderObject(cx, baseY) {
    const w = 150;
    const h = 100;
    const x = cx - w / 2;
    const y = baseY - h;

    // Бумаги, торчащие из папки справа
    ctx.fillStyle = C.cream;
    ctx.fillRect(x + 62, y - 26, w - 80, 38);

    // Ярлычок папки слева
    ctx.fillStyle = C.navy;
    roundRect(x, y - 14, 62, 24, 6);
    ctx.fill();

    // Корпус папки
    roundRect(x, y, w, h, 8);
    ctx.fill();

    // Кремовая полоска-сгиб сверху
    ctx.fillStyle = C.cream;
    ctx.fillRect(x + 10, y + 12, w - 20, 6);

    // Акцентная галочка
    const cy = y + h * 0.6;
    ctx.strokeStyle = C.accent;
    ctx.lineWidth = 18;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 34, cy - 4);
    ctx.lineTo(cx - 10, cy + 20);
    ctx.lineTo(cx + 32, cy - 26);
    ctx.stroke();
  }

  // Закрытая дверь с замком: вакансия закрыта
  function drawClosedDoorObject(cx, baseY) {
    const w = 104;
    const h = 148;
    const x = cx - w / 2;
    const y = baseY - h;

    // Тёмно-синяя коробка двери
    ctx.fillStyle = C.navy;
    roundRect(x - 8, y - 10, w + 16, h + 10, 10);
    ctx.fill();

    // Кремовое полотно
    ctx.fillStyle = C.cream;
    roundRect(x + 10, y + 8, w - 20, h - 18, 6);
    ctx.fill();

    // Замок: синяя пластина и дужка
    const lockY = y + h * 0.48;
    ctx.fillStyle = C.navy;
    roundRect(cx - 22, lockY, 44, 34, 6);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, lockY, 15, Math.PI, 0);
    ctx.arc(cx, lockY, 7, 0, Math.PI, true);
    ctx.closePath();
    ctx.fill();

    // Акцентная замочная скважина
    ctx.fillStyle = C.accent;
    ctx.beginPath();
    ctx.arc(cx, lockY + 12, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - 4, lockY + 14);
    ctx.lineTo(cx + 4, lockY + 14);
    ctx.lineTo(cx + 3, lockY + 26);
    ctx.lineTo(cx - 3, lockY + 26);
    ctx.closePath();
    ctx.fill();
  }

  // Догоревшая свеча: выгорание и усталость.
  // Низкий огарок с косым оплывшим верхом, без пламени, в лужице воска и с дымком.
  function drawCandleObject(cx, baseY) {
    const w = 32;              // ширина огарка
    const h = 32;              // высота огарка: примерно треть прежней свечи
    const x = cx - w / 2;
    const top = baseY - h;     // верх огарка

    // Лужица воска вокруг основания: плоский кремовый овал
    ctx.fillStyle = C.cream;
    ctx.beginPath();
    ctx.ellipse(cx, baseY + 1, 30, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Тело огарка
    ctx.fillStyle = C.navy;
    ctx.fillRect(x, top + 3, w, h - 3);

    // Кремовая оплывшая поверхность воска: косой, чуть неровный верх
    ctx.fillStyle = C.cream;
    ctx.beginPath();
    ctx.ellipse(cx, top + 4, w / 2 + 2, 5, -0.13, 0, Math.PI * 2);
    ctx.fill();

    // Потёки воска по краям: левый длиннее, правый короче
    roundRect(x + 1, top + 5, 5, 15, 2.5);
    ctx.fill();
    roundRect(x + w - 6, top + 6, 5, 10, 2.5);
    ctx.fill();

    // Тёмный фитиль: короткий, слегка загнутый, без пламени
    ctx.strokeStyle = C.deep;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + 1, top + 3);
    ctx.quadraticCurveTo(cx + 3, top - 3, cx - 2, top - 9);
    ctx.stroke();

    // Дым: три маленьких завитка в тоне чуть темнее фона
    ctx.strokeStyle = C.level2Smoke;
    ctx.beginPath();
    ctx.moveTo(cx, top - 16);
    ctx.quadraticCurveTo(cx - 14, top - 26, cx - 4, top - 36);
    ctx.quadraticCurveTo(cx + 5, top - 43, cx - 2, top - 50);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx + 8, top - 20);
    ctx.quadraticCurveTo(cx + 20, top - 30, cx + 12, top - 39);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx - 10, top - 22);
    ctx.quadraticCurveTo(cx - 22, top - 30, cx - 16, top - 37);
    ctx.stroke();
  }

  // Арка-проход на светлую сторону: должность мечты.
  // Плоская сцена: тёмно-синяя рамка с закруглённым верхом, светлый проход,
  // лучи вокруг и дорожка света на полу. Без градиентов и обводок.
  function drawArchObject(cx, baseY) {
    const a = CONFIG.layout.end.scene.arch;
    const x = cx - a.width / 2;   // левый край арки
    const y = baseY - a.height;   // верх арки

    // Пять лучей вокруг арки: тон чуть темнее фона, чтобы не спорить с ним.
    // Лучи расходятся веером из верхней части арки.
    const rayAngles = [158, 124, 90, 56, 22]; // углы в градусах: слева направо
    const rayCenterY = y + a.width / 2;       // центр скруглённого верха арки
    ctx.fillStyle = C.winRay;

    for (let i = 0; i < rayAngles.length; i++) {
      const angle = rayAngles[i] * Math.PI / 180;
      const dx = Math.cos(angle);
      const dy = -Math.sin(angle);   // на экране ось Y идёт вниз

      // Основание луча у арки и вершина луча снаружи
      const bx = cx + dx * 38;
      const by = rayCenterY + dy * 38;
      const tx = cx + dx * 98;
      const ty = rayCenterY + dy * 98;

      // Полуширина основания: поперёк направления луча
      const px = -dy * 10;
      const py = dx * 10;

      ctx.beginPath();
      ctx.moveTo(bx - px, by - py);
      ctx.lineTo(tx, ty);
      ctx.lineTo(bx + px, by + py);
      ctx.closePath();
      ctx.fill();
    }

    // Дорожка света на полу перед аркой: светлая трапеция
    ctx.fillStyle = C.cream;
    ctx.beginPath();
    ctx.moveTo(x + 4, baseY - 6);
    ctx.lineTo(x + a.width - 4, baseY - 6);
    ctx.lineTo(x + a.width + 30, baseY + 18);
    ctx.lineTo(x - 30, baseY + 18);
    ctx.closePath();
    ctx.fill();

    // Тёмно-синяя рамка арки с закруглённым верхом
    ctx.fillStyle = C.navy;
    archPath(cx, baseY, a.width, a.height);
    ctx.fill();

    // Светлый проход внутри рамки
    ctx.fillStyle = C.cream;
    archPath(cx, baseY, a.width - a.frame * 2, a.height - a.frame);
    ctx.fill();

    // Вторая, меньшая арка чуть светлее — проход уходит в глубину
    ctx.fillStyle = C.creamLight;
    archPath(cx, baseY, a.width - a.frame * 2 - a.depth * 2, a.height - a.frame - a.depth);
    ctx.fill();
  }

  // Контур арки: прямые бока и закруглённый верх.
  // Рисуется от левого нижнего угла по часовой стрелке.
  function archPath(cx, baseY, w, h) {
    const r = w / 2;            // радиус закруглённого верха
    const x = cx - w / 2;
    const y = baseY - h;
    ctx.beginPath();
    ctx.moveTo(x, baseY);
    ctx.lineTo(x, y + r);
    ctx.arc(cx, y + r, r, Math.PI, 0);
    ctx.lineTo(x + w, baseY);
    ctx.closePath();
  }

  // ---------- Декор экранов предсказаний ----------

  // Частицы декора создаются один раз при первом показе предсказания
  const decorParticles = { ready: false, confetti: [], snow: [] };

  // Цвет дальних домов на фоне сцены: он же цвет ёлки
  function sceneCityColor(scene) {
    return paletteColor(scene.floor);
  }

  // Ёлка: три плоских треугольника, ствол, звезда, шарики и гирлянда.
  // Она самая дальняя в сцене, поэтому рисуется первой.
  function drawDecorTree(scene) {
    const d = CONFIG.finalDecor.tree;
    if (!d.enabled) return;

    const sc = CONFIG.layout.end.scene;
    const h = sc.floorY * d.heightRatio; // высота ёлки
    const cx = d.x;
    const baseY = sc.floorY;
    const halfW = d.width / 2;
    const color = sceneCityColor(scene);

    // Ярусы: от нижнего к верхнему. Доли высоты от земли и доли ширины.
    const tiers = [
      { top: 0.45, base: 0, half: 1 },
      { top: 0.75, base: 0.35, half: 0.78 },
      { top: 1, base: 0.62, half: 0.55 }
    ];

    // Ствол
    ctx.fillStyle = C.navy;
    ctx.fillRect(cx - 6, baseY - 10, 12, 10);

    // Крона
    ctx.fillStyle = color;
    for (let i = 0; i < tiers.length; i++) {
      const t = tiers[i];
      const apexY = baseY - h * t.top;
      const botY = baseY - h * t.base;
      const w = halfW * t.half;
      ctx.beginPath();
      ctx.moveTo(cx, apexY);
      ctx.lineTo(cx + w, botY);
      ctx.lineTo(cx - w, botY);
      ctx.closePath();
      ctx.fill();
    }

    // Шарики: жёлтые и кремовые, по одному на ярус и между ними
    for (let i = 0; i < d.ornaments; i++) {
      const yf = 0.12 + (i / Math.max(1, d.ornaments - 1)) * 0.72;
      const w = treeHalfWidthAt(yf, tiers, halfW);
      const side = i % 2 === 0 ? -1 : 1;
      const ox = cx + side * w * 0.52;
      const oy = baseY - h * yf;
      ctx.fillStyle = i % 2 === 0 ? C.accent : C.cream;
      ctx.beginPath();
      ctx.arc(ox, oy, d.ornamentRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Одна простая гирлянда из кружков поперёк нижнего яруса
    for (let i = 0; i < d.garlandDots; i++) {
      const k = d.garlandDots === 1 ? 0.5 : i / (d.garlandDots - 1);
      const yf = 0.3 + Math.sin(k * Math.PI) * 0.1;
      const w = treeHalfWidthAt(yf, tiers, halfW);
      const ox = cx + (k - 0.5) * 2 * w * 0.7;
      const oy = baseY - h * yf;
      ctx.fillStyle = C.accent;
      ctx.beginPath();
      ctx.arc(ox, oy, d.dotRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Звезда на макушке
    ctx.fillStyle = C.accent;
    drawStar(cx, baseY - h - d.starRadius * 0.6, d.starRadius, d.starRadius * 0.45);
  }

  // Полуширина кроны ёлки на высоте yf (доля высоты от земли)
  function treeHalfWidthAt(yf, tiers, halfW) {
    let w = 0;
    for (let i = 0; i < tiers.length; i++) {
      const t = tiers[i];
      if (yf < t.base || yf > t.top) continue;
      const k = (t.top - yf) / (t.top - t.base);
      w = Math.max(w, halfW * t.half * k);
    }
    return w;
  }

  // Гирлянда по верхнему краю сцены: дуга из кружков,
  // цвета чередуются: жёлтый, кремовый, тёмно-синий.
  function drawDecorGarland() {
    const d = CONFIG.finalDecor.garland;
    if (!d.enabled) return;

    const colors = [C.accent, C.cream, C.navy];
    const steps = Math.floor((W - 24) / d.gap); // промежутков между кружками
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = 12 + t * (W - 24);
      const y = d.topY + Math.sin(t * Math.PI) * d.sag;
      ctx.fillStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.arc(x, y, d.dotRadius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Шары на ниточках сверху, разного размера
  function drawDecorBalls() {
    const d = CONFIG.finalDecor.balls;
    if (!d.enabled) return;

    const colors = [C.cream, C.accent, C.navy];
    const n = Math.min(d.count, d.x.length, d.topY.length);
    for (let i = 0; i < n; i++) {
      const scale = d.radiusScale[i] || 1;
      const r = d.radius * scale;
      const x = d.x[i];
      const y = d.topY[i];

      // Ниточка от верхнего края сцены
      ctx.fillStyle = C.navy;
      ctx.fillRect(x - 1, 0, 2, y - r);

      // Шар
      ctx.fillStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Падающие конфетти и снег. Живут только в области сцены,
  // поэтому не задевают текст и кнопку.
  function drawDecorParticles() {
    const d = CONFIG.finalDecor;
    if (!d.confetti.enabled && !d.snow.enabled) return;
    if (!decorParticles.ready) buildDecorParticles();

    const band = CONFIG.layout.end.scene.floorY; // ниже — уже текст
    const t = state.decorTime;

    // Конфетти: прямоугольники, кружки и треугольники
    if (d.confetti.enabled) {
      for (let i = 0; i < decorParticles.confetti.length; i++) {
        const p = decorParticles.confetti[i];
        const y = (p.y + t * p.speed) % band;
        const half = p.size / 2;

        ctx.save();
        ctx.translate(p.x, y);
        ctx.rotate(p.angle + t * 0.9);
        ctx.fillStyle = p.color;

        if (p.shape === 'rect') {
          ctx.fillRect(-half, -half / 2, p.size, p.size / 2);
        } else if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, half, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(0, -half);
          ctx.lineTo(half, half);
          ctx.lineTo(-half, half);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // Снежинки: кружки и звёздочки, слегка покачиваются
    if (d.snow.enabled) {
      for (let i = 0; i < decorParticles.snow.length; i++) {
        const p = decorParticles.snow[i];
        const y = (p.y + t * p.speed) % band;
        const x = p.x + Math.sin(t * 0.6 + p.phase) * 6;

        ctx.fillStyle = C.cream;
        if (p.star) {
          drawStar(x, y, p.size * 1.6, p.size * 0.7);
        } else {
          ctx.beginPath();
          ctx.arc(x, y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  // Один раз заполняем частицы случайными местами и скоростями
  function buildDecorParticles() {
    const d = CONFIG.finalDecor;
    const band = CONFIG.layout.end.scene.floorY;
    decorParticles.confetti = [];
    decorParticles.snow = [];
    decorParticles.ready = true;

    if (d.confetti.enabled) {
      const colors = [C.accent, C.cream, C.navy, C.sky];
      const shapes = ['rect', 'circle', 'triangle'];
      for (let i = 0; i < d.confetti.count; i++) {
        decorParticles.confetti.push({
          x: Math.random() * W,
          y: Math.random() * band,
          size: d.confetti.sizeMin + Math.random() * (d.confetti.sizeMax - d.confetti.sizeMin),
          speed: d.confetti.speed * (0.7 + Math.random() * 0.6),
          angle: Math.random() * Math.PI * 2,
          color: colors[i % colors.length],
          shape: shapes[i % shapes.length]
        });
      }
    }

    if (d.snow.enabled) {
      for (let i = 0; i < d.snow.count; i++) {
        decorParticles.snow.push({
          x: Math.random() * W,
          y: Math.random() * band,
          size: d.snow.sizeMin + Math.random() * (d.snow.sizeMax - d.snow.sizeMin),
          speed: d.snow.speed * (0.7 + Math.random() * 0.6),
          phase: Math.random() * Math.PI * 2,
          star: i % 2 === 0
        });
      }
    }
  }

  // Лампочка: тёмно-синяя колба, кремовый цоколь, позади круг жёлтого света
  function drawBulbObject(cx, baseY) {
    const lightR = 58;
    const glassR = 38;
    const glassY = baseY - 76;
    const baseTop = baseY - 30;

    // Свет позади
    ctx.fillStyle = C.accent;
    ctx.beginPath();
    ctx.arc(cx, glassY, lightR, 0, Math.PI * 2);
    ctx.fill();

    // Колба
    ctx.fillStyle = C.navy;
    ctx.beginPath();
    ctx.arc(cx, glassY, glassR, 0, Math.PI * 2);
    ctx.fill();

    // Кремовая шейка и цоколь
    ctx.fillStyle = C.cream;
    ctx.fillRect(cx - 14, glassY + glassR - 14, 28, baseTop - (glassY + glassR - 14) + 2);
    roundRect(cx - 15, baseTop, 30, baseY - baseTop, 4);
    ctx.fill();

    // Тёмно-синие кольца на цоколе
    ctx.fillStyle = C.navy;
    ctx.fillRect(cx - 15, baseTop + 8, 30, 3);
    ctx.fillRect(cx - 15, baseTop + 18, 30, 3);
  }

  // Крупная молния: тёмно-синяя, позади круг жёлтого света и искры
  function drawBoltObject(cx, baseY) {
    const lightR = 56;
    const cy = baseY - 58;
    const s = 64; // размер молнии

    // Свет позади
    ctx.fillStyle = C.accent;
    ctx.beginPath();
    ctx.arc(cx, cy, lightR, 0, Math.PI * 2);
    ctx.fill();

    // Маленькие жёлтые искры вокруг
    const sparks = [
      { x: -66, y: -58, r: 4 },
      { x: -40, y: -78, r: 3 },
      { x: 52, y: -68, r: 4.5 },
      { x: 62, y: 16, r: 3.5 },
      { x: -60, y: 24, r: 3 }
    ];
    ctx.fillStyle = C.accent;
    for (let i = 0; i < sparks.length; i++) {
      const sp = sparks[i];
      ctx.beginPath();
      ctx.arc(cx + sp.x, cy + sp.y, sp.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Молния
    ctx.fillStyle = C.navy;
    ctx.beginPath();
    ctx.moveTo(cx + s * 0.22, cy - s * 0.78);
    ctx.lineTo(cx - s * 0.48, cy + s * 0.08);
    ctx.lineTo(cx - s * 0.02, cy + s * 0.08);
    ctx.lineTo(cx - s * 0.22, cy + s * 0.78);
    ctx.lineTo(cx + s * 0.48, cy - s * 0.1);
    ctx.lineTo(cx + s * 0.02, cy - s * 0.1);
    ctx.closePath();
    ctx.fill();
  }

  // Два человечка рядом, позади два пересекающихся кремовых круга
  function drawPeopleObject(cx, baseY) {
    const r = 40;           // радиус кругов
    const cy = baseY - 78;  // центр кругов
    const dx = 26;          // насколько человечки разнесены от центра

    // Диаграмма Венна: два кремовых круга, правый чуть светлее,
    // чтобы было видно их пересечение
    ctx.fillStyle = C.cream;
    ctx.beginPath();
    ctx.arc(cx - 16, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.creamLight;
    ctx.beginPath();
    ctx.arc(cx + 16, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Человечки: голова и плечи
    const headR = 13;
    ctx.fillStyle = C.navy;
    for (let i = -1; i <= 1; i += 2) {
      const px = cx + i * dx;
      ctx.beginPath();
      ctx.arc(px, cy - 26, headR, 0, Math.PI * 2);
      ctx.fill();
      roundRect(px - 16, cy - 8, 32, 42, 10);
      ctx.fill();
    }
  }

  // Бумажный самолётик летит вверх-вправо, за ним след из кремовых точек
  function drawPlaneObject(cx, baseY) {
    const cy = baseY - 76;

    // Пара облаков позади
    drawCloud(cx - 158, cy - 46, 50, C.cloud);
    drawCloud(cx + 56, cy + 18, 34, C.cloud);

    // След из кремовых точек: уходит вниз-влево
    const trail = [
      { x: -56, y: 22, r: 5 },
      { x: -74, y: 32, r: 4.2 },
      { x: -92, y: 42, r: 3.4 },
      { x: -108, y: 50, r: 2.6 }
    ];
    ctx.fillStyle = C.cream;
    for (let i = 0; i < trail.length; i++) {
      ctx.beginPath();
      ctx.arc(cx + trail[i].x, cy + trail[i].y, trail[i].r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Самолётик
    const s = 52;
    ctx.fillStyle = C.navy;
    ctx.beginPath();
    ctx.moveTo(cx + s * 0.8, cy - s * 0.62);
    ctx.lineTo(cx - s * 0.8, cy + s * 0.02);
    ctx.lineTo(cx + s * 0.1, cy + s * 0.34);
    ctx.lineTo(cx + s * 0.3, cy + s * 0.8);
    ctx.closePath();
    ctx.fill();

    // Кремовая складка крыла
    ctx.fillStyle = C.cream;
    ctx.beginPath();
    ctx.moveTo(cx + s * 0.8, cy - s * 0.62);
    ctx.lineTo(cx - s * 0.3, cy + s * 0.12);
    ctx.lineTo(cx + s * 0.1, cy + s * 0.34);
    ctx.closePath();
    ctx.fill();
  }

  function drawEnd() {
    const e = CONFIG.layout.end;
    const screen = endScreenContent();
    const scene = endSceneName();

    if (scene) {
      // Переход, поражения и победа: плоская сцена в верхней части поля
      drawEndScene(scene);
    } else {
      // Финал: прежний бежевый фон уровня 2
      const p = levelPalette(2);
      ctx.fillStyle = p.bg;
      ctx.fillRect(0, 0, W, H);
      drawClouds(state.cloudOffset, p.cloud);
      drawGround(false);
    }

    // Заголовок — одна строка. Если не помещается по ширине,
    // шрифт немного уменьшается.
    drawFitText(
      screen.title, W / 2, e.titleY, e.titleFontSize,
      'bold', F.title, C.deep, e.titleMaxWidth
    );

    // Текст начинается от верха области и вписывается в её высоту.
    // Фразы из links рисуются кремовым и работают как ссылки.
    drawEndTextBlock(screen.text, screen.links || []);

    const btn = endButtonRect();
    ctx.fillStyle = C.navy;
    roundRect(btn.x, btn.y, btn.w, btn.h, 14);
    ctx.fill();

    // Строки текста на кнопке. Перенос задаётся в content.js символом \n.
    // Блок строк стоит по центру кнопки.
    const lines = endButtonLines(screen.button);
    const buttonFirstY = btn.y + btn.h / 2 + 6 - (lines.length - 1) * e.buttonLineHeight / 2;
    for (let i = 0; i < lines.length; i++) {
      drawFitText(
        lines[i], W / 2, buttonFirstY + i * e.buttonLineHeight,
        e.buttonFontSize, 'bold', F.text, C.cream, btn.w - e.buttonPaddingX * 2
      );
    }
  }

  function draw() {
    if (state.screen === 'menu') {
      drawMenu();
    } else if (state.screen === 'run') {
      drawRun();
    } else {
      drawEnd();
    }

    // Кнопка звука поверх меню и бега
    if (soundButtonVisible()) drawSoundButton();
  }

  // ---------- Вспомогательное рисование ----------

  function roundRect(x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function drawHeart(cx, cy, size, color) {
    const s = size;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(cx, cy + s * 0.75);
    ctx.bezierCurveTo(cx - s * 1.4, cy - s * 0.1, cx - s * 0.55, cy - s, cx, cy - s * 0.35);
    ctx.bezierCurveTo(cx + s * 0.55, cy - s, cx + s * 1.4, cy - s * 0.1, cx, cy + s * 0.75);
    ctx.closePath();
    ctx.fill();
  }

  // Пятиконечная звезда: значок счётчика бонусов
  function drawStar(cx, cy, outer, inner) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }

  function drawText(text, x, y, size, weight, font, color) {
    ctx.fillStyle = color;
    ctx.font = weight + ' ' + size + 'px ' + font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(text, x, y);
  }

  // Текст в одну строку: если не помещается по ширине, шрифт немного
  // уменьшается (но не меньше 70% от заданного размера)
  function drawFitText(text, x, y, size, weight, font, color, maxWidth) {
    let s = size;
    const minSize = Math.floor(size * 0.7);
    ctx.font = weight + ' ' + s + 'px ' + font;
    while (s > minSize && ctx.measureText(text).width > maxWidth) {
      s -= 1;
      ctx.font = weight + ' ' + s + 'px ' + font;
    }
    drawText(text, x, y, s, weight, font, color);
  }

  // Разбивает текст на строки по ширине. Слова не режутся.
  // Неразрывный пробел (\u00A0) склеивает слова, \n задаёт перенос вручную.
  function wrapLines(text, maxWidth, size, weight, font) {
    ctx.font = weight + ' ' + size + 'px ' + font;
    const result = [];
    const paragraphs = text.split('\n');

    for (let p = 0; p < paragraphs.length; p++) {
      const words = paragraphs[p].split(' ');
      let line = '';
      for (let i = 0; i < words.length; i++) {
        const test = line ? line + ' ' + words[i] : words[i];
        if (line && ctx.measureText(test).width > maxWidth) {
          result.push(line);
          line = words[i];
        } else {
          line = test;
        }
      }
      result.push(line);
    }
    return result;
  }

  // ---------- Текст финала со ссылками ----------

  // Области ссылок на финальном экране. Заполняются при отрисовке,
  // по ним обрабатывается тап.
  let finalLinkBoxes = [];

  // Раскладывает текст на строки и, если нужно, уменьшает шрифт.
  // Возвращает размер шрифта, строки и пометки ссылок на словах.
  function layoutEndText(text, links, maxWidth, size, lineHeight, maxHeight, minScale) {
    const minSize = Math.max(1, Math.ceil(size * minScale));
    let s = size;

    while (true) {
      const lh = Math.max(1, Math.round(lineHeight * s / size));
      const result = layoutEndTextAtSize(text, links, maxWidth, s, lh);
      result.size = s;
      result.lineHeight = lh;
      if (result.height <= maxHeight || s <= minSize) return result;
      s -= 1;
    }
  }

  // Строки текста при заданном размере шрифта.
  // Каждое слово помнит номер ссылки (link), к которой относится.
  function layoutEndTextAtSize(text, links, maxWidth, size, lineHeight) {
    const normalFont = 'normal ' + size + 'px ' + F.text;
    const boldFont = 'bold ' + size + 'px ' + F.text;
    ctx.font = normalFont;
    const spaceWidth = ctx.measureText(' ').width;
    const paragraphGap = Math.round(size * 0.6);
    const paragraphs = text.split(/\n+/);
    const lines = [];
    let offset = 0; // верх строки от начала области текста

    for (let p = 0; p < paragraphs.length; p++) {
      const source = paragraphs[p];
      if (!source) continue;

      // Отмечаем символы, которые входят в ссылки из content.js
      const linkAt = [];
      for (let i = 0; i < source.length; i++) linkAt.push(-1);
      for (let i = 0; i < links.length; i++) {
        const pos = source.indexOf(links[i].phrase);
        if (pos < 0) continue;
        for (let j = pos; j < pos + links[i].phrase.length; j++) {
          linkAt[j] = i;
        }
      }

      // Разбиваем абзац на слова и раскладываем по строкам.
      // Делим только по обычному пробелу: неразрывный пробел остаётся в слове.
      let line = { items: [], width: 0, top: offset };
      const wordRe = /[^ ]+/g;
      let match;
      while ((match = wordRe.exec(source)) !== null) {
        let word = match[0];
        const link = linkAt[match.index];

        // Запятые и другие знаки после ссылки в саму ссылку не включаем
        let tail = '';
        if (link >= 0) {
          const punctuation = word.match(/[.,!?;:…»”’)\]]+$/);
          if (punctuation) {
            tail = punctuation[0];
            word = word.slice(0, -tail.length);
          }
        }

        // Основное слово: ссылки жирным, остальной текст обычным
        ctx.font = link >= 0 ? boldFont : normalFont;
        const wordWidth = ctx.measureText(word).width;

        // Знак препинания меряем обычным шрифтом
        ctx.font = normalFont;
        const tailWidth = tail ? ctx.measureText(tail).width : 0;

        if (line.items.length && line.width + spaceWidth + wordWidth + tailWidth > maxWidth) {
          lines.push(line);
          offset += lineHeight;
          line = { items: [], width: 0, top: offset };
        }
        const x = line.items.length ? line.width + spaceWidth : 0;
        line.items.push({
          text: word,
          x: x,
          width: wordWidth,
          link: link
        });
        line.width = x + wordWidth;

        // Знак препинания идёт сразу за словом, без пробела
        if (tail) {
          line.items.push({
            text: tail,
            x: line.width,
            width: tailWidth,
            link: -1
          });
          line.width += tailWidth;
        }
      }
      if (line.items.length) {
        lines.push(line);
        offset += lineHeight;
      }

      // Небольшой отступ между абзацами
      if (p < paragraphs.length - 1) offset += paragraphGap;
    }

    const last = lines[lines.length - 1];
    return {
      lines: lines,
      height: last ? last.top + lineHeight : 0
    };
  }

  // Цвет ссылок: на голубом фоне — кремовый, на песочном — жёлтый.
  function finalLinkColor() {
    const scene = CONFIG.scenes[endSceneName()];
    const bg = scene ? scene.bg : '';
    const onBeige = bg === 'level2Sky' || bg === 'beige' || bg === 'pageBg';
    return onBeige ? C.accent : C.cream;
  }

  // Рисует текст финала: обычные слова тёмные, ссылки — цветные и жирные.
  // Запоминает области ссылок для тапа.
  function drawEndTextBlock(text, links) {
    const e = CONFIG.layout.end;
    const block = layoutEndText(
      text, links, e.textWidth, e.textFontSize, e.textLineHeight,
      e.textMaxHeight, e.minFontScale
    );
    finalLinkBoxes = [];
    const linkColor = finalLinkColor();

    const firstY = e.textTop + block.size;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    for (let i = 0; i < block.lines.length; i++) {
      const line = block.lines[i];
      const startX = (W - line.width) / 2;
      const y = firstY + line.top;
      let segment = null; // подряд идущие слова одной ссылки

      for (let j = 0; j < line.items.length; j++) {
        const item = line.items[j];

        // Ссылки жирные и цветные, обычный текст — глубокий синий
        ctx.font = (item.link >= 0 ? 'bold' : 'normal') + ' ' + block.size + 'px ' + F.text;
        ctx.fillStyle = item.link >= 0 ? linkColor : C.deep;
        ctx.fillText(item.text, startX + item.x, y);

        if (item.link >= 0) {
          if (!segment || segment.link !== item.link) {
            if (segment) addLinkBox(segment, startX, y, block, links);
            segment = { link: item.link, x1: item.x, x2: item.x + item.width };
          } else {
            segment.x2 = item.x + item.width;
          }
        } else if (segment) {
          addLinkBox(segment, startX, y, block, links);
          segment = null;
        }
      }

      if (segment) addLinkBox(segment, startX, y, block, links);
    }
  }

  // Запоминает область ссылки для тапа.
  // Слева небольшой запас, справа — ровно до конца слова,
  // чтобы запятая после ссылки не считалась её частью.
  function addLinkBox(segment, startX, y, block, links) {
    const x1 = startX + segment.x1;
    const x2 = startX + segment.x2;

    finalLinkBoxes.push({
      x: x1 - 4,
      y: y - block.size + 2,
      w: x2 - x1 + 4,
      h: block.lineHeight,
      url: links[segment.link].url
    });
  }

  // Касание ссылки на финале
  function openFinalLink(x, y) {
    for (let i = 0; i < finalLinkBoxes.length; i++) {
      if (isInside(finalLinkBoxes[i], x, y)) {
        openArticle(finalLinkBoxes[i].url);
        return true;
      }
    }
    return false;
  }

  // Открывает статью в новой вкладке. Если новая вкладка
  // заблокирована, открываем в текущей.
  function openArticle(url) {
    const win = window.open(url, '_blank');
    if (win) {
      // Открытая страница не должна получать доступ к игре
      win.opener = null;
    } else {
      window.location.href = url;
    }
  }

  // Перенос длинного текста по словам. Возвращает число строк.
  function drawWrappedText(text, cx, y, maxWidth, lineHeight, size, weight, font, color) {
    const lines = wrapLines(text, maxWidth, size, weight, font);
    for (let i = 0; i < lines.length; i++) {
      drawText(lines[i], cx, y + i * lineHeight, size, weight, font, color);
    }
    return lines.length;
  }

  // ---------- Масштабирование поля ----------

  function resize() {
    const stage = document.getElementById('stage');
    const availW = stage.clientWidth;
    const availH = stage.clientHeight;
    if (!availW || !availH) return;

    // Поле 360×640 вписываем с сохранением пропорций
    const scale = Math.min(availW / W, availH / H);
    const cssW = W * scale;
    const cssH = H * scale;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);

    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    // Рисуем в логических координатах 360×640
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    draw();
  }

  // ---------- Звук ----------

  // На iPhone звук из браузера сначала идёт в «тихий» канал, который
  // выключается переключателем «Без звука» на боковой кнопке телефона.
  // Тип "playback" переводит игру в канал музыки: звук слышно всегда.
  function setupAudioSession() {
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch (e) {
      // Старый iOS: такой настройки нет, сработает запасной способ ниже
    }
  }

  // Очень короткая тишина в файле. В проекте аудиофайлов нет —
  // это данные прямо в коде, они ничего не весят.
  const SILENT_WAV = 'data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA';

  // Запасной способ для iOS 15–16 и для игры внутри iframe:
  // беззвучный <audio> в цикле переводит страницу в канал музыки,
  // и звук Web Audio тоже становится слышно.
  function unlockWithAudioTag() {
    if (!sound.audioTag) {
      const tag = document.createElement('audio');
      tag.src = SILENT_WAV;
      tag.loop = true;
      tag.setAttribute('playsinline', '');
      sound.audioTag = tag;
    }

    // Включать звук можно только из обработчика тапа — так требует Safari.
    // Если телефон «усыпил» элемент (после звонка и т. п.), включаем снова.
    if (sound.audioTag.paused) {
      const promise = sound.audioTag.play();
      if (promise && promise.catch) promise.catch(function () {});
    }
  }

  // Создаём AudioContext только по действию игрока (тап или пробел).
  // Повторный вызов безопасен: он просто возобновляет звук.
  function createAudio() {
    // 1. Разрешаем звук на iPhone, в том числе при включённом «Без звука»
    setupAudioSession();
    unlockWithAudioTag();

    // 2. Создаём AudioContext
    if (!sound.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      sound.ctx = new AudioCtx();
      sound.master = sound.ctx.createGain();
      sound.master.gain.value = sound.muted ? 0 : CONFIG.sound.volume;
      sound.master.connect(sound.ctx.destination);
    }

    // 3. Будим звук. Пока контекст «спит», на iPhone он молчит,
    // а проигрывание пустого буфера прямо в обработчике тапа
    // надёжно разблокирует его в Safari.
    if (sound.ctx.state !== 'running') {
      sound.ctx.resume();
      playSilence();
    }
  }

  // Пустой буфер: разблокирует звук в мобильном Safari
  function playSilence() {
    if (!sound.ctx) return;
    const src = sound.ctx.createBufferSource();
    src.buffer = sound.ctx.createBuffer(1, 1, sound.ctx.sampleRate);
    src.connect(sound.ctx.destination);
    src.start(0);
  }

  // Короткий сигнал из набора нот в config.js
  function playSound(name) {
    // Пока звук не разблокирован, молчим: иначе ноты «копятся»
    // и потом звучат все разом.
    if (sound.muted || !sound.ctx || sound.ctx.state !== 'running') return;

    const signal = CONFIG.sound.signals[name];
    if (!signal) return;

    const now = sound.ctx.currentTime;

    for (let i = 0; i < signal.length; i++) {
      const note = signal[i];
      const start = now + (note.at || 0);
      const end = start + note.duration;

      const osc = sound.ctx.createOscillator();
      const gain = sound.ctx.createGain();
      osc.type = note.wave || 'sine';

      // Частота может плавно уходить от freq к toFreq
      osc.frequency.setValueAtTime(note.freq, start);
      if (note.toFreq) {
        osc.frequency.exponentialRampToValueAtTime(note.toFreq, end);
      }

      // Мягкое начало и затухание, чтобы не было щелчков
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(note.volume, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(gain);
      gain.connect(sound.master);
      osc.start(start);
      osc.stop(end + 0.02);
    }
  }

  // Кнопка звука есть в меню и во время бега
  function soundButtonVisible() {
    return state.screen === 'menu' || state.screen === 'run';
  }

  function soundButtonRect() {
    const b = CONFIG.sound.button;
    return {
      x: b.x - b.radius,
      y: b.y - b.radius,
      w: b.radius * 2,
      h: b.radius * 2
    };
  }

  function toggleSound() {
    sound.muted = !sound.muted;
    if (!sound.muted) createAudio();
    if (sound.master) {
      sound.master.gain.value = sound.muted ? 0 : CONFIG.sound.volume;
    }
  }

  // Плоская иконка динамика: кремовый круг и тёмно-синий значок
  function drawSoundButton() {
    const b = CONFIG.sound.button;
    const r = b.radius;

    ctx.fillStyle = C.cream;
    ctx.beginPath();
    ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
    ctx.fill();

    // Корпус динамика
    ctx.fillStyle = C.deep;
    ctx.fillRect(b.x - r * 0.5, b.y - r * 0.2, r * 0.34, r * 0.4);
    ctx.beginPath();
    ctx.moveTo(b.x - r * 0.2, b.y - r * 0.4);
    ctx.lineTo(b.x + r * 0.2, b.y - r * 0.66);
    ctx.lineTo(b.x + r * 0.2, b.y + r * 0.66);
    ctx.lineTo(b.x - r * 0.2, b.y + r * 0.4);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = C.deep;
    ctx.lineCap = 'round';

    if (sound.muted) {
      // Перечёркнутый динамик: звук выключен
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(b.x - r * 0.6, b.y + r * 0.6);
      ctx.lineTo(b.x + r * 0.6, b.y - r * 0.6);
      ctx.stroke();
    } else {
      // Две дуги справа: звук включён
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(b.x + r * 0.16, b.y, r * 0.32, -Math.PI / 3, Math.PI / 3);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(b.x + r * 0.16, b.y, r * 0.62, -Math.PI / 3, Math.PI / 3);
      ctx.stroke();
    }
  }

  // ---------- Ввод ----------

  function isInside(r, x, y) {
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  }

  function handleTap(x, y) {
    // Первый тап включает звук (требование iOS Safari)
    createAudio();

    // Кнопка звука в углу: она важнее любых других действий на экране
    if (soundButtonVisible() && isInside(soundButtonRect(), x, y)) {
      toggleSound();
      draw();
      return;
    }

    // Финал: тап по жёлтой ссылке открывает статью
    if (state.screen === 'final' && openFinalLink(x, y)) return;

    // Во время бега тап — прыжок, но кнопки и события важнее
    if (state.screen === 'run') {
      // Пока открыт экран паузы, работает только кнопка «Продолжить»
      if (state.paused) {
        if (isInside(pauseResumeRect(), x, y)) resumeGame();
        return;
      }

      // Кнопка паузы в правом верхнем углу
      if (pauseButtonVisible() && isInside(pauseButtonRect(), x, y)) {
        pauseGame();
        return;
      }

      if (state.event) {
        chooseEventByTap(x, y);
        return;
      }
      // На паузе с плашкой эффекта тап ничего не делает
      if (state.eventBanner || state.eventReady) return;
      jump();
      return;
    }

    if (state.screen === 'menu') {
      for (let i = 0; i < CONTENT.heroes.length; i++) {
        if (isInside(heroCardRect(i), x, y)) {
          state.hero = i;
          draw();
          return;
        }
      }

      if (isInside(startButtonRect(), x, y)) {
        startLevel(1, null);
      }
      return;
    }

    // Переход, победа, финал или поражение: кнопка внизу
    if (!isInside(endButtonRect(), x, y)) return;
    if (state.screen === 'transition') {
      goNextLevel();
    } else if (state.screen === 'win2') {
      showPrediction();
    } else if (state.screen === 'final') {
      goToMenu();
    } else {
      restartLevel();
    }
  }

  function jump() {
    if (state.screen !== 'run' || state.paused || !state.onGround) return;
    state.jumpVY = JUMP_VELOCITY;
    state.onGround = false;
    state.jumped = true;
    playSound('jump');
  }

  // ---------- Логика мини-событий ----------

  // Тап по карточке выбирает ответ
  function chooseEventByTap(x, y) {
    for (let i = 0; i < state.event.options.length; i++) {
      if (isInside(eventCardRect(i), x, y)) {
        chooseEventOption(i);
        return;
      }
    }
  }

  // Событие начинается, когда пройдена нужная доля дистанции
  function startEvent(index) {
    const list = CONTENT.events['level' + state.level];
    const item = list ? list[index] : null;
    if (!item) return;

    state.event = {
      index: index,
      question: item.question,
      options: item.options,
      timer: CONFIG.events.timer
    };

    playSound('event');
  }

  // Выбор ответа: +2 в категорию, эффект на 8 с и плашка с его описанием
  function chooseEventOption(index) {
    const ev = state.event;
    if (!ev) return;

    const option = ev.options[index];
    if (!option) return;

    state.bonusByCategory[option.category] =
      (state.bonusByCategory[option.category] || 0) + CONFIG.events.points;

    // Запускаем эффект. Пока висит плашка, мир стоит,
    // поэтому 8 секунд эффекта начинаются после паузы.
    const effect = CONTENT.effects[option.effect];
    if (effect) {
      state.effect = { id: option.effect, time: CONFIG.effects.duration };
      state.eventBanner = {
        id: option.effect,
        title: effect.name,
        text: effect.description,
        life: CONFIG.events.bannerTime
      };
    }

    state.eventsDone[ev.index] = true;
    state.event = null;

    playSound('choice');
  }

  // Пауза на чтение: мир стоит, тикают только плашка и надпись «Приготовьтесь»
  function updatePause(dt) {
    if (state.eventBanner) {
      state.eventBanner.life -= dt;
      if (state.eventBanner.life <= 0) {
        state.eventBanner = null;
        state.eventReady = { life: CONFIG.events.readyTime };
      }
      return;
    }

    if (state.eventReady) {
      state.eventReady.life -= dt;
      if (state.eventReady.life <= 0) state.eventReady = null;
    }
  }

  function updateEvents(dt) {
    // Идёт событие: тикает таймер, по нулю выбирается случайный ответ
    if (state.event) {
      state.event.timer -= dt;
      if (state.event.timer <= 0) {
        chooseEventOption(Math.floor(Math.random() * state.event.options.length));
      }
      return;
    }

    // Пора начинать следующее событие
    const progress = state.worldX / levelCfg().distance;
    for (let i = 0; i < CONFIG.events.at.length; i++) {
      if (!state.eventsDone[i] && progress >= CONFIG.events.at[i]) {
        startEvent(i);
        break;
      }
    }
  }

  function startLevel(level, carry) {
    state.level = level;
    state.screen = 'run';
    state.paused = false;
    state.phase = 0;
    state.time = 0;
    state.worldX = 0;
    state.lives = CONFIG.lives.start;
    state.invuln = 0;
    state.jumpY = 0;
    state.jumpVY = 0;
    state.onGround = true;
    state.jumped = false;
    state.obstacles = [];
    state.nextObstacleX = CONFIG.obstacles.firstAt;
    state.groundOffset = 0;

    // Счётчики бонусов. carry передают при переходе на уровень 2,
    // чтобы счёт по категориям не обнулялся между уровнями.
    state.bonuses = [];
    state.bonusPopups = [];
    state.bonusTotal = carry ? carry.total : 0;
    state.bonusByCategory = {};
    const cats = CONTENT.bonuses.categories;
    for (let i = 0; i < cats.length; i++) {
      state.bonusByCategory[cats[i].id] = carry
        ? (carry.byCategory[cats[i].id] || 0)
        : 0;
    }

    // Запоминаем счётчики на старте уровня:
    // по ним уровень перезапускается после поражения.
    state.levelStart = {
      total: state.bonusTotal,
      byCategory: Object.assign({}, state.bonusByCategory)
    };

    state.bonusCount = Math.floor(randomBetween(CONFIG.bonuses.countMin, CONFIG.bonuses.countMax + 1));
    state.bonusSpawned = 0;
    state.bonusPool = bonusList(level);
    state.bonusPlan = planBonusPositions(state.bonusCount);
    const bonusSpan = levelCfg().distance - CONFIG.bonuses.endMargin - CONFIG.bonuses.firstAt;
    state.bonusStep = bonusSpan / state.bonusCount;
    state.dashBonusX = null;

    // «Второе дыхание» на новом уровне ещё не появлялось
    state.secondWind = { used: false, started: false, timer: 0 };

    // Мини-события: сбрасываем состояние и считаем зоны без препятствий
    state.eventsDone = [];
    for (let i = 0; i < CONFIG.events.at.length; i++) {
      state.eventsDone.push(false);
    }
    state.event = null;
    state.eventBanner = null;
    state.eventReady = null;
    state.eventSpeed = 1;
    state.eventZones = buildEventZones();
    state.effect = null;

    draw();
  }

  // Снимок счётчиков для перехода на следующий уровень
  function currentBonusCarry() {
    return {
      total: state.bonusTotal,
      byCategory: Object.assign({}, state.bonusByCategory)
    };
  }

  // Победа на уровне 1: переходим на уровень 2, счётчики сохраняем
  function goNextLevel() {
    startLevel(2, currentBonusCarry());
  }

  // Победа на уровне 2: открываем экран предсказания. Категория уже
  // выбрана в момент победы, поэтому отрисовка её не меняет.
  function showPrediction() {
    state.screen = 'final';
    draw();
  }

  // Финал: «Сыграть ещё раз» возвращает к выбору героя,
  // счётчики бонусов обнуляются.
  function goToMenu() {
    state.screen = 'menu';
    state.level = 1;
    state.prediction = null;
    state.levelStart = null;
    state.bonusTotal = 0;
    state.bonusByCategory = {};
    const cats = CONTENT.bonuses.categories;
    for (let i = 0; i < cats.length; i++) {
      state.bonusByCategory[cats[i].id] = 0;
    }
    draw();
  }

  // Поражение: перезапускаем текущий уровень
  function restartLevel() {
    if (state.level === 2) {
      startLevel(2, state.levelStart);
    } else {
      startLevel(1, null);
    }
  }

  canvas.addEventListener('pointerdown', function (e) {
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width * W;
    const y = (e.clientY - rect.top) / rect.height * H;
    handleTap(x, y);
  });

  // Пробел: старт, прыжок, перезапуск
  window.addEventListener('keydown', function (e) {
    if (e.code !== 'Space' && e.key !== ' ') return;
    createAudio();

    if (state.screen === 'run') {
      e.preventDefault();
      // На паузе пробел продолжает игру, а не прыгает
      if (state.paused) {
        resumeGame();
      } else if (!state.event && !state.eventBanner && !state.eventReady) {
        jump();
      }
    } else if (state.screen === 'menu') {
      e.preventDefault();
      startLevel(1, null);
    } else if (state.screen === 'transition') {
      e.preventDefault();
      goNextLevel();
    } else if (state.screen === 'win2') {
      e.preventDefault();
      showPrediction();
    } else if (state.screen === 'final') {
      e.preventDefault();
      goToMenu();
    } else if (state.screen === 'lose') {
      e.preventDefault();
      restartLevel();
    }
  });

  // ---------- Игровой цикл ----------

  // Скорость растёт плавно по дистанции текущего уровня
  function speedAtProgress(p) {
    const lc = levelCfg();
    return lc.speedStart +
      (lc.speedEnd - lc.speedStart) *
      Math.min(Math.max(p, 0), 1);
  }

  function getSpeed() {
    return speedAtProgress(state.worldX / levelCfg().distance);
  }

  // Активен ли «Рывок»
  function isDashActive() {
    return state.effect !== null && state.effect.id === 'dash';
  }

  // Множитель скорости мира от активного эффекта
  function effectSpeedFactor() {
    return isDashActive() ? CONFIG.effects.dash.speedFactor : 1;
  }

  // Мир плавно замедляется до slowFactor, пока идёт событие,
  // и так же плавно возвращается к обычной скорости.
  function updateEventSpeed(dt) {
    const cfg = CONFIG.events;
    const target = state.event ? cfg.slowFactor : 1;
    const span = 1 - cfg.slowFactor;

    if (state.eventSpeed > target) {
      const step = span / cfg.slowTime * dt;
      state.eventSpeed = Math.max(target, state.eventSpeed - step);
    } else if (state.eventSpeed < target) {
      const step = span / cfg.restoreTime * dt;
      state.eventSpeed = Math.min(target, state.eventSpeed + step);
    }
  }

  // Зоны вокруг событий, где препятствия не создаются
  function buildEventZones() {
    const cfg = CONFIG.events;
    const zones = [];

    for (let i = 0; i < cfg.at.length; i++) {
      const x = levelCfg().distance * cfg.at[i];
      const v = speedAtProgress(cfg.at[i]);

      // До события — столько секунд пути, сколько задано в конфиге
      const before = v * cfg.noSpawnBefore;
      // После — время самой панели на замедленной скорости,
      // плавные торможение и разгон и ещё пара секунд обычного бега
      const after = v * (cfg.slowFactor * cfg.timer +
        cfg.slowTime + cfg.restoreTime + cfg.noSpawnAfter);

      zones.push({ from: x - before, to: x + after });
    }
    return zones;
  }

  // Если препятствие попадает в зону события, вернуть конец этой зоны
  function blockedZoneEnd(x, w) {
    for (let i = 0; i < state.eventZones.length; i++) {
      const z = state.eventZones[i];
      if (x + w > z.from && x < z.to) return z.to;
    }
    return 0;
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function spawnObstacles() {
    const limit = levelCfg().distance - 300;

    while (state.nextObstacleX < state.worldX + W + 200 && state.nextObstacleX < limit) {
      const list = CONTENT.obstacles['level' + state.level];
      const item = list[Math.floor(Math.random() * list.length)];
      const size = CONFIG.obstacles.types[item.type];

      // Рядом с мини-событием препятствий не ставим
      const zoneEnd = blockedZoneEnd(state.nextObstacleX, size.width);
      if (zoneEnd > 0) {
        state.nextObstacleX = zoneEnd +
          randomBetween(CONFIG.obstacles.extraGapMin, CONFIG.obstacles.extraGapMax);
        continue;
      }

      state.obstacles.push({
        x: state.nextObstacleX,
        type: item.type,
        name: item.name,
        w: size.width,
        h: size.height,
        dead: false
      });

      // Обычный зазор: скорость × minGapTime плюс случайная добавка.
      // Считаем его от обычной скорости, без учёта «Рывка».
      const p = Math.min(state.nextObstacleX / levelCfg().distance, 1);
      const baseSpeed = speedAtProgress(p);
      const normalGap = baseSpeed * CONFIG.obstacles.minGapTime +
        randomBetween(CONFIG.obstacles.extraGapMin, CONFIG.obstacles.extraGapMax);

      // «Рывок»: препятствий в 1,2 раза больше. Но зазор не может быть
      // меньше скорость × minGapTime уже с учётом ускорения, иначе ряд
      // препятствий станет непроходимым.
      let gap = normalGap;
      if (isDashActive()) {
        const minGap = baseSpeed * effectSpeedFactor() * CONFIG.obstacles.minGapTime;
        gap = Math.max(minGap, normalGap / CONFIG.effects.dash.obstacleFactor);
      }
      state.nextObstacleX += size.width + gap;
    }
  }

  // Бонусы ставим только там, где препятствия уже созданы,
  // поэтому все препятствия на этом месте видны и можно их обойти.
  function freeBonusX(startX) {
    const gap = CONFIG.bonuses.radius + CONFIG.bonuses.obstacleMargin;
    let x = startX;

    for (let n = 0; n < 12; n++) {
      let shifted = false;
      for (let i = 0; i < state.obstacles.length; i++) {
        const o = state.obstacles[i];
        if (x > o.x - gap && x < o.x + o.w + gap) {
          x = o.x + o.w + gap;
          shifted = true;
        }
      }
      if (!shifted) return x;
    }
    return x;
  }

  // Дополнительный бонус «Рывка»: не на препятствии
  // и не вплотную к другому бонусу
  function extraBonusX(startX) {
    const minGap = CONFIG.effects.dash.extraBonusGap;
    let x = freeBonusX(startX);

    for (let n = 0; n < 8; n++) {
      let moved = false;
      for (let i = 0; i < state.bonuses.length; i++) {
        const b = state.bonuses[i];
        if (b.taken) continue;
        if (Math.abs(b.x - x) < minGap) {
          x = b.x + minGap;
          moved = true;
        }
      }
      if (!moved) return x;
      x = freeBonusX(x);
    }
    return x;
  }

  // Ставит один бонус: категория, иконка, подпись и высота над землёй
  function addBonus(x) {
    const cfg = CONFIG.bonuses;
    const item = state.bonusPool[Math.floor(Math.random() * state.bonusPool.length)];
    const inAir = Math.random() < cfg.airShare;

    state.bonuses.push({
      x: x,
      height: inAir ? randomBetween(cfg.airHeightMin, cfg.airHeightMax) : cfg.groundHeight,
      r: cfg.radius,
      category: item.category,
      icon: item.icon,
      name: item.name,
      taken: false
    });
  }

  function spawnBonuses() {
    const frontier = state.worldX + W + 120;

    // Обычные бонусы из плана уровня
    while (state.bonusSpawned < state.bonusPlan.length) {
      // Позицию из плана сдвигаем, если на ней стоит препятствие
      const x = freeBonusX(state.bonusPlan[state.bonusSpawned]);
      if (x > frontier) break;

      addBonus(x);
      state.bonusSpawned += 1;
    }

    // «Рывок»: добавляем бонусы, чтобы их стало в 1,5 раза больше.
    // При bonusFactor = 1,5 на каждые 2 обычных бонуса идёт 1 дополнительный.
    if (!isDashActive()) {
      state.dashBonusX = null;
      return;
    }
    if (state.bonusStep <= 0) return;

    const extraStep = state.bonusStep /
      Math.max(CONFIG.effects.dash.bonusFactor - 1, 0.01);

    // Сдвигаем первый дополнительный бонус на полшага, чтобы не добавлять
    // лишний в самом начале «Рывка»: так за эффект их ровно в 1,5 раза больше.
    if (state.dashBonusX === null) state.dashBonusX = frontier + extraStep / 2;

    while (state.dashBonusX <= frontier) {
      addBonus(extraBonusX(state.dashBonusX));
      state.dashBonusX += extraStep;
    }
  }

  // «Второе дыхание»: условие — ровно 1 жизнь и 30–85% дистанции.
  // После выполнения ждём ~2 с и ставим сердечко впереди героя.
  function updateSecondWind(dt) {
    const cfg = CONFIG.secondWind;
    const sw = state.secondWind;
    if (sw.used) return;

    const progress = state.worldX / levelCfg().distance;

    if (!sw.started) {
      if (state.lives === cfg.triggerLives &&
          progress >= cfg.minProgress && progress <= cfg.maxProgress) {
        sw.started = true;
        sw.timer = cfg.delay;
      }
      return;
    }

    // Условие выполнено — отсчитываем паузу перед появлением
    sw.timer -= dt;
    if (sw.timer > 0) return;

    sw.used = true;
    spawnSecondWind();
  }

  function spawnSecondWind() {
    const cfg = CONFIG.secondWind;

    // Позицию сдвигаем, если впереди стоит препятствие
    state.bonuses.push({
      x: freeBonusX(state.worldX + cfg.ahead),
      height: cfg.height,
      r: cfg.radius,
      type: 'life',
      name: CONTENT.bonuses.secondWind.name,
      taken: false
    });
  }

  // Магнит: бонусы в радиусе притягиваются к герою
  function updateMagnet(dt) {
    const eff = state.effect;
    if (!eff || eff.id !== 'magnet') return;

    const cfg = CONFIG.effects.magnet;
    const heroX = CONFIG.layout.heroX;
    // Центр героя по вертикали
    const heroY = CONFIG.layout.groundY - state.jumpY - CONFIG.player.hitHeight / 2;

    for (let i = 0; i < state.bonuses.length; i++) {
      const b = state.bonuses[i];
      if (b.taken) continue;

      const bx = b.x - state.worldX;
      if (bx < -cfg.radius || bx > W + cfg.radius) continue;
      const by = CONFIG.layout.groundY - b.height;

      const dx = heroX - bx;
      const dy = heroY - by;
      if (Math.sqrt(dx * dx + dy * dy) > cfg.radius) continue;

      // Приближаем бонус к герою; скорость зависит от кадра
      const k = Math.min(1, cfg.pull * dt);
      b.x += dx * k;
      b.height -= dy * k;
    }
  }

  // Сбор бонуса касанием героя
  function checkBonusPickup() {
    const heroX = CONFIG.layout.heroX;
    const feet = CONFIG.layout.groundY - state.jumpY;
    const heroW = CONFIG.player.hitWidth;
    const heroH = CONFIG.player.hitHeight;
    const heroBox = {
      x: heroX - heroW / 2,
      y: feet - heroH,
      w: heroW,
      h: heroH
    };

    for (let i = 0; i < state.bonuses.length; i++) {
      const b = state.bonuses[i];
      if (b.taken) continue;

      const bx = b.x - state.worldX;
      if (bx < -80 || bx > W + 80) continue;
      const by = CONFIG.layout.groundY - b.height;

      // Ближайшая к центру круга точка прямоугольника героя
      const nx = Math.max(heroBox.x, Math.min(bx, heroBox.x + heroBox.w));
      const ny = Math.max(heroBox.y, Math.min(by, heroBox.y + heroBox.h));
      const dx = bx - nx;
      const dy = by - ny;

      // Расстояние сравниваем с квадратом радиуса
      if (dx * dx + dy * dy <= b.r * b.r) {
        collectBonus(b);
      }
    }
  }

  function collectBonus(b) {
    b.taken = true;

    // «Второе дыхание» — не бонус категории, а дополнительная жизнь
    if (b.type === 'life') {
      state.lives = Math.min(state.lives + 1, CONFIG.lives.max);
      state.bonusPopups.push({
        text: CONTENT.bonuses.secondWind.popup,
        y: CONFIG.layout.groundY - state.jumpY - CONFIG.bonuses.popup.heroOffsetY,
        life: CONFIG.bonuses.popup.duration
      });
      playSound('life');
      return;
    }

    state.bonusTotal += 1;

    // Двойные очки: в категорию идёт больше очков,
    // общий счётчик собранных бонусов растёт как обычно
    const mult = state.effect && state.effect.id === 'double'
      ? CONFIG.effects.double.multiplier : 1;
    state.bonusByCategory[b.category] =
      (state.bonusByCategory[b.category] || 0) + mult;

    // Всплывающий текст над героем
    state.bonusPopups.push({
      text: CONTENT.bonuses.popupPrefix + b.name,
      y: CONFIG.layout.groundY - state.jumpY - CONFIG.bonuses.popup.heroOffsetY,
      life: CONFIG.bonuses.popup.duration
    });

    playSound('bonus');
  }

  function updateBonusPopups(dt) {
    const cfg = CONFIG.bonuses.popup;
    for (let i = 0; i < state.bonusPopups.length; i++) {
      const p = state.bonusPopups[i];
      p.life -= dt;
      p.y -= cfg.rise * dt / cfg.duration;
    }
    state.bonusPopups = state.bonusPopups.filter(function (p) {
      return p.life > 0;
    });
  }

  function hitObstacle(o) {
    o.dead = true;

    // Щит гасит одно столкновение и исчезает
    if (state.effect && state.effect.id === 'shield') {
      state.effect = null;
      playSound('shield');
      return;
    }

    state.lives -= 1;
    state.invuln = CONFIG.lives.invulnerableTime;
    if (state.lives <= 0) {
      state.screen = 'lose';
      playSound('lose');
    } else {
      playSound('hit');
    }
  }

  // Проверка столкновения по прямоугольникам
  function checkCollisions() {
    if (state.invuln > 0) return;

    const heroX = CONFIG.layout.heroX;
    const feet = CONFIG.layout.groundY - state.jumpY;
    const heroW = CONFIG.player.hitWidth;
    const heroH = CONFIG.player.hitHeight;
    const heroBox = {
      x: heroX - heroW / 2,
      y: feet - heroH,
      w: heroW,
      h: heroH
    };

    const insetX = CONFIG.obstacles.hitInsetX;
    const insetTop = CONFIG.obstacles.hitInsetTop;

    for (let i = 0; i < state.obstacles.length; i++) {
      const o = state.obstacles[i];
      if (o.dead) continue;

      const ox = o.x - state.worldX;
      if (ox > W || ox + o.w < 0) continue;

      // Хитбокс препятствия тоже немного меньше рисунка
      const box = {
        x: ox + insetX,
        y: CONFIG.layout.groundY - o.h + insetTop,
        w: o.w - insetX * 2,
        h: o.h - insetTop
      };
      const hit = heroBox.x < box.x + box.w && heroBox.x + heroBox.w > box.x &&
        heroBox.y < box.y + box.h && heroBox.y + heroBox.h > box.y;
      if (hit) {
        hitObstacle(o);
        return;
      }
    }
  }

  function updateRun(dt) {
    // После выбора игра замирает: сначала читаем плашку, потом «Приготовьтесь»
    if (state.eventBanner || state.eventReady) {
      updatePause(dt);
      return;
    }

    state.time += dt;

    // Во время события мир движется медленнее
    updateEventSpeed(dt);
    // «Рывок» ускоряет мир на 25%
    const speed = getSpeed() * state.eventSpeed * effectSpeedFactor();
    state.worldX += speed * dt;
    state.cloudOffset += speed * 0.12 * dt;
    state.cityOffset += speed * 0.32 * dt;
    state.groundOffset += speed * dt;
    state.phase += CONFIG.motion.runPhaseSpeed * (speed / levelCfg().speedStart) * dt;

    // Неуязвимость после столкновения
    if (state.invuln > 0) state.invuln = Math.max(0, state.invuln - dt);

    // Эффект от события: тикает и гаснет по времени
    if (state.effect) {
      state.effect.time -= dt;
      if (state.effect.time <= 0) state.effect = null;
    }

    // Прыжок по времени, а не по кадрам
    if (!state.onGround) {
      state.jumpY += state.jumpVY * dt - 0.5 * JUMP_GRAVITY * dt * dt;
      state.jumpVY -= JUMP_GRAVITY * dt;
      if (state.jumpY <= 0) {
        state.jumpY = 0;
        state.jumpVY = 0;
        state.onGround = true;
      }
    }

    spawnObstacles();
    spawnBonuses();
    updateMagnet(dt);

    // Мини-события: таймер, выбор по времени, появление новых
    updateEvents(dt);

    // Убираем далёкие препятствия
    state.obstacles = state.obstacles.filter(function (o) {
      return o.x - state.worldX > -200;
    });

    checkCollisions();
    if (state.screen !== 'run') return;

    // Бонусы: «Второе дыхание», сбор и уборка собранных
    updateSecondWind(dt);
    checkBonusPickup();
    state.bonuses = state.bonuses.filter(function (b) {
      return b.x - state.worldX > -120;
    });
    updateBonusPopups(dt);

    // Финиш: уровень 1 ведёт на экран перехода,
    // уровень 2 — сначала на поздравление, потом на предсказание
    if (state.worldX >= levelCfg().distance) {
      if (state.level === 1) {
        state.screen = 'transition';
      } else {
        // Категория выбирается один раз здесь, в момент победы
        state.prediction = pickPrediction();
        state.screen = 'win2';
      }
      playSound('win');
    }
  }

  function update(dt) {
    const motion = CONFIG.motion;
    if (state.screen === 'menu') {
      state.cloudOffset += motion.menuCloudSpeed * dt;
      state.cityOffset += motion.menuCitySpeed * dt;
    } else if (state.screen === 'run') {
      // На паузе мир и все таймеры стоят
      if (state.paused) return;
      updateRun(dt);
    } else {
      // На экранах финала и поражения двигаются только облака
      state.cloudOffset += motion.menuCloudSpeed * dt;
      state.decorTime += dt;
    }
  }

  function loop(now) {
    if (!state.running) return;
    const dt = Math.min((now - state.lastTime) / 1000, 0.05);
    state.lastTime = now;
    update(dt);
    draw();
    state.rafId = requestAnimationFrame(loop);
  }

  function startLoop() {
    if (state.running) return;
    state.running = true;
    state.lastTime = performance.now();
    state.rafId = requestAnimationFrame(loop);
  }

  function stopLoop() {
    state.running = false;
    cancelAnimationFrame(state.rafId);
  }

  // Пауза, когда вкладка скрыта. Если игрок ушёл во время бега,
  // при возврате он увидит экран паузы, а не потеряет жизни.
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (state.screen === 'run' && !state.event &&
          !state.eventBanner && !state.eventReady) {
        state.paused = true;
      }
      stopLoop();
    } else {
      // После сворачивания iPhone «усыпляет» звук — будим его обратно
      if (sound.ctx && sound.ctx.state === 'suspended') sound.ctx.resume();
      startLoop();
    }
  });

  // ---------- Запуск ----------

  document.documentElement.style.setProperty('--page-bg', C.pageBg);

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () {
    setTimeout(resize, 100);
  });

  if (window.ResizeObserver) {
    new ResizeObserver(resize).observe(document.getElementById('stage'));
  }

  // ===== TEMP: ссылки для просмотра экранов. Удалить после проверки. =====
  // index.html?screen=transition открывает нужный экран сразу.
  // Необязательный &hero=boy или &hero=girl выбирает героя.
  function applyDebugScreen() {
    if (!CONFIG.debugScreens) return;

    const params = new URLSearchParams(window.location.search);
    const name = params.get('screen');
    if (!name) return;

    // Герой из ссылки
    const heroId = params.get('hero');
    for (let i = 0; i < CONTENT.heroes.length; i++) {
      if (CONTENT.heroes[i].id === heroId) state.hero = i;
    }

    // Счётчики бонусов: нужная категория должна победить
    const cats = CONTENT.bonuses.categories;
    function setScores(winner) {
      state.bonusTotal = 0;
      state.bonusByCategory = {};
      for (let i = 0; i < cats.length; i++) {
        const value = cats[i].id === winner ? 12 : 3;
        state.bonusByCategory[cats[i].id] = value;
        state.bonusTotal += value;
      }
    }

    if (name === 'transition') {
      state.level = 1;
      state.screen = 'transition';
    } else if (name === 'lose1') {
      state.level = 1;
      state.screen = 'lose';
    } else if (name === 'lose2') {
      state.level = 2;
      state.screen = 'lose';
    } else if (name === 'win') {
      state.level = 2;
      state.screen = 'win2';
    } else if (name.indexOf('final-') === 0) {
      // final-knowledge, final-contacts, final-energy, final-courage
      const category = name.slice(6);

      // Категория должна быть из content.js
      let known = false;
      for (let i = 0; i < cats.length; i++) {
        if (cats[i].id === category) known = true;
      }
      if (!known) return;

      // Выставляем счётчики и выбираем предсказание обычной логикой
      setScores(category);
      state.level = 2;
      state.prediction = pickPrediction();
      state.screen = 'final';
    }
  }
  // ===== конец TEMP =====

  // TEMP: применяем экран из ссылки до первой отрисовки
  // (вызывается внутри startGame ниже)

  // Ждём загрузки шрифтов, чтобы первые кадры не рисовались
  // системным шрифтом. Страховка — не ждать дольше 2 секунд.
  let started = false;
  function startGame() {
    if (started) return;
    started = true;
    applyDebugScreen();
    resize();
    startLoop();
  }

  if (document.fonts && document.fonts.load) {
    // Текст с кириллицей и латиницей, чтобы загрузились оба файла
    Promise.all([
      document.fonts.load('700 16px "PT Serif"', 'Забег Excel'),
      document.fonts.load('400 16px "Manrope"', 'Забег Excel'),
      document.fonts.load('700 16px "Manrope"', 'Забег Excel')
    ]).then(startGame).catch(startGame);
    setTimeout(startGame, 2000);
  } else {
    // Очень старый браузер без Font Loading API — запускаем сразу
    startGame();
  }
})();
