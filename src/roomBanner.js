import { createCanvas } from '@napi-rs/canvas';
import { cachedImage } from './imageCache.js';
import { roundedRect, seeded } from './helpers.js';
import { ANIME } from './animeStyles.js';

// 30 خلفية = 10 أشكال × 3 ألوان لكل شكل
export const BANNER_COUNT = 30;

const W = 900;
const H = 300;

export const PALETTES = [
  { c: ['#0b0830', '#2e1a78', '#7c3aed'], a: '#c4b5fd', rgb: '167,139,250' },
  { c: ['#021a2b', '#06485f', '#14b8c6'], a: '#67e8f9', rgb: '34,211,238' },
  { c: ['#2a0b2e', '#a3224f', '#fb923c'], a: '#fdba74', rgb: '251,146,60' },
  { c: ['#031a14', '#0b5a45', '#34d399'], a: '#6ee7b7', rgb: '52,211,153' },
  { c: ['#2b0a1c', '#9d174d', '#f472b6'], a: '#f9a8d4', rgb: '244,114,182' },
  { c: ['#1c1204', '#7c4a0a', '#fbbf24'], a: '#fde68a', rgb: '251,191,36' },
  { c: ['#050816', '#1e2a6b', '#4f6df5'], a: '#a5b4fc', rgb: '129,140,248' },
  { c: ['#1c0505', '#7f1d1d', '#ef4444'], a: '#fca5a5', rgb: '248,113,113' },
  { c: ['#04161a', '#0f5e5a', '#a3e635'], a: '#d9f99d', rgb: '163,230,53' },
  { c: ['#0a0a0f', '#27272f', '#6b7280'], a: '#e5e7eb', rgb: '156,163,175' }
];

