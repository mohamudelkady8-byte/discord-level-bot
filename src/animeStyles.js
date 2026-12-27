// خلفيات أنمي أصلية (900×300)
const W = 900;
const H = 300;
const TAU = Math.PI * 2;

function fill(ctx, color, x = 0, y = 0, w = W, h = H) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function sky(ctx, colors) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
  fill(ctx, g);
}

function circle(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function glow(ctx, x, y, r, rgb, a = 0.6) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${a})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  fill(ctx, g, x - r, y - r, r * 2, r * 2);
}

function poly(ctx, color, points) {
  ctx.fillStyle = color;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
}

function line(ctx, color, width, x1, y1, x2, y2) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function stars(ctx, rand, n, maxY = H) {
  for (let i = 0; i < n; i++) {
    circle(ctx, rand() * W, rand() * maxY, rand() * 1.4 + 0.3, `rgba(255,255,255,${0.3 + rand() * 0.7})`);
  }
}

function cloud(ctx, rand, x, y, s, color) {
  for (let i = 0; i < 9; i++) {
    circle(ctx, x + (i - 4) * s * 0.55, y - rand() * s * 0.7, s * (0.45 + rand() * 0.5), color);
  }
}

function petals(ctx, rand, n, color) {
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) {
    ctx.beginPath();
    ctx.ellipse(rand() * W, rand() * H, 3 + rand() * 4, 2 + rand() * 2, rand() * Math.PI, 0, TAU);
    ctx.fill();
  }
}

function city(ctx, rand, color, minH, maxH, windows) {
  for (let x = 0; x < W; ) {
    const w = 30 + rand() * 45;
    const h = minH + rand() * (maxH - minH);
    fill(ctx, color, x, H - h, w, h);

    if (windows) {
      for (let wy = H - h + 9; wy < H - 6; wy += 14) {
        for (let wx = x + 6; wx < x + w - 6; wx += 11) {
          if (rand() > 0.65) fill(ctx, windows, wx, wy, 4, 6);
        }
      }
    }
    x += w + 3;
  }
}

