// The way in: you are on the train. Drawn at once, before anything heavy has arrived; arrive.js takes over when the station is ready.
{
  const $ = document.getElementById('ride'),
    R = (
      (s) => () =>
        (s = (s * 16807) % 2147483647) / 2147483647
    )(77),
    cv = (w, h, f) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      f(c.getContext('2d'), w, h);
      return c;
    };
  const bloom = (x, r, c, d) => {
    for (let i = 0; i < 5; i++) {
      x.rotate(1.25664);
      x.beginPath();
      x.moveTo(0, 0);
      x.bezierCurveTo(-r * 0.7, -r * 0.3, -r * 0.62, -r * 0.85, -r * 0.16, -r);
      x.lineTo(0, -r * 0.86);
      x.lineTo(r * 0.16, -r);
      x.bezierCurveTo(r * 0.62, -r * 0.85, r * 0.7, -r * 0.3, 0, 0);
      x.fillStyle = c;
      x.fill();
    }
    x.fillStyle = d;
    x.beginPath();
    x.arc(0, 0, r * 0.2, 0, 7);
    x.fill();
  };
  const tones = [
      ['#c98bc4', '#a968ae'],
      ['#f2a3c6', '#d96f9f'],
      ['#ffc6dc', '#f07fab'],
      ['#fff0f6', '#ff9dc0'],
    ],
    stamp = tones.map(([a, b]) =>
      cv(150, 150, (x) => {
        for (let i = 0; i < 26; i++) {
          const q = R() * 6.28,
            d = Math.sqrt(R()) * 56;
          x.save();
          x.translate(75 + Math.cos(q) * d, 75 + Math.sin(q) * d);
          x.rotate(R() * 6);
          x.scale(1, 0.6 + R() * 0.4);
          bloom(x, 13 + R() * 6, a, b);
          x.restore();
        }
      }),
    );
  const puff = (x, cx, cy, rx, ry, n) => {
    for (let t = 0; t < 4; t++)
      for (let i = 0; i < n * [1, 1.1, 1, 0.7][t]; i++) {
        const a = R() * 6.28,
          d = Math.sqrt(R()),
          px = cx + Math.cos(a) * rx * d - t * rx * 0.05,
          py = cy + Math.sin(a) * ry * d - (t - 1.2) * ry * 0.16,
          s = 70 + R() * 70;
        x.drawImage(stamp[t], px - s / 2, py - s / 2, s, s);
      }
  };
  const trees = cv(2600, 900, (x, w) => {
    for (const [cx, cy, k] of [
      [330, 300, 1],
      [1050, 240, 1.2],
      [1720, 330, 0.9],
      [2260, 260, 1.05],
    ]) {
      x.strokeStyle = '#4b3346';
      x.lineCap = 'round';
      for (const [dx, dy, lw] of [
        [0, 560, 44],
        [-120, -20, 24],
        [110, -50, 24],
        [20, -120, 20],
      ]) {
        x.lineWidth = lw * k;
        x.beginPath();
        x.moveTo(cx, cy + (dy > 0 ? 160 : 210));
        x.quadraticCurveTo(cx + dx * 0.2, cy + 90, cx + dx, cy + dy);
        x.stroke();
      }
      puff(x, cx, cy, 290 * k, 170 * k, 46);
    }
  });
  const mass = cv(2000, 1000, (x, w, h) => {
    x.fillStyle = '#f4b0cd';
    x.fillRect(260, 0, w - 520, h);
    for (let t = 0; t < 4; t++)
      for (let i = 0; i < 330; i++) {
        const px = R() * w,
          e = Math.min(px, w - px) / 260;
        if (R() > e) continue;
        const s = 120 + R() * 130;
        x.drawImage(stamp[t], px - s / 2, R() * h - s / 2, s, s);
      }
  });
  const grass = cv(1200, 260, (x, w, h) => {
    const g = x.createLinearGradient(0, 40, 0, h);
    g.addColorStop(0, '#a9dc5c');
    g.addColorStop(1, '#4fa63f');
    x.fillStyle = g;
    x.fillRect(0, 60, w, h);
    for (let i = 0; i < 900; i++) {
      x.fillStyle = ['#c4ea74', '#7cc24e', '#5fb045'][i % 3];
      const a = R() * w,
        b = 40 + R() * 60;
      x.fillRect(a, b, 26 + R() * 50, 3);
    }
    for (let i = 0; i < 120; i++) {
      x.fillStyle = ['#fff', '#ffd21e', '#ff8ab5'][i % 3];
      x.fillRect(R() * w, 60 + R() * 150, 16 + R() * 14, 5);
    }
  });
  const url = (c) => `url(${c.toDataURL('image/webp', 0.86)})`;
  for (const [k, c] of [
    ['trees', trees],
    ['grass', grass],
    ['mass', mass],
  ])
    $.querySelector('.' + k).style.backgroundImage = url(c);
  // straps, seats and the line map
  const strap = (x) =>
    `<g class="strap" style="transform-origin:${x}px 60px;animation-delay:${-(Math.abs(x) % 7) / 6}s"><path d="M${x - 5} 58h10l3 74h-16z" fill="#fffdf8" stroke="#d8d2ca" stroke-width="1.5"/><path d="M${x} 128l23 40q3 7-6 7h-34q-9 0-6-7z" fill="none" stroke="#4aa9e6" stroke-width="9" stroke-linejoin="round"/><path d="M${x - 23} 172h46" stroke="#a5d8f7" stroke-width="3"/></g>`;
  const straps = [];
  for (let x = 420; x < 1700; x += 96) straps.push(strap(x), strap(-x));
  $.querySelector('.straps').innerHTML = straps.join('');
  const seat = (s) => {
    let o = '';
    for (let i = 0; i < 9; i++) {
      const x = s > 0 ? 400 + i * 150 : -550 - i * 150;
      o += `<rect x="${x}" y="604" width="146" height="190" rx="24" fill="url(#moq)"/><rect x="${x}" y="604" width="146" height="190" rx="24" fill="url(#seatsh)"/><rect x="${x + 20}" y="596" width="106" height="46" rx="12" fill="#fdfcf8"/><rect x="${x - 1}" y="782" width="148" height="62" rx="22" fill="#2b86cf"/><rect x="${x + 6}" y="786" width="134" height="16" rx="8" fill="#5cb3ee"/>`;
    }
    return o;
  };
  $.querySelector('.seats').innerHTML = seat(1) + seat(-1);
}
