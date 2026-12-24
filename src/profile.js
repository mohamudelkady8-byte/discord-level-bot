import { AttachmentBuilder } from 'discord.js';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import {
  getMember,
  getRank,
  getStreak,
  levelOf,
  roundedRect,
  seeded,
  weeklyStudyMs
} from './helpers.js';

const W = 900;
const H = 920;

function shortTime(ms = 0) {
  const totalMinutes = Math.floor(Math.max(0, ms) / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) return `${minutes}m`;

  return `${hours}h ${minutes}m`;
}

// ---------------------------------------------------------------------
// أيقونات مرسومة بالكود (عشان مفيش اعتماد على خط الإيموجي)
// ---------------------------------------------------------------------
function drawFlame(ctx, x, y, s, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - s);
  ctx.bezierCurveTo(x + s * 0.95, y - s * 0.15, x + s * 0.85, y + s * 0.85, x, y + s);
  ctx.bezierCurveTo(x - s * 0.85, y + s * 0.85, x - s * 0.95, y - s * 0.15, x, y - s);
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.bezierCurveTo(x + s * 0.45, y + s * 0.2, x + s * 0.4, y + s * 0.8, x, y + s * 0.85);
  ctx.bezierCurveTo(x - s * 0.4, y + s * 0.8, x - s * 0.45, y + s * 0.2, x, y);
  ctx.fill();
}

function drawBolt(ctx, x, y, s, color) {
  const pts = [
    [0.15, -1], [-0.6, 0.1], [-0.05, 0.1],
    [-0.2, 1], [0.6, -0.2], [0.05, -0.2]
  ];

  ctx.fillStyle = color;
  ctx.beginPath();
  pts.forEach(([px, py], i) => {
    if (i === 0) ctx.moveTo(x + px * s, y + py * s);
    else ctx.lineTo(x + px * s, y + py * s);
  });
  ctx.closePath();
  ctx.fill();
}

function drawTrophy(ctx, x, y, s, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x - 0.7 * s, y - 0.9 * s);
  ctx.lineTo(x + 0.7 * s, y - 0.9 * s);
  ctx.quadraticCurveTo(x + 0.7 * s, y + 0.3 * s, x, y + 0.4 * s);
  ctx.quadraticCurveTo(x - 0.7 * s, y + 0.3 * s, x - 0.7 * s, y - 0.9 * s);
  ctx.fill();
  ctx.fillRect(x - 0.1 * s, y + 0.4 * s, 0.2 * s, 0.4 * s);
  ctx.fillRect(x - 0.45 * s, y + 0.8 * s, 0.9 * s, 0.2 * s);

  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, s * 0.14);
  ctx.beginPath();
  ctx.arc(x - 0.78 * s, y - 0.45 * s, 0.32 * s, Math.PI * 0.5, Math.PI * 1.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + 0.78 * s, y - 0.45 * s, 0.32 * s, -Math.PI * 0.5, Math.PI * 0.5);
  ctx.stroke();
}

function drawClock(ctx, x, y, s, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, s * 0.16);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(x, y, s, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y - s * 0.55);
  ctx.lineTo(x, y);
  ctx.lineTo(x + s * 0.4, y + s * 0.25);
  ctx.stroke();
}

function drawStar(ctx, x, y, s, color) {
  ctx.fillStyle = color;
  ctx.beginPath();

  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? s : s * 0.45;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const px = x + Math.cos(angle) * radius;
    const py = y + Math.sin(angle) * radius;

    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }

  ctx.closePath();
  ctx.fill();
}

function drawChat(ctx, x, y, s, color) {
  ctx.fillStyle = color;
  roundedRect(ctx, x - s, y - s * 0.8, s * 2, s * 1.5, s * 0.35);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x - s * 0.5, y + s * 0.6);
  ctx.lineTo(x - s * 0.7, y + s * 1.1);
  ctx.lineTo(x - s * 0.05, y + s * 0.65);
  ctx.closePath();
  ctx.fill();
}

function drawCheck(ctx, x, y, s, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, s * 0.16);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(x, y, s, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - s * 0.45, y);
  ctx.lineTo(x - s * 0.1, y + s * 0.38);
  ctx.lineTo(x + s * 0.5, y - s * 0.35);
  ctx.stroke();
}