export const ANIME = {
  sakuraDusk(ctx, pal, rand) {
    sky(ctx, ['#3b2667', '#d86a9a', '#ffd0a8']);
    glow(ctx, 640, 190, 180, '255,235,200');
    circle(ctx, 640, 190, 55, '#fff3da');
    poly(ctx, '#6d3b6e', [[0, 300], [180, 220], [360, 270], [560, 215], [760, 265], [900, 225], [900, 300]]);
    line(ctx, '#2a1224', 16, 900, 30, 720, 75);
    line(ctx, '#2a1224', 8, 780, 60, 690, 135);
    for (const [bx, by] of [[860, 30], [790, 62], [725, 80], [692, 135], [845, 95]]) {
      for (let i = 0; i < 45; i++) {
        circle(ctx, bx + (rand() - 0.5) * 100, by + (rand() - 0.5) * 60, 5 + rand() * 7,
          ['#ffc4dc', '#ff9cc4', '#ffe0ec'][Math.floor(rand() * 3)]);
      }
    }
    petals(ctx, rand, 70, 'rgba(255,205,225,0.9)');
  },

  rainStreet(ctx, pal, rand) {
    sky(ctx, ['#070a1f', '#1d2457', '#4b3579']);
    city(ctx, rand, '#161a3d', 90, 220, 'rgba(120,200,255,0.5)');
    city(ctx, rand, '#090b1d', 50, 140, 'rgba(255,190,120,0.7)');
    for (const [x, y, rgb, c] of [[560, 150, '255,60,170', '#ff5cb0'], [700, 185, '50,220,255', '#5ce6ff'], [820, 135, '255,190,60', '#ffcb5c']]) {
      glow(ctx, x, y, 70, rgb);
      fill(ctx, c, x - 9, y - 30, 18, 60);
      fill(ctx, `rgba(${rgb},0.3)`, x - 9, 260, 18, 40);
    }
    fill(ctx, 'rgba(10,10,30,0.55)', 0, 258, W, 42);
    for (let i = 0; i < 150; i++) {
      const x = rand() * W, y = rand() * H;
      line(ctx, 'rgba(190,215,255,0.35)', 1.3, x, y, x - 6, y + 20);
    }
  },

  schoolMoon(ctx, pal, rand) {
    sky(ctx, ['#040720', '#172a6e', '#5f7fd0']);
    stars(ctx, rand, 150, 220);
    glow(ctx, 650, 115, 190, '200,220,255');
    circle(ctx, 650, 115, 78, '#f5f7ff');
    for (const [x, y, r] of [[625, 95, 14], [672, 135, 20], [680, 85, 8]]) circle(ctx, x, y, r, '#dde3f7');
    fill(ctx, '#070a1c', 0, 252, W, 48);
    fill(ctx, '#070a1c', 420, 195, 130, 60);
    fill(ctx, '#ffd98a', 470, 220, 22, 18);
    for (let x = 0; x < W; x += 26) line(ctx, '#0b1028', 3, x, 220, x, 256);
    line(ctx, '#0b1028', 4, 0, 220, W, 220);
  },

  seaTrain(ctx, pal, rand) {
    sky(ctx, ['#4a5bb5', '#f29a86', '#ffe0a3']);
    cloud(ctx, rand, 620, 105, 42, 'rgba(255,225,215,0.85)');
    cloud(ctx, rand, 210, 80, 30, 'rgba(255,205,210,0.7)');
    fill(ctx, '#3f6f9f', 0, 185, W, 115);
    for (let i = 0; i < 90; i++) {
      const x = rand() * W, y = 190 + rand() * 105;
      line(ctx, 'rgba(255,230,180,0.55)', 2, x, y, x + 8 + rand() * 30, y);
    }
    fill(ctx, '#2b2140', 0, 232, W, 7);
    for (let x = 380; x < 840; x += 115) {
      fill(ctx, '#2f7d78', x, 185, 108, 45);
      fill(ctx, '#f4e6c8', x, 185, 108, 7);
      for (let w = x + 10; w < x + 95; w += 24) fill(ctx, '#ffd36e', w, 198, 15, 15);
    }
  },

  bigClouds(ctx, pal, rand) {
    sky(ctx, ['#1668d6', '#58aef5', '#c7ecff']);
    glow(ctx, 790, 60, 140, '255,255,230', 0.8);
    cloud(ctx, rand, 620, 215, 75, '#d6e9fb');
    cloud(ctx, rand, 645, 228, 65, '#ffffff');
    cloud(ctx, rand, 190, 250, 48, '#eef7ff');
    poly(ctx, '#4f9e57', [[0, 300], [0, 262], [230, 238], [520, 280], [760, 245], [900, 262], [900, 300]]);
    line(ctx, '#27343f', 6, 830, 120, 830, 270);
    line(ctx, '#27343f', 4, 805, 140, 855, 140);
    line(ctx, '#27343f', 1.5, 0, 115, 830, 142);
  },

  shrineGate(ctx, pal, rand) {
    sky(ctx, ['#23103d', '#a3345a', '#ff9e5e']);
    glow(ctx, 640, 170, 210, '255,190,120');
    circle(ctx, 640, 170, 82, '#ffcf8a');
    poly(ctx, '#3a1538', [[0, 300], [150, 205], [330, 260], [480, 230], [900, 265], [900, 300]]);
    const red = '#8f1d22';
    fill(ctx, red, 570, 105, 17, 195);
    fill(ctx, red, 695, 105, 17, 195);
    fill(ctx, red, 550, 135, 182, 12);
    poly(ctx, '#2a0b12', [[522, 82], [641, 96], [760, 82], [750, 112], [641, 120], [532, 112]]);
    for (let i = 0; i < 30; i++) glow(ctx, rand() * W, 120 + rand() * 170, 9, '255,220,120', 0.9);
  },

  cyberNight(ctx, pal, rand) {
    sky(ctx, ['#12002e', '#4a0f6e', '#ff4fa3']);
    stars(ctx, rand, 60, 130);
    glow(ctx, 660, 160, 170, '80,240,255', 0.45);
    ctx.strokeStyle = '#7ff5ff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(660, 135, 105, 28, -0.25, 0, TAU);
    ctx.stroke();
    city(ctx, rand, '#2a0a4f', 100, 210, 'rgba(255,110,200,0.65)');
    city(ctx, rand, '#0d0320', 40, 130, 'rgba(100,240,255,0.8)');
  },

  fireworks(ctx, pal, rand) {
    sky(ctx, ['#05061a', '#17184a', '#3d2a66']);
    stars(ctx, rand, 80, 200);
    for (const [x, y, r, c] of [[640, 125, 90, '#ffb347'], [790, 80, 55, '#ff6fae'], [470, 90, 62, '#6ff0d0']]) {
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * TAU;
        const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
        line(ctx, c, 2.5, x + Math.cos(a) * r * 0.45, y + Math.sin(a) * r * 0.45, px, py);
        circle(ctx, px, py, 3, '#ffffff');
      }
    }
    city(ctx, rand, '#070818', 30, 80, 'rgba(255,210,140,0.7)');
  },

  snowVillage(ctx, pal, rand) {
    sky(ctx, ['#101c46', '#3a5a94', '#b9d3ee']);
    poly(ctx, '#7f9cc4', [[0, 300], [0, 230], [200, 160], [390, 240], [620, 130], [900, 240], [900, 300]]);
    poly(ctx, '#e8f2ff', [[0, 300], [0, 265], [260, 240], [520, 272], [760, 245], [900, 262], [900, 300]]);
    for (const x of [470, 600, 735]) {
      fill(ctx, '#3b2a3f', x, 225, 80, 48);
      poly(ctx, '#ffffff', [[x - 14, 230], [x + 40, 190], [x + 94, 230]]);
      glow(ctx, x + 40, 250, 40, '255,200,100');
      fill(ctx, '#ffd27a', x + 30, 240, 20, 18);
    }
    for (let i = 0; i < 130; i++) circle(ctx, rand() * W, rand() * H, 1 + rand() * 2.5, 'rgba(255,255,255,0.85)');
  },

  cometSky(ctx, pal, rand) {
    sky(ctx, ['#070b2e', '#263b8f', '#c2679e', '#ffb07c']);
    stars(ctx, rand, 170, 190);
    for (const [dy, w, c] of [[0, 9, '150,220,255'], [24, 4, '255,170,220']]) {
      const g = ctx.createLinearGradient(300, 0, 700, 170);
      g.addColorStop(0, `rgba(${c},0)`);
      g.addColorStop(1, `rgba(${c},1)`);
      line(ctx, g, w, 320, 10 + dy, 700, 150 + dy);
    }
    glow(ctx, 700, 150, 55, '210,240,255', 0.9);
    circle(ctx, 700, 150, 8, '#ffffff');
    poly(ctx, '#161236', [[0, 300], [0, 250], [210, 205], [420, 265], [650, 225], [900, 270], [900, 300]]);
  }
};
