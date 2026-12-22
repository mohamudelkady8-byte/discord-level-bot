import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { formatClock, roundedRect, seeded } from './helpers.js';

// أشكال الخلفية اللي يقدر العضو يختار منها
export const THEMES = {
  night: {
    label: 'ليلي',
    emoji: '🌙',
    color: 0x6f7cd8,
    bg: ['#070b26', '#16205a', '#3b4590'],
    glow: 'rgba(150,160,255,0.22)',
    accent: ['#8fa0ff', '#c79bff'],
    stars: true,
    moon: true,
    petals: '214,196,255',
    useImage: true
  },
  sunset: {
    label: 'غروب',
    emoji: '🌇',
    color: 0xe0745a,
    bg: ['#1f1147', '#9b2f67', '#f09a4d'],
    glow: 'rgba(255,190,120,0.22)',
    accent: ['#ffb36b', '#ff6f91'],
    stars: false,
    moon: false,
    petals: null
  },
  forest: {
    label: 'غابة',
    emoji: '🌲',
    color: 0x2f9e6f,
    bg: ['#04170f', '#0d4031', '#2f7d5a'],
    glow: 'rgba(120,255,190,0.16)',
    accent: ['#7dffb5', '#3ad6a0'],
    stars: true,
    moon: false,
    petals: null
  },
  minimal: {
    label: 'بسيط',
    emoji: '⬛',
    color: 0x2b2d31,
    bg: ['#16171b', '#1e2026', '#272a31'],
    glow: 'rgba(255,255,255,0.06)',
    accent: ['#e4e6ee', '#9aa0b4'],
    stars: false,
    moon: false,
    petals: null
  }
};

// خلفية اختيارية: حط صورة باسم assets/timer-bg.jpg جنب فولدر src وهتتستخدم كخلفية للشكل الليلي
const BG_PATH = fileURLToPath(new URL('../assets/timer-bg.jpg', import.meta.url));
let customBg;

async function getCustomBackground() {
  if (customBg !== undefined) return customBg;

  try {
    customBg = existsSync(BG_PATH) ? await loadImage(BG_PATH) : null;
  } catch {
    customBg = null;
  }

  return customBg;
}

// ---------------------------------------------------------------------
// صورة التايمر (سماء ليلية + ساعة كبيرة + شريط تقدم + قبعة تخرج)
// ---------------------------------------------------------------------
export async function createTimerImage({
  theme,
  remainingMs,
  totalMs,
  phase,
  paused,
  idle
}) {
  const W = 900;
  const H = 560;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const rand = seeded(7);

  ctx.save();
  roundedRect(ctx, 0, 0, W, H, 36);
  ctx.clip();

  // الخلفية
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, theme.bg[0]);
  bg.addColorStop(0.55, theme.bg[1]);
  bg.addColorStop(1, theme.bg[2]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const photo = theme.useImage ? await getCustomBackground() : null;

  if (photo) {
    const scale = Math.max(W / photo.width, H / photo.height);
    const dw = photo.width * scale;
    const dh = photo.height * scale;

    ctx.drawImage(photo, (W - dw) / 2, (H - dh) / 2, dw, dh);

    const shade = ctx.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, 'rgba(5,8,30,0.20)');
    shade.addColorStop(1, 'rgba(5,8,30,0.45)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, H);
  }

  // نجوم
  if (theme.stars && !photo) {
    for (let i = 0; i < 80; i++) {
      const x = rand() * W;
      const y = rand() * H * 0.75;
      const r = rand() * 1.8 + 0.4;

      ctx.fillStyle = `rgba(255,255,255,${0.25 + rand() * 0.65})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // هلال
  if (theme.moon && !photo) {
    const moon = createCanvas(180, 180);
    const m = moon.getContext('2d');

    m.fillStyle = '#f6f2ff';
    m.beginPath();
    m.arc(90, 90, 52, 0, Math.PI * 2);
    m.fill();

    m.globalCompositeOperation = 'destination-out';
    m.beginPath();
    m.arc(112, 76, 46, 0, Math.PI * 2);
    m.fill();

    ctx.save();
    ctx.shadowColor = 'rgba(210,200,255,0.8)';
    ctx.shadowBlur = 35;
    ctx.drawImage(moon, 690, 25);
    ctx.restore();
  }

  // بتلات زهور (للشكل الليلي)
  if (theme.petals && !photo) {
    for (let i = 0; i < 34; i++) {
      const topRight = i % 2 === 0;
      const x = topRight ? W - rand() * 260 : rand() * 230;
      const y = topRight ? rand() * 170 : H - rand() * 170;

      ctx.fillStyle = `rgba(${theme.petals},${0.12 + rand() * 0.3})`;
      ctx.beginPath();
      ctx.ellipse(
        x,
        y,
        10 + rand() * 12,
        5 + rand() * 7,
        rand() * Math.PI,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  }

  // توهج خلف الوقت
  const glow = ctx.createRadialGradient(W / 2, 300, 20, W / 2, 300, 340);
  glow.addColorStop(0, theme.glow);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // اسم المرحلة
  const label = idle
    ? 'READY'
    : paused
      ? 'PAUSED'
      : phase === 'break'
        ? 'BREAK'
        : 'FOCUS';

  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(label, W / 2, 185);

  // الوقت
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#ffffff';
  ctx.font = '150px sans-serif';
  ctx.fillText(formatClock(remainingMs), W / 2, 330);
  ctx.restore();

  // شريط التقدم
  const progress = idle
    ? 0
    : Math.max(0, Math.min(1, 1 - remainingMs / Math.max(1, totalMs)));

  const barW = 460;
  const barX = (W - barW) / 2;

  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  roundedRect(ctx, barX, 375, barW, 8, 4);
  ctx.fill();

  if (progress > 0) {
    const fill = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    fill.addColorStop(0, theme.accent[0]);
    fill.addColorStop(1, theme.accent[1]);

    ctx.fillStyle = fill;
    roundedRect(ctx, barX, 375, Math.max(8, barW * progress), 8, 4);
    ctx.fill();
  }

  // قبعة التخرج
  const cx = W / 2;
  const cy = 465;

  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 26);
  ctx.lineTo(cx + 52, cy - 6);
  ctx.lineTo(cx, cy + 14);
  ctx.lineTo(cx - 52, cy - 6);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(cx - 30, cy + 6);
  ctx.lineTo(cx - 30, cy + 24);
  ctx.quadraticCurveTo(cx, cy + 44, cx + 30, cy + 24);
  ctx.lineTo(cx + 30, cy + 6);
  ctx.quadraticCurveTo(cx, cy + 26, cx - 30, cy + 6);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx + 46, cy - 4);
  ctx.lineTo(cx + 46, cy + 22);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx + 46, cy + 25, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  return canvas.encode('png');
}