function sky(ctx, pal) {
  const g = ctx.createLinearGradient(0, 0, 0, H);

  g.addColorStop(0, pal.c[0]);
  g.addColorStop(0.55, pal.c[1]);
  g.addColorStop(1, pal.c[2]);

  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function stars(ctx, rand, count, maxY = H * 0.8) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.25 + rand() * 0.7})`;
    ctx.beginPath();
    ctx.arc(rand() * W, rand() * maxY, rand() * 1.5 + 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function ridge(ctx, rand, baseY, amp, fill) {
  const p = [rand() * 6, rand() * 6, rand() * 6];

  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, H);

  for (let x = 0; x <= W; x += 6) {
    const y =
      baseY +
      Math.sin(x / 140 + p[0]) * amp +
      Math.sin(x / 57 + p[1]) * amp * 0.45 +
      Math.sin(x / 23 + p[2]) * amp * 0.15;

    ctx.lineTo(x, y);
  }

  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();
}

function glow(ctx, x, y, r, rgb, alpha) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);

  g.addColorStop(0, `rgba(${rgb},${alpha})`);
  g.addColorStop(1, `rgba(${rgb},0)`);

  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

// ---------------------------------------------------------------------
// 10 أشكال للخلفية
// ---------------------------------------------------------------------
const STYLES = [
  // 0) سديم
  (ctx, pal, rand) => {
    sky(ctx, pal);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < 12; i++) {
      glow(ctx, rand() * W, rand() * H, 80 + rand() * 170, pal.rgb, 0.12 + rand() * 0.2);
    }

    ctx.restore();
    stars(ctx, rand, 120, H);
  },

  // 1) شفق قطبي
  (ctx, pal, rand) => {
    sky(ctx, pal);
    stars(ctx, rand, 80);

    for (let b = 0; b < 4; b++) {
      const cy = H * (0.22 + b * 0.13);
      const ph = rand() * 6;
      const g = ctx.createLinearGradient(0, cy - 70, 0, cy + 70);

      g.addColorStop(0, `rgba(${pal.rgb},0)`);
      g.addColorStop(0.5, `rgba(${pal.rgb},0.33)`);
      g.addColorStop(1, `rgba(${pal.rgb},0)`);

      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, cy);

      for (let x = 0; x <= W; x += 8) {
        ctx.lineTo(x, cy + Math.sin(x / 120 + ph) * 34);
      }

      for (let x = W; x >= 0; x -= 8) {
        ctx.lineTo(x, cy + 80 + Math.sin(x / 90 + ph) * 26);
      }

      ctx.closePath();
      ctx.fill();
    }
  },

  // 2) غروب وجبال
  (ctx, pal, rand) => {
    sky(ctx, pal);

    const sx = W * (0.76 + rand() * 0.14);
    const sy = H * 0.58;

    glow(ctx, sx, sy, 220, pal.rgb, 0.55);
    ctx.fillStyle = 'rgba(255,248,230,0.92)';
    ctx.beginPath();
    ctx.arc(sx, sy, 62, 0, Math.PI * 2);
    ctx.fill();

    ridge(ctx, rand, H * 0.62, 26, 'rgba(10,5,30,0.45)');
    ridge(ctx, rand, H * 0.74, 22, 'rgba(8,4,24,0.7)');
    ridge(ctx, rand, H * 0.86, 16, 'rgba(4,2,14,0.92)');
  },

  // 3) أمواج
  (ctx, pal, rand) => {
    sky(ctx, pal);
    glow(ctx, W * 0.8, H * 0.25, 190, pal.rgb, 0.45);

    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(W * 0.8, H * 0.25, 30, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 6; i++) {
      ridge(ctx, rand, H * 0.5 + i * 30, 12 + i * 2, `rgba(${pal.rgb},${0.1 + i * 0.07})`);
    }

    ridge(ctx, rand, H * 0.95, 8, 'rgba(0,0,0,0.5)');
  },

  // 4) سينث ويف
  (ctx, pal, rand) => {
    sky(ctx, pal);

    const horizon = H * 0.62;
    const sx = W * 0.74;

    glow(ctx, sx, horizon - 30, 200, pal.rgb, 0.5);

    const sun = ctx.createLinearGradient(0, horizon - 120, 0, horizon);

    sun.addColorStop(0, pal.a);
    sun.addColorStop(1, pal.c[2]);

    ctx.fillStyle = sun;
    ctx.beginPath();
    ctx.arc(sx, horizon - 20, 78, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = pal.c[1];
    for (let k = 0; k < 5; k++) {
      ctx.fillRect(sx - 80, horizon - 60 + k * 16, 160, 3 + k * 1.5);
    }

    ctx.fillStyle = 'rgba(0,0,10,0.78)';
    ctx.fillRect(0, horizon, W, H - horizon);

    ctx.strokeStyle = `rgba(${pal.rgb},0.6)`;
    ctx.lineWidth = 1.5;

    for (let i = 1; i <= 8; i++) {
      const y = horizon + Math.pow(i / 8, 1.8) * (H - horizon);

      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    for (let i = -12; i <= 12; i++) {
      ctx.beginPath();
      ctx.moveTo(W / 2 + i * 18, horizon);
      ctx.lineTo(W / 2 + i * 120, H);
      ctx.stroke();
    }
  },

  // 5) بوكيه
  (ctx, pal, rand) => {
    sky(ctx, pal);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < 26; i++) {
      glow(ctx, rand() * W, rand() * H, 16 + rand() * 60, pal.rgb, 0.1 + rand() * 0.28);
    }

    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 2;

    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      ctx.arc(rand() * W, rand() * H, 14 + rand() * 34, 0, Math.PI * 2);
      ctx.stroke();
    }
  },

  // 6) جبال بالليل وقمر
  (ctx, pal, rand) => {
    sky(ctx, pal);
    stars(ctx, rand, 110, H * 0.7);

    const mx = W * (0.7 + rand() * 0.2);

    glow(ctx, mx, H * 0.28, 150, '255,250,240', 0.4);
    ctx.fillStyle = '#fbf8ef';
    ctx.beginPath();
    ctx.arc(mx, H * 0.28, 34, 0, Math.PI * 2);
    ctx.fill();

    ridge(ctx, rand, H * 0.6, 40, 'rgba(8,6,30,0.38)');
    ridge(ctx, rand, H * 0.74, 34, 'rgba(6,4,22,0.62)');
    ridge(ctx, rand, H * 0.88, 24, 'rgba(3,2,12,0.9)');
  },

  // 7) مثلثات هندسية
  (ctx, pal, rand) => {
    sky(ctx, pal);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < 30; i++) {
      const x = rand() * W;
      const y = rand() * H;
      const s = 40 + rand() * 120;

      ctx.fillStyle = `rgba(${pal.rgb},${0.04 + rand() * 0.14})`;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + s, y + (rand() - 0.5) * s);
      ctx.lineTo(x + (rand() - 0.2) * s, y + s);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 1.5;

    for (let i = 0; i < 12; i++) {
      const x = rand() * W;
      const y = rand() * H;

      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 60 + rand() * 100, y + (rand() - 0.5) * 120);
      ctx.stroke();
    }
  },

  // 8) مدينة بالليل
  (ctx, pal, rand) => {
    sky(ctx, pal);
    stars(ctx, rand, 60, H * 0.55);
    glow(ctx, W * 0.3, H * 0.9, 260, pal.rgb, 0.3);

    for (const [alpha, minH, maxH, windows] of [
      [0.55, 40, 110, false],
      [0.92, 70, 170, true]
    ]) {
      let x = -10;

      while (x < W) {
        const bw = 22 + rand() * 40;
        const bh = minH + rand() * (maxH - minH);

        ctx.fillStyle = `rgba(4,4,18,${alpha})`;
        ctx.fillRect(x, H - bh, bw, bh);

        if (windows) {
          for (let wy = H - bh + 10; wy < H - 8; wy += 14) {
            for (let wx = x + 6; wx < x + bw - 6; wx += 10) {
              if (rand() > 0.6) {
                ctx.fillStyle = `rgba(${pal.rgb},${0.45 + rand() * 0.45})`;
                ctx.fillRect(wx, wy, 4, 6);
              }
            }
          }
        }

        x += bw + 2;
      }
    }
  },

  // 9) جسيمات (بتلات / ثلج)
  (ctx, pal, rand) => {
    sky(ctx, pal);
    glow(ctx, W * 0.5, H * 0.4, 360, pal.rgb, 0.3);

    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.12 + rand() * 0.5})`;
      ctx.beginPath();
      ctx.ellipse(
        rand() * W,
        rand() * H,
        1.5 + rand() * 5,
        1 + rand() * 3,
        rand() * Math.PI,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < 10; i++) {
      glow(ctx, rand() * W, rand() * H, 30 + rand() * 40, pal.rgb, 0.15);
    }

    ctx.restore();
  }
];