function drawChevrons(ctx, x, y, s, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, s * 0.22);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const offset of [0, s * 0.7]) {
    ctx.beginPath();
    ctx.moveTo(x - s * 0.8, y + offset);
    ctx.lineTo(x, y - s * 0.6 + offset);
    ctx.lineTo(x + s * 0.8, y + offset);
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------
// عناصر الكارت
// ---------------------------------------------------------------------
function paintNebula(ctx, x, y, w, h, seed) {
  const rand = seeded(seed);

  const base = ctx.createLinearGradient(x, y, x + w, y + h);
  base.addColorStop(0, '#0a0320');
  base.addColorStop(0.5, '#1c0a4a');
  base.addColorStop(1, '#0d0526');
  ctx.fillStyle = base;
  ctx.fillRect(x, y, w, h);

  const colors = [
    '168,85,247',
    '124,58,237',
    '236,72,153',
    '99,102,241',
    '59,130,246'
  ];

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  for (let i = 0; i < 16; i++) {
    const cx = x + rand() * w;
    const cy = y + rand() * h;
    const radius = 90 + rand() * 200;
    const color = colors[Math.floor(rand() * colors.length)];
    const alpha = 0.12 + rand() * 0.22;

    const blob = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    blob.addColorStop(0, `rgba(${color},${alpha})`);
    blob.addColorStop(1, `rgba(${color},0)`);

    ctx.fillStyle = blob;
    ctx.fillRect(x, y, w, h);
  }

  ctx.restore();

  for (let i = 0; i < 160; i++) {
    const sx = x + rand() * w;
    const sy = y + rand() * h;
    const r = rand() * 1.6 + 0.3;

    ctx.fillStyle = `rgba(255,255,255,${0.25 + rand() * 0.7})`;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function pill(ctx, x, y, height, text, icon, options = {}) {
  ctx.font = `bold ${options.font ?? 22}px sans-serif`;

  const iconSpace = icon ? height * 0.9 : 0;
  const width = ctx.measureText(text).width + iconSpace + height * 0.7;
  const left = options.alignRight ? x - width : x;

  ctx.fillStyle = options.fill ?? 'rgba(12,4,32,0.82)';
  roundedRect(ctx, left, y, width, height, height / 2);
  ctx.fill();

  ctx.strokeStyle = options.stroke ?? 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  roundedRect(ctx, left, y, width, height, height / 2);
  ctx.stroke();

  if (icon) icon(left + height * 0.62, y + height / 2);

  ctx.textAlign = 'left';
  ctx.fillStyle = options.color ?? '#ffffff';
  ctx.fillText(text, left + height * 0.35 + iconSpace, y + height / 2 + (options.font ?? 22) * 0.35);

  return width;
}

function glassBox(ctx, x, y, w, h, radius = 22) {
  ctx.fillStyle = 'rgba(10,3,30,0.38)';
  roundedRect(ctx, x, y, w, h, radius);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 2;
  roundedRect(ctx, x, y, w, h, radius);
  ctx.stroke();
}

function drawBadge(ctx, cx, cy, icon, unlocked) {
  const r = 28;

  if (unlocked) {
    ctx.save();
    ctx.shadowColor = 'rgba(192,132,252,0.9)';
    ctx.shadowBlur = 18;

    const fill = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    fill.addColorStop(0, '#c084fc');
    fill.addColorStop(1, '#6d28d9');

    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    icon(ctx, cx, cy, 14, '#ffffff');
    return;
  }

  ctx.save();
  ctx.setLineDash([6, 6]);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  icon(ctx, cx, cy, 13, 'rgba(255,255,255,0.14)');
}

async function createRankCard({
  displayName,
  username,
  userId,
  avatarURL,
  bannerURL,
  member,
  level,
  rank,
  total,
  into,
  needed,
  streak,
  best,
  weekMs
}) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  const cardGradient = ctx.createLinearGradient(0, 0, 0, H);
  cardGradient.addColorStop(0, '#7c3aed');
  cardGradient.addColorStop(0.35, '#5b21b6');
  cardGradient.addColorStop(0.7, '#2e1065');
  cardGradient.addColorStop(1, '#12062b');

  // الخلفية + موجات خفيفة
  ctx.save();
  roundedRect(ctx, 0, 0, W, H, 44);
  ctx.clip();

  ctx.fillStyle = cardGradient;
  ctx.fillRect(0, 0, W, H);

  ctx.lineWidth = 1.5;
  for (let i = 0; i < 26; i++) {
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.beginPath();

    for (let x = 0; x <= W; x += 12) {
      const y = 330 + i * 24 + Math.sin(x / 70 + i * 0.7) * 14;

      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }

    ctx.stroke();
  }

  // البانر
  const bx = 24;
  const by = 24;
  const bw = W - 48;
  const bh = 280;

  ctx.save();
  roundedRect(ctx, bx, by, bw, bh, 30);
  ctx.clip();

  let drewBanner = false;

  if (bannerURL) {
    try {
      const banner = await loadImage(bannerURL);
      const scale = Math.max(bw / banner.width, bh / banner.height);
      const dw = banner.width * scale;
      const dh = banner.height * scale;

      ctx.drawImage(banner, bx + (bw - dw) / 2, by + (bh - dh) / 2, dw, dh);
      drewBanner = true;
    } catch {
      drewBanner = false;
    }
  }

  if (!drewBanner) {
    const seed = Number(String(userId).slice(-9)) || 7;

    paintNebula(ctx, bx, by, bw, bh, seed);
  }

  const fade = ctx.createLinearGradient(0, by + bh - 110, 0, by + bh);
  fade.addColorStop(0, 'rgba(46,16,101,0)');
  fade.addColorStop(1, 'rgba(46,16,101,0.55)');
  ctx.fillStyle = fade;
  ctx.fillRect(bx, by + bh - 110, bw, 110);

  ctx.restore();

  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 2;
  roundedRect(ctx, bx, by, bw, bh, 30);
  ctx.stroke();

  // الصورة الشخصية
  const ax = 150;
  const ay = 304;

  ctx.fillStyle = cardGradient;
  ctx.beginPath();
  ctx.arc(ax, ay, 116, 0, Math.PI * 2);
  ctx.fill();

  try {
    const avatar = await loadImage(avatarURL);

    ctx.save();
    ctx.beginPath();
    ctx.arc(ax, ay, 96, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(avatar, ax - 96, ay - 96, 192, 192);
    ctx.restore();
  } catch {
    ctx.fillStyle = '#7c3aed';
    ctx.beginPath();
    ctx.arc(ax, ay, 96, 0, Math.PI * 2);
    ctx.fill();
  }

  const ring = ctx.createLinearGradient(ax - 100, ay - 100, ax + 100, ay + 100);
  ring.addColorStop(0, '#e9d5ff');
  ring.addColorStop(1, '#8b5cf6');

  ctx.save();
  ctx.shadowColor = 'rgba(167,139,250,0.8)';
  ctx.shadowBlur = 16;
  ctx.strokeStyle = ring;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(ax, ay, 100, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // بادج الستريك على حافة البانر
  const streakText = streak > 0
    ? `${streak} DAY STREAK`
    : 'NO STREAK YET';

  pill(
    ctx,
    290,
    256,
    50,
    streakText,
    (ix, iy) => drawFlame(ctx, ix, iy, 13, streak > 0 ? '#fb923c' : '#6b7280'),
    { font: 21 }
  );

  // الاسم
  const latinOnly = /^[\x20-\x7E]+$/;
  const mainName = latinOnly.test(displayName) ? displayName : `@${username}`;
  const subName = mainName.startsWith('@') ? '' : `@${username}`;

  let nameSize = 46;

  ctx.textAlign = 'left';
  ctx.font = `bold ${nameSize}px sans-serif`;

  while (ctx.measureText(mainName).width > 380 && nameSize > 26) {
    nameSize -= 2;
    ctx.font = `bold ${nameSize}px sans-serif`;
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillText(mainName, 290, 372);

  if (subName) {
    ctx.fillStyle = '#c4b5fd';
    ctx.font = '24px sans-serif';
    ctx.fillText(subName.slice(0, 28), 290, 406);
  }

  // وقت المذاكرة هذا الأسبوع
  pill(
    ctx,
    W - 44,
    340,
    54,
    `${shortTime(weekMs)} / 7D`,
    (ix, iy) => drawClock(ctx, ix, iy, 11, '#fde047'),
    {
      alignRight: true,
      font: 22,
      fill: 'rgba(250,204,21,0.14)',
      stroke: 'rgba(250,204,21,0.45)',
      color: '#fef08a'
    }
  );

  // إحصائيات المذاكرة
  ctx.fillStyle = '#a78bfa';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('STUDY STATS', 44, 478);

  const tiles = [
    { label: 'MESSAGES', value: String(member.messages ?? 0), icon: drawChat },
    { label: 'TOTAL STUDY', value: shortTime(member.studyMs), icon: drawClock },
    { label: 'SESSIONS', value: String(member.studySessions ?? 0), icon: drawCheck }
  ];

  const tileW = 257;
  const gap = 20;

  tiles.forEach((tile, i) => {
    const tx = 44 + i * (tileW + gap);

    glassBox(ctx, tx, 494, tileW, 96);

    tile.icon(ctx, tx + 34, 524, 12, '#c4b5fd');

    ctx.fillStyle = '#c4b5fd';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(tile.label, tx + 58, 530);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 36px sans-serif';
    ctx.fillText(tile.value, tx + 24, 572);
  });

  // الليفل
  drawChevrons(ctx, 56, 640, 11, '#c4b5fd');

  ctx.fillStyle = '#c4b5fd';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('LEVEL', 80, 650);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 84px sans-serif';
  ctx.fillText(String(level), 44, 730);

  ctx.font = 'bold 26px sans-serif';
  ctx.fillText(`${into} / ${needed} XP`, 200, 696);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#c4b5fd';
  ctx.font = '22px sans-serif';
  ctx.fillText(`${Math.max(0, needed - into)} XP to level ${level + 1}`, W - 44, 696);

  const progress = Math.max(0, Math.min(1, into / Math.max(1, needed)));
  const barX = 200;
  const barW = W - 44 - barX;

  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  roundedRect(ctx, barX, 712, barW, 16, 8);
  ctx.fill();

  const barFill = ctx.createLinearGradient(barX, 0, barX + barW, 0);
  barFill.addColorStop(0, '#a78bfa');
  barFill.addColorStop(1, '#f0abfc');

  const filled = Math.max(16, barW * progress);

  ctx.save();
  ctx.shadowColor = 'rgba(192,132,252,0.8)';
  ctx.shadowBlur = 14;
  ctx.fillStyle = barFill;
  roundedRect(ctx, barX, 712, filled, 16, 8);
  ctx.fill();
  ctx.restore();

  // الشارات
  glassBox(ctx, 44, 764, 380, 120);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#c4b5fd';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('BADGES', 64, 796);

  const badges = [
    { icon: drawFlame, unlocked: best >= 3 },
    { icon: drawClock, unlocked: (member.studyMs ?? 0) >= 10 * 3_600_000 },
    { icon: drawStar, unlocked: level >= 10 },
    { icon: drawTrophy, unlocked: rank > 0 && rank <= 3 }
  ];

  badges.forEach((badge, i) => {
    drawBadge(ctx, 94 + i * 84, 842, badge.icon, badge.unlocked);
  });

  // الرانك والـ XP
  glassBox(ctx, 444, 764, 412, 120);

  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(468, 824);
  ctx.lineTo(832, 824);
  ctx.stroke();

  drawTrophy(ctx, 478, 796, 12, '#c4b5fd');
  drawBolt(ctx, 478, 854, 12, '#c4b5fd');

  ctx.textAlign = 'left';
  ctx.fillStyle = '#c4b5fd';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('RANK', 504, 803);
  ctx.fillText('TOTAL XP', 504, 861);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(rank ? `#${rank.toLocaleString('en-US')}` : '-', 832, 808);
  ctx.fillText(Number(member.xp ?? 0).toLocaleString('en-US'), 832, 866);

  ctx.textAlign = 'left';
  ctx.font = '17px sans-serif';
  ctx.fillStyle = 'rgba(196,181,253,0.7)';
  ctx.fillText(`of ${total}`, 580, 803);

  ctx.restore();

  // إطار خارجي مضيء
  const border = ctx.createLinearGradient(0, 0, W, H);
  border.addColorStop(0, '#c084fc');
  border.addColorStop(1, '#6d28d9');

  ctx.strokeStyle = border;
  ctx.lineWidth = 4;
  roundedRect(ctx, 2, 2, W - 4, H - 4, 43);
  ctx.stroke();

  return new AttachmentBuilder(
    await canvas.encode('png'),
    { name: 'focus-and-play-profile.png' }
  );
}

export async function buildProfile(settings, user, guildMember) {
  const member = getMember(settings, user.id);
  const { level, into, needed } = levelOf(member.xp);
  const { rank, total } = getRank(settings, user.id);
  const { streak, best } = getStreak(member);

  // بنجيب بيانات المستخدم كاملة عشان البانر
  const fullUser = await user.fetch().catch(() => user);

  const displayName =
    guildMember?.displayName ?? user.globalName ?? user.username;

  const avatarURL = (guildMember ?? user).displayAvatarURL({
    extension: 'png',
    size: 256
  });

  const bannerURL = fullUser.bannerURL?.({ extension: 'png', size: 1024 }) ?? null;

  const card = await createRankCard({
    displayName,
    username: user.username,
    userId: user.id,
    avatarURL,
    bannerURL,
    member,
    level,
    rank,
    total,
    into,
    needed,
    streak,
    best,
    weekMs: weeklyStudyMs(member)
  });

  return { files: [card] };
}
