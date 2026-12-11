(() => {
  const canvas = document.getElementById('starfield');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const hero = canvas.parentElement;
  const toggle = hero.querySelector('.motion-toggle');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const tau = Math.PI * 2;
  let w, h, unit, radius, depth;
  let field, ring, flare, particles;
  let paused = reduced.matches;
  let visible = false;
  let frame = 0, previous = 0, time = 0;
  let mouseX = 0, mouseY = 0, x = 0, y = 0;

  function surface(width, height) {
    const buffer = document.createElement('canvas');
    buffer.width = width;
    buffer.height = height;
    return buffer.getContext('2d');
  }

  // Prepaint the point spread of each star so even the smallest stars have a soft edge.
  function star(r, g, b) {
    const tile = surface(64, 64);
    const gradient = tile.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, '#fff');
    gradient.addColorStop(0.09, `rgba(${r + 95}, ${g + 65}, ${b + 50}, .98)`);
    gradient.addColorStop(0.16, `rgba(${r}, ${g}, ${b}, .81)`);
    gradient.addColorStop(0.27, `rgba(${r}, ${g}, ${b}, .3)`);
    gradient.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, .08)`);
    gradient.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    tile.fillStyle = gradient;
    tile.fillRect(0, 0, 64, 64);
    return tile.canvas;
  }

  const stars = [
    star(44, 145, 255), star(72, 175, 255), star(180, 213, 255),
    star(232, 244, 255), star(255, 175, 119)
  ];

  function glow(target, cx, cy, rx, ry, color) {
    target.save();
    target.translate(cx, cy);
    target.scale(rx, ry);
    const light = target.createRadialGradient(0, 0, 0, 0, 0, 1);
    light.addColorStop(0, color);
    light.addColorStop(1, 'transparent');
    target.fillStyle = light;
    target.fillRect(-1, -1, 2, 2);
    target.restore();
  }

  // Each stream winds around the same oval, with two gentle twists along the rim.
  function orbit(angle, offset, phase) {
    const ripple = Math.sin(2 * angle + phase);
    const r = 1 + offset * (.09 + .045 * ripple);
    return [
      Math.cos(angle) * radius * r,
      Math.sin(angle) * depth * r + offset * unit * 26 * Math.cos(2 * angle + phase)
    ];
  }

  function buildSky() {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    if (!w || !h) return;
    const scale = Math.min(Math.max(1.4, devicePixelRatio), 2, Math.sqrt(3500000 / (w * h)));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const narrow = w < h;
    radius = Math.min(narrow ? w * .397 : w * .33, h * .63);
    depth = Math.min(radius * .5, h * .142);
    unit = Math.max(.45, radius / 470);
    let seed = 8701;
    function random() {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(tau * random());
    const paint = (target, sprite, px, py, size) => {
      target.drawImage(sprite, px - size / 2, py - size / 2, size, size);
    };

    // Cache the diffuse starlight and fine orbital dust at display resolution.
    const background = surface(canvas.width, canvas.height);
    background.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
    background.globalCompositeOperation = 'lighter';
    glow(background, 0, 0, radius * 1.7, h * .48, '#021832');
    for (let i = 0; i < 2100 * unit; i++) {
      const px = normal() * radius * .9;
      const py = normal() * h * .166;
      background.globalAlpha = random() * .78 * Math.max(0, 1 - Math.abs(py) / (h * .34));
      paint(background, stars[i % 5], px, py, (3 + 10 * random() ** 6) * unit);
    }
    field = background.canvas;

    // Overscan the ends so the halo stays intact as the oval tilts on narrow screens.
    const dust = surface(Math.ceil(radius * 3.4 * scale), Math.ceil((depth * 2 + unit * 490) * scale));
    dust.setTransform(scale, 0, 0, scale, dust.canvas.width / 2, dust.canvas.height / 2);
    dust.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 470; i++) {
      const angle = tau * random();
      const [px, py] = orbit(angle, normal() * .45, 0);
      const size = unit * (52 + 122 * random());
      glow(dust, px, py, size, size, i % 3 ? '#1051b10a' : '#087ddd0a');
    }
    for (let i = 0; i < 300; i++) {
      const angle = tau * random();
      const [px, py] = orbit(angle, normal() * .22, .3);
      glow(dust, px, py, 43 * unit, 32 * unit, '#399eff10');
    }
    for (let i = 0; i < 34000 * Math.min(1.45, unit); i++) {
      const a = random() * tau;
      const spread = random() ** 3;
      const [px, py] = orbit(a, normal() * (.33 + spread * 1.6), normal() * .6);
      const size = (2.4 + 5.4 * random() ** 4 + 8 * random() ** 41) * unit;
      const sprite = stars[random() < .07 ? 4 : Math.floor(random() * 4)];
      dust.globalAlpha = (.2 + random() * .68) * (1 - .5 * spread);
      paint(dust, sprite, px + normal() * spread * unit * 50, py + normal() * spread * unit * 38, size);
    }
    ring = dust.canvas;
    particles = Array.from({ length: Math.round(720 * Math.min(1.5, unit)) }, (_, i) => ({
      a: random() * tau, phase: normal() * .4, offset: normal() * (i % 4 ? .55 : 1.65),
      speed: .11 + random() * .22, size: unit * (5 + 8 * random() + 26 * random() ** 20),
      sprite: stars[random() < .18 ? 4 : i % 4]
    }));

    const light = surface(480, 480);
    light.translate(240, 240);
    light.globalCompositeOperation = 'lighter';
    glow(light, 0, 0, 235, 225, '#1255a9a6');
    glow(light, 0, 0, 145, 136, '#2489eeac');
    glow(light, 0, 0, 65, 65, '#90dfffde');
    for (let i = 0; i < 2; i++) {
      glow(light, 0, 0, 220, 11, '#65cfff92');
      glow(light, 0, 0, 160, 3, '#cbf4ff');
      light.rotate(Math.PI / 2);
    }
    glow(light, 0, 0, 34, 34, '#fff');
    flare = light.canvas;
    draw();
  }

  function draw() {
    if (!ring) return;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(field, 5 * x, -h * .04 + 5 * y, w, h);
    const scroll = paused ? 0 : Math.min(window.scrollY / h, 1);
    ctx.translate(w / 2 + x * 9, h * (.455 + scroll * .055) + y * 9);
    ctx.rotate((w < h ? -.28 : -.135) + Math.sin(time * .32) * .032 + x * .13 + scroll * .18);
    ctx.scale(1 + scroll * .72, (1 + Math.sin(time * .55) * .069 - y * .29) * (1 - scroll * .74));
    const ringWidth = ring.width * w / canvas.width;
    const ringHeight = ring.height * h / canvas.height;
    ctx.drawImage(ring, -ringWidth / 2, -ringHeight / 2, ringWidth, ringHeight);

    // Recalculate the flowing strands and moving light sources only.
    const head = time * .23 - 2.47;
    ctx.lineWidth = Math.max(.6, unit * .82);
    for (let i = -26; i <= 26; i++) {
      const offset = i / 17;
      const phase = time * .36 + .8 * Math.sin(i * 9.71 + time * .24);
      ctx.beginPath();
      const start = head * (1 + (i % 4) * .09) + i * 2.1;
      for (let j = 0; j <= 110; j++) {
        const [px, py] = orbit(start + j * .028, offset, phase);
        ctx.lineTo(px, py);
      }
      ctx.strokeStyle = i % 6 ? '#62b7ff' : '#d1edff';
      ctx.globalAlpha = .065 + .23 * Math.exp(-3 * offset * offset);
      ctx.stroke();
    }
    for (const s of particles) {
      const angle = s.a + time * s.speed;
      const [px, py] = orbit(angle, s.offset, s.phase + time * .36);
      const size = s.size * (.88 + .23 * Math.sin(angle));
      ctx.globalAlpha = .68 + .32 * Math.sin(time * 2 + 11 * s.a);
      ctx.drawImage(s.sprite, px - size / 2, py - size / 2, size, size);
    }
    for (let i = 0; i < 2; i++) {
      const angle = head + i * Math.PI;
      for (let j = 80; j > 0; j--) {
        const [px, py] = orbit(angle - j * .009, 0, 0);
        const size = (i ? 53 : 72) * unit;
        ctx.globalAlpha = (1 - j / 80) * (i ? .12 : .16);
        ctx.drawImage(stars[i ? 4 : 2], px - size / 2, py - size / 2, size, size);
      }
      const [px, py] = orbit(angle, 0, 0);
      const size = unit * (i ? 100 : 310);
      ctx.globalAlpha = 1;
      ctx.drawImage(i ? stars[4] : flare, px - size / 2, py - size / 2, size, size);
    }
    ctx.restore();
  }

  function animate(now) {
    const delta = now - previous;
    if (delta >= 1000 / 32) {
      previous = now;
      time += Math.min(delta, 80) / 1000;
      x += (mouseX - x) * .065;
      y += (mouseY - y) * .065;
      draw();
    }
    frame = requestAnimationFrame(animate);
  }

  function syncPlayback() {
    cancelAnimationFrame(frame);
    toggle.classList.toggle('paused', paused);
    toggle.setAttribute('aria-label', paused ? '播放光环动画' : '暂停光环动画');
    if (visible && !document.hidden && !paused) frame = requestAnimationFrame(animate);
  }

  hero.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || paused) return;
    const bounds = hero.getBoundingClientRect();
    mouseX = (event.clientX - bounds.left) / w - .5;
    mouseY = (event.clientY - bounds.top) / h - .5;
  });
  hero.addEventListener('pointerleave', () => {
    mouseX = mouseY = 0;
  });
  toggle.addEventListener('click', () => {
    paused = !paused;
    syncPlayback();
  });
  reduced.addEventListener('change', () => {
    paused = reduced.matches;
    syncPlayback();
  });
  document.addEventListener('visibilitychange', syncPlayback);
  new ResizeObserver(buildSky).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncPlayback();
  }).observe(hero);
  toggle.hidden = false;
  syncPlayback();
})();