// بيرسم الخلفية بس (من غير صورة أو اسم) علشان البروفايل يستخدمها
const backgroundCache = new Map();

export function renderBackground(style, pal, seed = 1) {
  const key = `${style}-${pal}-${seed}`;

  if (backgroundCache.has(key)) return backgroundCache.get(key);

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  (STYLES[style] ?? ANIME[style])(ctx, PALETTES[pal], seeded(seed));
  backgroundCache.set(key, canvas);

  return canvas;
}

function pickPalette(index) {
  const style = index % STYLES.length;
  const pal = (index + 3 * Math.floor(index / STYLES.length)) % PALETTES.length;

  return { style, pal };
}

// ---------------------------------------------------------------------
// البانر النهائي: خلفية + صورة صاحب الروم + اسمه
// ---------------------------------------------------------------------
export async function createRoomBanner({ index, displayName, username, avatarURL }) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const safeIndex = ((Number(index) || 0) % BANNER_COUNT + BANNER_COUNT) % BANNER_COUNT;
  const { style, pal } = pickPalette(safeIndex);
  const palette = PALETTES[pal];
  const rand = seeded(safeIndex * 97 + 13);

  ctx.save();
  roundedRect(ctx, 0, 0, W, H, 30);
  ctx.clip();

  STYLES[style](ctx, palette, rand);

  // تظليل خفيف عشان الكلام يبان
  const shade = ctx.createLinearGradient(0, 0, W * 0.8, 0);

  shade.addColorStop(0, 'rgba(0,0,0,0.55)');
  shade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);

  // الصورة
  const ax = 140;
  const ay = 150;

  try {
    const avatar = await cachedImage(avatarURL);

    ctx.save();
    ctx.beginPath();
    ctx.arc(ax, ay, 78, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(avatar, ax - 78, ay - 78, 156, 156);
    ctx.restore();
  } catch {
    ctx.fillStyle = palette.c[2];
    ctx.beginPath();
    ctx.arc(ax, ay, 78, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.shadowColor = palette.a;
  ctx.shadowBlur = 18;
  ctx.strokeStyle = palette.a;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(ax, ay, 82, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // النص
  const latinOnly = /^[\x20-\x7E]+$/;
  const name = latinOnly.test(displayName) ? displayName : `@${username}`;

  ctx.textAlign = 'left';
  ctx.fillStyle = palette.a;
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('ROOM OWNER', 262, 112);

  let size = 60;

  ctx.font = `bold ${size}px sans-serif`;

  while (ctx.measureText(name).width > 590 && size > 28) {
    size -= 2;
    ctx.font = `bold ${size}px sans-serif`;
  }

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(name.slice(0, 30), 262, 182);
  ctx.restore();

  ctx.fillStyle = palette.a;
  roundedRect(ctx, 262, 204, 96, 6, 3);
  ctx.fill();

  ctx.restore();

  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 3;
  roundedRect(ctx, 1.5, 1.5, W - 3, H - 3, 29);
  ctx.stroke();

  return canvas.encode('png');
}
