import { randomBytes } from 'node:crypto';
import {
  ChannelType,
  EmbedBuilder,
  AttachmentBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder
} from 'discord.js';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { flush, getGuild, touch } from './store.js';

export const commands = [
  new SlashCommandBuilder()
    .setName('rank')
    .setDescription('Your level, or someone else\'s')
    .addUserOption((option) =>
      option.setName('user').setDescription('Whose profile')
    ),
  new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('The top members'),
  new SlashCommandBuilder()
    .setName('levels')
    .setDescription('Level settings')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub.setName('channel')
        .setDescription('Where level-ups are announced')
        .addChannelOption((option) =>
          option.setName('channel')
            .setDescription('Announcement channel')
            .addChannelTypes(ChannelType.GuildText)
        )
    )
    .addSubcommand((sub) =>
      sub.setName('ignore')
        .setDescription('A channel that gives no experience')
        .addChannelOption((option) =>
          option.setName('channel')
            .setDescription('The channel')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub.setName('unignore')
        .setDescription('A channel gives experience again')
        .addChannelOption((option) =>
          option.setName('channel')
            .setDescription('The channel')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub.setName('reset')
        .setDescription('Reset a member to zero')
        .addUserOption((option) =>
          option.setName('user')
            .setDescription('Whose')
            .setRequired(true)
        )
    )
].map((command) => command.toJSON());

const COOLDOWN_MS = 60_000;
const FOCUS_OPTIONS = [15, 25, 30, 45, 60, 90, 120];
const BREAK_OPTIONS = [5, 10, 15, 20, 30];
const TIMER_REFRESH_MS = 20_000;

const THEMES = {
  sakura_night: {
    label: 'ساكورا ليلي',
    emoji: '🌸',
    color: 0x6f7cd8,
    bg: ['#181c46', '#2b336e', '#4c579e'],
    glow: 'rgba(182, 192, 255, 0.24)',
    accent: ['#9ab0ff', '#d6b4ff'],
    stars: true,
    moon: true,
    sakuraBranches: true,
    aurora: null,
    particles: '235, 225, 255'
  },
  midnight_cosmos: {
    label: 'مجرة منتصف الليل',
    emoji: '🌌',
    color: 0x5c6bc0,
    bg: ['#06081a', '#12183b', '#241b4d'],
    glow: 'rgba(130, 150, 255, 0.24)',
    accent: ['#7986cb', '#ce93d8'],
    stars: true,
    moon: false,
    sakuraBranches: false,
    aurora: ['rgba(100,255,218,0.14)', 'rgba(159,168,218,0.16)'],
    particles: '200, 215, 255'
  },
  nordic_aurora: {
    label: 'شفق قطبي',
    emoji: '🌠',
    color: 0x26a69a,
    bg: ['#04131c', '#0b2b3b', '#144954'],
    glow: 'rgba(92, 242, 214, 0.20)',
    accent: ['#64ffda', '#4dd0e1'],
    stars: true,
    moon: true,
    sakuraBranches: false,
    aurora: ['rgba(72,245,196,0.22)', 'rgba(56,189,248,0.14)'],
    particles: '170, 255, 235'
  },
  sunset_horizon: {
    label: 'غروب بنفسجي',
    emoji: '🌇',
    color: 0xe0745a,
    bg: ['#241142', '#8e2d63', '#f0944d'],
    glow: 'rgba(255, 186, 115, 0.24)',
    accent: ['#ffb76b', '#ff758f'],
    stars: false,
    moon: false,
    sakuraBranches: false,
    aurora: ['rgba(255,154,118,0.16)', 'rgba(251,194,235,0.14)'],
    particles: '255, 224, 178'
  },
  emerald_forest: {
    label: 'غابة زمردية',
    emoji: '🌲',
    color: 0x2f9e6f,
    bg: ['#051a12', '#0d4230', '#1d6b50'],
    glow: 'rgba(110, 255, 185, 0.18)',
    accent: ['#69f0ae', '#26c6da'],
    stars: true,
    moon: false,
    sakuraBranches: false,
    aurora: ['rgba(52,211,153,0.14)', 'rgba(16,185,129,0.10)'],
    particles: '185, 255, 220'
  },
  lavender_mist: {
    label: 'ضباب اللافندر',
    emoji: '🪻',
    color: 0x9b72cf,
    bg: ['#1b1230', '#3a2666', '#674799'],
    glow: 'rgba(216, 180, 254, 0.22)',
    accent: ['#e9d5ff', '#c084fc'],
    stars: true,
    moon: true,
    sakuraBranches: false,
    aurora: null,
    particles: '243, 232, 255'
  },
  ocean_abyss: {
    label: 'أعماق المحيط',
    emoji: '🌊',
    color: 0x1e88e5,
    bg: ['#041326', '#0a2b52', '#124b7d'],
    glow: 'rgba(100, 205, 255, 0.20)',
    accent: ['#64b5f6', '#4dd0e1'],
    stars: false,
    moon: false,
    sakuraBranches: false,
    aurora: ['rgba(56,189,248,0.18)', 'rgba(14,165,233,0.12)'],
    particles: '186, 230, 253'
  },
  amber_lofi: {
    label: 'لو-فاي دافئ',
    emoji: '🕯️',
    color: 0xd9822b,
    bg: ['#1f130a', '#472812', '#75411c'],
    glow: 'rgba(255, 183, 77, 0.22)',
    accent: ['#ffcc80', '#ff8a65'],
    stars: false,
    moon: false,
    sakuraBranches: false,
    aurora: null,
    particles: '255, 224, 178'
  },
  crimson_dusk: {
    label: 'شفق قرمزي',
    emoji: '🌺',
    color: 0xc23b5a,
    bg: ['#1d0918', '#541434', '#8f2448'],
    glow: 'rgba(255, 120, 160, 0.20)',
    accent: ['#ff80ab', '#ea80fc'],
    stars: true,
    moon: false,
    sakuraBranches: false,
    aurora: null,
    particles: '255, 205, 224'
  },
  minimal_slate: {
    label: 'داكن بسيط',
    emoji: '🖤',
    color: 0x2b2d31,
    bg: ['#121316', '#1b1d22', '#252830'],
    glow: 'rgba(255, 255, 255, 0.08)',
    accent: ['#e2e8f0', '#94a3b8'],
    stars: false,
    moon: false,
    sakuraBranches: false,
    aurora: null,
    particles: '226, 232, 240'
  }
};

const runningTimers = new Map();
const refreshers = new Map();
export const xpForLevel = (level) =>
  5 * level * level + 50 * level + 100;

export function levelOf(totalXp = 0) {
  let level = 0;
  let rest = Math.max(0, Number(totalXp) || 0);

  while (rest >= xpForLevel(level)) {
    rest -= xpForLevel(level);
    level++;
  }

  return {
    level,
    into: rest,
    needed: xpForLevel(level)
  };
}

function getMember(settings, userId) {
  settings.members ??= {};
  const member = settings.members[userId] ??= {};

  member.xp ??= 0;
  member.last ??= 0;
  member.messages ??= 0;
  member.studyMs ??= 0;
  member.studySessions ??= 0;

  return member;
}

function getRank(settings, userId) {
  const sorted = Object.entries(settings.members ?? {})
    .sort((a, b) => (b[1].xp ?? 0) - (a[1].xp ?? 0));

  const position = sorted.findIndex(([id]) => id === userId);

  return {
    rank: position === -1 ? 0 : position + 1,
    total: sorted.length
  };
}

function getStudyRoom(settings, channelId) {
  settings.studyRooms ??= {};

  const room = settings.studyRooms[channelId] ??= {
    focusMinutes: 25,
    breakMinutes: 5,
    style: 'sakura_night',
    panelMessageId: null,
    timer: null
  };

  room.focusMinutes ??= 25;
  room.breakMinutes ??= 5;
  room.style ??= 'sakura_night';
  room.panelMessageId ??= null;
  room.timer ??= null;

  return room;
}

function formatStudyTime(ms = 0) {
  const totalMinutes = Math.floor(Math.max(0, ms) / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) return `${minutes} دقيقة`;
  if (minutes === 0) return `${hours} ساعة`;

  return `${hours} ساعة و${minutes} دقيقة`;
}

function formatClock(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function roundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.closePath();
}

function seeded(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function createRankCard({
  displayName,
  avatarURL,
  member,
  level,
  rank,
  total,
  into,
  needed
}) {
  const canvas = createCanvas(1100, 430);
  const ctx = canvas.getContext('2d');

  const background = ctx.createLinearGradient(0, 0, 1100, 430);
  background.addColorStop(0, '#0b1224');
  background.addColorStop(0.52, '#172554');
  background.addColorStop(1, '#241044');

  ctx.fillStyle = background;
  roundedRect(ctx, 0, 0, 1100, 430, 34);
  ctx.fill();

  ctx.strokeStyle = '#6478e8';
  ctx.lineWidth = 3;
  roundedRect(ctx, 3, 3, 1094, 424, 31);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#aab8ff';
  ctx.font = 'bold 25px sans-serif';
  ctx.fillText('FOCUS AND PLAY • MEMBER PROFILE', 58, 58);

  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  roundedRect(ctx, 45, 85, 1010, 285, 26);
  ctx.fill();

  try {
    const avatar = await loadImage(avatarURL);

    ctx.save();
    ctx.beginPath();
    ctx.arc(160, 210, 88, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(avatar, 72, 122, 176, 176);
    ctx.restore();

    ctx.strokeStyle = '#8b9cff';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(160, 210, 92, 0, Math.PI * 2);
    ctx.stroke();
  } catch {
    ctx.fillStyle = '#596baf';
    ctx.beginPath();
    ctx.arc(160, 210, 88, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 42px sans-serif';
  ctx.fillText(String(displayName).slice(0, 20), 300, 175);

  ctx.fillStyle = '#aab8ff';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(`LEVEL ${level}`, 302, 220);

  ctx.fillStyle = '#30396c';
  roundedRect(ctx, 850, 125, 155, 112, 22);
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 45px sans-serif';
  ctx.fillText(`#${rank || '-'}`, 927, 178);

  ctx.fillStyle = '#b7c4ff';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('RANK', 927, 205);

  ctx.font = '15px sans-serif';
  ctx.fillText(`of ${total}`, 927, 226);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#b7c4ff';
  ctx.font = 'bold 19px sans-serif';
  ctx.fillText('TOTAL XP', 305, 285);
  ctx.fillText('MESSAGES', 520, 285);
  ctx.fillText('STUDY TIME', 735, 285);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 31px sans-serif';
  ctx.fillText(String(member.xp ?? 0), 305, 326);
  ctx.fillText(String(member.messages ?? 0), 520, 326);

  ctx.font = 'bold 23px sans-serif';
  ctx.fillText(formatStudyTime(member.studyMs), 735, 326);

  const progress = Math.max(0, Math.min(1, into / Math.max(1, needed)));

  ctx.fillStyle = '#b7c4ff';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('PROGRESS TO NEXT LEVEL', 305, 365);

  ctx.fillStyle = '#303b69';
  roundedRect(ctx, 555, 350, 450, 17, 9);
  ctx.fill();

  if (progress > 0) {
    const bar = ctx.createLinearGradient(555, 0, 1005, 0);
    bar.addColorStop(0, '#6e8cff');
    bar.addColorStop(1, '#bd83ff');

    ctx.fillStyle = bar;
    roundedRect(ctx, 555, 350, Math.max(17, 450 * progress), 17, 9);
    ctx.fill();
  }

  ctx.fillStyle = '#ffffff';
  ctx.font = '16px sans-serif';
  ctx.fillText(`${into} / ${needed} XP`, 555, 397);

  return new AttachmentBuilder(
    await canvas.encode('png'),
    { name: 'focus-and-play-profile.png' }
  );
}

async function buildProfile(settings, user, guildMember) {
  const member = getMember(settings, user.id);
  const { level, into, needed } = levelOf(member.xp);
  const { rank, total } = getRank(settings, user.id);

  const displayName =
    guildMember?.displayName ?? user.globalName ?? user.username;

  const avatarURL = (guildMember ?? user).displayAvatarURL({
    extension: 'png',
    size: 256
  });

  const card = await createRankCard({
    displayName,
    avatarURL,
    member,
    level,
    rank,
    total,
    into,
    needed
  });

  return {
    content:
      `📚 **وقت المذاكرة:** ${formatStudyTime(member.studyMs)}\n` +
      `🎯 **عدد الجلسات:** ${member.studySessions ?? 0}`,
    files: [card]
  };
}
function drawSakuraBranches(ctx, W, H, rand) {
  ctx.save();
  ctx.strokeStyle = 'rgba(25, 22, 46, 0.72)';
  ctx.lineCap = 'round';

  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(W + 10, 42);
  ctx.quadraticCurveTo(W * 0.76, 55, W * 0.56, 18);
  ctx.stroke();

  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(W * 0.84, 46);
  ctx.quadraticCurveTo(W * 0.74, 92, W * 0.66, 118);
  ctx.stroke();

  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-10, 28);
  ctx.quadraticCurveTo(W * 0.16, 48, W * 0.30, 12);
  ctx.stroke();

  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(-15, H - 15);
  ctx.quadraticCurveTo(W * 0.16, H - 75, W * 0.31, H - 155);
  ctx.stroke();

  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(W * 0.12, H - 52);
  ctx.quadraticCurveTo(W * 0.26, H - 45, W * 0.38, H - 78);
  ctx.stroke();

  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(W + 15, H - 10);
  ctx.quadraticCurveTo(W * 0.82, H - 80, W * 0.68, H - 165);
  ctx.stroke();

  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(W * 0.85, H - 55);
  ctx.quadraticCurveTo(W * 0.72, H - 50, W * 0.58, H - 85);
  ctx.stroke();

  const drawBlossom = (x, y, scale, angle) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(scale, scale);

    for (let p = 0; p < 5; p++) {
      ctx.save();
      ctx.rotate((p * Math.PI * 2) / 5);
      ctx.fillStyle = p % 2 === 0
        ? 'rgba(248, 226, 244, 0.92)'
        : 'rgba(232, 194, 232, 0.88)';
      ctx.beginPath();
      ctx.ellipse(0, -10, 6.5, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.fillStyle = 'rgba(255, 210, 150, 0.95)';
    ctx.beginPath();
    ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const clusterPoints = [
    [W * 0.63, 24], [W * 0.71, 46], [W * 0.78, 30], [W * 0.87, 54], [W * 0.94, 38],
    [W * 0.68, 95], [W * 0.75, 75], [W * 0.06, 36], [W * 0.15, 54], [W * 0.24, 28],
    [W * 0.05, H - 30], [W * 0.11, H - 68], [W * 0.19, H - 95], [W * 0.26, H - 128],
    [W * 0.32, H - 156], [W * 0.22, H - 55], [W * 0.35, H - 76],
    [W * 0.94, H - 28], [W * 0.87, H - 68], [W * 0.79, H - 102], [W * 0.71, H - 138],
    [W * 0.66, H - 165], [W * 0.76, H - 52], [W * 0.60, H - 84]
  ];

  for (const [bx, by] of clusterPoints) {
    drawBlossom(
      bx + (rand() - 0.5) * 14,
      by + (rand() - 0.5) * 14,
      0.75 + rand() * 0.55,
      rand() * Math.PI * 2
    );
  }

  for (let i = 0; i < 26; i++) {
    const px = rand() * W;
    const py = rand() * H;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rand() * Math.PI);
    ctx.fillStyle = `rgba(245, 215, 242, ${0.22 + rand() * 0.35})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, 7, 3.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

async function createTimerImage({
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
  const rand = seeded(42);

  ctx.save();
  roundedRect(ctx, 0, 0, W, H, 36);
  ctx.clip();

  const bg = ctx.createLinearGradient(0, 0, W * 0.25, H);
  bg.addColorStop(0, theme.bg[0]);
  bg.addColorStop(0.55, theme.bg[1]);
  bg.addColorStop(1, theme.bg[2]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  if (theme.aurora) {
    const wave1 = ctx.createRadialGradient(W * 0.28, H * 0.22, 20, W * 0.28, H * 0.22, 340);
    wave1.addColorStop(0, theme.aurora[0]);
    wave1.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = wave1;
    ctx.fillRect(0, 0, W, H);

    const wave2 = ctx.createRadialGradient(W * 0.72, H * 0.68, 25, W * 0.72, H * 0.68, 360);
    wave2.addColorStop(0, theme.aurora[1]);
    wave2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = wave2;
    ctx.fillRect(0, 0, W, H);
  }

  if (theme.stars) {
    for (let i = 0; i < 95; i++) {
      const x = rand() * W;
      const y = rand() * H * 0.85;
      const r = rand() * 1.9 + 0.4;

      ctx.fillStyle = `rgba(255,255,255,${0.2 + rand() * 0.65})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (theme.moon) {
    const moon = createCanvas(180, 180);
    const m = moon.getContext('2d');

    m.fillStyle = '#f8f5ff';
    m.beginPath();
    m.arc(90, 90, 48, 0, Math.PI * 2);
    m.fill();

    m.globalCompositeOperation = 'destination-out';
    m.beginPath();
    m.arc(110, 76, 43, 0, Math.PI * 2);
    m.fill();

    ctx.save();
    ctx.shadowColor = 'rgba(220, 210, 255, 0.75)';
    ctx.shadowBlur = 28;
    ctx.drawImage(moon, 675, 22);
    ctx.restore();
  }

  if (theme.sakuraBranches) {
    drawSakuraBranches(ctx, W, H, rand);
  } else if (theme.particles) {
    for (let i = 0; i < 28; i++) {
      const x = rand() * W;
      const y = rand() * H;
      ctx.fillStyle = `rgba(${theme.particles},${0.1 + rand() * 0.25})`;
      ctx.beginPath();
      ctx.arc(x, y, 2 + rand() * 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const glow = ctx.createRadialGradient(W / 2, 275, 25, W / 2, 275, 320);
  glow.addColorStop(0, theme.glow);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  if (!idle) {
    const phaseLabel = paused
      ? 'PAUSED'
      : phase === 'break'
        ? 'BREAK'
        : 'FOCUS';

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.68)';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(phaseLabel, W / 2, 165);
  }

  ctx.save();
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 22;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 148px sans-serif';
  ctx.fillText(formatClock(remainingMs), W / 2, 315);
  ctx.restore();

  const cx = W / 2;
  const cy = 415;

  ctx.save();
  ctx.fillStyle = 'rgba(226, 224, 242, 0.72)';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 26);
  ctx.lineTo(cx + 56, cy - 5);
  ctx.lineTo(cx, cy + 16);
  ctx.lineTo(cx - 56, cy - 5);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(cx - 32, cy + 7);
  ctx.lineTo(cx - 32, cy + 25);
  ctx.quadraticCurveTo(cx, cy + 45, cx + 32, cy + 25);
  ctx.lineTo(cx + 32, cy + 7);
  ctx.quadraticCurveTo(cx, cy + 27, cx - 32, cy + 7);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(226, 224, 242, 0.72)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx + 49, cy - 3);
  ctx.lineTo(cx + 49, cy + 24);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx + 49, cy + 27, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const progress = idle
    ? 0
    : Math.max(0, Math.min(1, 1 - remainingMs / Math.max(1, totalMs)));

  const barW = 280;
  const barX = (W - barW) / 2;

  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  roundedRect(ctx, barX, 476, barW, 6, 3);
  ctx.fill();

  if (progress > 0) {
    const fill = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    fill.addColorStop(0, theme.accent[0]);
    fill.addColorStop(1, theme.accent[1]);

    ctx.fillStyle = fill;
    roundedRect(ctx, barX, 476, Math.max(6, barW * progress), 6, 3);
    ctx.fill();
  }

  ctx.restore();

  return canvas.encode('png');
}

async function buildTimerPanel(room) {
  const timer = room.timer;
  const theme = THEMES[room.style] ?? THEMES.sakura_night;
  const phase = timer?.phase ?? 'focus';

  const totalMs = timer
    ? (phase === 'break' ? timer.breakMinutes : timer.focusMinutes) * 60_000
    : room.focusMinutes * 60_000;

  const remainingMs = !timer
    ? totalMs
    : timer.paused
      ? timer.remainingMs ?? 0
      : Math.max(0, timer.endsAt - Date.now());

  const image = await createTimerImage({
    theme,
    remainingMs,
    totalMs,
    phase,
    paused: Boolean(timer?.paused),
    idle: !timer
  });

  const file = new AttachmentBuilder(image, { name: 'timer.png' });

  const embed = new EmbedBuilder()
    .setColor(theme.color)
    .setTitle('📚 Study Time')
    .setImage('attachment://timer.png');

  if (timer) {
    const participantCount = Object.keys(timer.participants ?? {}).length;
    const minutes = Math.round(totalMs / 60_000);
    const phaseName = phase === 'break' ? '☕ وقت الراحة' : '📖 وقت التركيز';

    const statusLine = timer.paused
      ? '⏸️ متوقف مؤقتًا'
      : `ينتهي <t:${Math.floor(timer.endsAt / 1000)}:R>`;

    embed.setDescription(
      `⏱️ **${formatClock(remainingMs)}** (${minutes} دقيقة)\n` +
      `${phaseName} • ${statusLine}\n` +
      `👥 المشاركون: **${participantCount}**\n` +
      `🆔 **Timer ID:** \`${timer.id ?? '-'}\``
    );
  } else {
    embed.setDescription(
      'اختار مدة التركيز ومدة الراحة وشكل الخلفية، وبعدها ابدأ الجلسة.\n' +
      'أي عضو يقدر ينضم للجلسة ويُحسب له الوقت من لحظة انضمامه.'
    );

    embed.addFields(
      {
        name: 'مدة التركيز',
        value: `${room.focusMinutes} دقيقة`,
        inline: true
      },
      {
        name: 'مدة الراحة',
        value: `${room.breakMinutes} دقيقة`,
        inline: true
      },
      {
        name: 'الخلفية',
        value: `${theme.emoji} ${theme.label}`,
        inline: true
      }
    );
  }

  const components = [];

  if (!timer) {
    components.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('study:focus')
          .setPlaceholder('اختار مدة التركيز')
          .addOptions(
            FOCUS_OPTIONS.map((n) => ({
              label: `${n} دقيقة`,
              value: String(n),
              default: room.focusMinutes === n
            }))
          )
      ),
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('study:break')
          .setPlaceholder('اختار مدة الراحة')
          .addOptions(
            BREAK_OPTIONS.map((n) => ({
              label: `${n} دقيقة`,
              value: String(n),
              default: room.breakMinutes === n
            }))
          )
      ),
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('study:style')
          .setPlaceholder('اختار شكل الخلفية (10 خلفيات)')
          .addOptions(
            Object.entries(THEMES).map(([key, t]) => ({
              label: t.label,
              value: key,
              emoji: t.emoji,
              default: room.style === key
            }))
          )
      ),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('study:start')
          .setLabel('ابدأ الجلسة')
          .setEmoji('▶️')
          .setStyle(ButtonStyle.Success)
      )
    );
  } else {
    components.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('study:join')
          .setLabel('انضم')
          .setEmoji('🙋')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId('study:pause')
          .setLabel(timer.paused ? 'استئناف' : 'إيقاف مؤقت')
          .setEmoji(timer.paused ? '▶️' : '⏸️')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId('study:stop')
          .setLabel('إنهاء')
          .setEmoji('⏹️')
          .setStyle(ButtonStyle.Danger)
      )
    );
  }

  return {
    embeds: [embed],
    components,
    files: [file],
    attachments: []
  };
}
async function showTimerPanel(message) {
  const settings = await getGuild(message.guild.id);
  const room = getStudyRoom(settings, message.channelId);

  if (room.panelMessageId) {
    const old = await message.channel.messages
      .fetch(room.panelMessageId)
      .catch(() => null);

    if (old) await old.delete().catch(() => {});
  }

  const { attachments, ...payload } = await buildTimerPanel(room);
  const panel = await message.channel.send(payload);

  room.panelMessageId = panel.id;
  touch();
  await flush();

  if (room.timer && !room.timer.paused) {
    startRefresh(message.client, message.guild.id, message.channelId);
  }
}

function timerKey(guildId, channelId) {
  return `${guildId}:${channelId}`;
}

function stopRefresh(key) {
  const interval = refreshers.get(key);

  if (interval) clearInterval(interval);
  refreshers.delete(key);
}

function startRefresh(client, guildId, channelId) {
  const key = timerKey(guildId, channelId);

  stopRefresh(key);

  const interval = setInterval(async () => {
    try {
      const settings = await getGuild(guildId);
      const room = getStudyRoom(settings, channelId);

      if (!room.timer) {
        stopRefresh(key);
        return;
      }

      if (room.timer.paused || !room.panelMessageId) return;

      const channel = await client.channels
        .fetch(channelId)
        .catch(() => null);

      if (!channel?.isTextBased()) return;

      const panel = await channel.messages
        .fetch(room.panelMessageId)
        .catch(() => null);

      if (!panel) return;

      const payload = await buildTimerPanel(room);
      await panel.edit(payload);
    } catch (err) {
      console.error('Timer refresh error:', err);
    }
  }, TIMER_REFRESH_MS);

  if (interval.unref) interval.unref();
  refreshers.set(key, interval);
}

function awardParticipantTime(settings, timer, now = Date.now()) {
  if (!timer?.participants) return;

  const effectiveNow = timer.paused
    ? (timer.pausedAt ?? now)
    : Math.min(now, timer.endsAt ?? now);

  for (const [userId, session] of Object.entries(timer.participants)) {
    const joinedAt = session.activeSince ?? session.joinedAt ?? effectiveNow;
    const deltaMs = Math.max(0, effectiveNow - joinedAt);

    if (deltaMs > 0 && timer.phase === 'focus') {
      const member = getMember(settings, userId);
      member.studyMs += deltaMs;

      const earnedXp = Math.floor(deltaMs / 60_000);
      if (earnedXp > 0) {
        member.xp += earnedXp;
      }
    }

    session.activeSince = timer.paused ? null : effectiveNow;
  }
}

function finalizeStudySession(settings, timer, now = Date.now()) {
  if (!timer?.participants) return;

  awardParticipantTime(settings, timer, now);

  for (const [userId, session] of Object.entries(timer.participants)) {
    if (session.countedSession) continue;
    const joinedDuration = (session.accumulatedMs ?? 0) +
      (session.activeSince ? Math.max(0, now - session.activeSince) : 0);

    if (joinedDuration >= 60_000) {
      const member = getMember(settings, userId);
      member.studySessions += 1;
      session.countedSession = true;
    }
  }
}

async function scheduleTimerEnd(client, guildId, channelId, delayMs) {
  const key = timerKey(guildId, channelId);
  const existing = runningTimers.get(key);
  if (existing) clearTimeout(existing);

  const timeout = setTimeout(async () => {
    runningTimers.delete(key);

    try {
      const settings = await getGuild(guildId);
      const room = getStudyRoom(settings, channelId);
      const timer = room.timer;
      if (!timer || timer.paused) return;

      const now = Date.now();
      if (now < timer.endsAt) {
        await scheduleTimerEnd(client, guildId, channelId, timer.endsAt - now);
        return;
      }

      if (timer.phase === 'focus') {
        awardParticipantTime(settings, timer, timer.endsAt);

        const breakMs = Math.max(1, timer.breakMinutes) * 60_000;
        timer.phase = 'break';
        timer.endsAt = timer.endsAt + breakMs;
        timer.remainingMs = breakMs;

        for (const session of Object.values(timer.participants ?? {})) {
          session.activeSince = timer.endsAt - breakMs;
        }

        touch();
        await flush();

        const channel = await client.channels.fetch(channelId).catch(() => null);
        if (channel?.isTextBased() && room.panelMessageId) {
          const panel = await channel.messages
            .fetch(room.panelMessageId)
            .catch(() => null);
          if (panel) await panel.edit(await buildTimerPanel(room));
          await channel.send('☕ انتهى وقت التركيز! بدأ الآن **وقت الراحة**.');
        }

        await scheduleTimerEnd(client, guildId, channelId, breakMs);
      } else {
        finalizeStudySession(settings, timer, timer.endsAt);
        room.timer = null;
        stopRefresh(key);

        touch();
        await flush();

        const channel = await client.channels.fetch(channelId).catch(() => null);
        if (channel?.isTextBased() && room.panelMessageId) {
          const panel = await channel.messages
            .fetch(room.panelMessageId)
            .catch(() => null);
          if (panel) await panel.edit(await buildTimerPanel(room));
          await channel.send('🎉 اكتملت الجلسة! تم حفظ وقت المذاكرة والإحصائيات.');
        }
      }
    } catch (err) {
      console.error('Timer completion error:', err);
    }
  }, Math.max(0, delayMs));

  if (timeout.unref) timeout.unref();
  runningTimers.set(key, timeout);
}

export async function restoreTimers(client) {
  void client;
}

export async function handleMessage(message) {
  if (!message.guild || message.author.bot) return;

  const content = message.content.trim();
  if (content === '!study' || content === '/study') {
    await showTimerPanel(message);
    return;
  }

  const settings = await getGuild(message.guild.id);
  const ignoredChannels = new Set(settings.ignoredChannels ?? []);
  if (ignoredChannels.has(message.channelId)) return;

  const member = getMember(settings, message.author.id);
  member.messages += 1;

  const now = Date.now();
  if (now - member.last < COOLDOWN_MS) {
    touch();
    await flush();
    return;
  }

  const beforeLevel = levelOf(member.xp).level;
  const gainedXp = 15 + Math.floor(Math.random() * 11);
  member.last = now;
  member.xp += gainedXp;

  const afterLevel = levelOf(member.xp).level;
  touch();
  await flush();

  if (afterLevel > beforeLevel && settings.announceChannelId) {
    const announceChannel = await message.guild.channels
      .fetch(settings.announceChannelId)
      .catch(() => null);

    if (announceChannel?.isTextBased()) {
      await announceChannel.send(
        `🎊 مبروك <@${message.author.id}>! وصلت إلى **Level ${afterLevel}**.`
      );
    }
  }
}

export async function handleInteraction(interaction) {
  if (interaction.isChatInputCommand()) {
    const settings = await getGuild(interaction.guildId);

    if (interaction.commandName === 'rank') {
      const targetUser = interaction.options.getUser('user') ?? interaction.user;
      const guildMember = await interaction.guild.members
        .fetch(targetUser.id)
        .catch(() => null);

      await interaction.deferReply();
      const payload = await buildProfile(settings, targetUser, guildMember);
      await interaction.editReply(payload);
      return;
    }

    if (interaction.commandName === 'leaderboard') {
      const sorted = Object.entries(settings.members ?? {})
        .sort((a, b) => (b[1].xp ?? 0) - (a[1].xp ?? 0))
        .slice(0, 10);

      const lines = sorted.length
        ? await Promise.all(
            sorted.map(async ([userId, data], index) => {
              const member = await interaction.guild.members
                .fetch(userId)
                .catch(() => null);
              const name = member?.displayName ?? `<@${userId}>`;
              const { level } = levelOf(data.xp ?? 0);
              return `**${index + 1}.** ${name} — Level **${level}** (${data.xp ?? 0} XP)`;
            })
          )
        : ['لا توجد بيانات بعد.'];

      const embed = new EmbedBuilder()
        .setColor(0x6f7cd8)
        .setTitle('🏆 Leaderboard')
        .setDescription(lines.join('\n'));

      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (interaction.commandName === 'levels') {
      const sub = interaction.options.getSubcommand();
      settings.ignoredChannels ??= [];

      if (sub === 'channel') {
        const channel = interaction.options.getChannel('channel');
        settings.announceChannelId = channel ? channel.id : null;
        touch();
        await flush();

        await interaction.reply({
          content: channel
            ? `✅ تم تحديد <#${channel.id}> كقناة إعلان المستويات.`
            : '✅ تم إلغاء قناة إعلان المستويات.',
          ephemeral: true
        });
        return;
      }

      if (sub === 'ignore') {
        const channel = interaction.options.getChannel('channel', true);
        if (!settings.ignoredChannels.includes(channel.id)) {
          settings.ignoredChannels.push(channel.id);
          touch();
          await flush();
        }
        await interaction.reply({
          content: `🚫 تم تجاهل <#${channel.id}> من احتساب الخبرة.`,
          ephemeral: true
        });
        return;
      }

      if (sub === 'unignore') {
        const channel = interaction.options.getChannel('channel', true);
        settings.ignoredChannels = settings.ignoredChannels.filter(
          (id) => id !== channel.id
        );
        touch();
        await flush();

        await interaction.reply({
          content: `✅ تم إعادة تفعيل الخبرة في <#${channel.id}>.`,
          ephemeral: true
        });
        return;
      }

      if (sub === 'reset') {
        const user = interaction.options.getUser('user', true);
        settings.members ??= {};
        settings.members[user.id] = {
          xp: 0,
          last: 0,
          messages: 0,
          studyMs: 0,
          studySessions: 0
        };
        touch();
        await flush();

        await interaction.reply({
          content: `🔄 تم تصفير بيانات <@${user.id}>.`,
          ephemeral: true
        });
      }
    }
    return;
  }

  if (interaction.isStringSelectMenu()) {
    const settings = await getGuild(interaction.guildId);
    const room = getStudyRoom(settings, interaction.channelId);

    if (room.timer) {
      await interaction.reply({
        content: '⚠️ لا يمكن تغيير الإعدادات أثناء تشغيل الجلسة.',
        ephemeral: true
      });
      return;
    }

    const selected = interaction.values[0];
    if (interaction.customId === 'study:focus') {
      room.focusMinutes = Number(selected);
    } else if (interaction.customId === 'study:break') {
      room.breakMinutes = Number(selected);
    } else if (interaction.customId === 'study:style' && THEMES[selected]) {
      room.style = selected;
    }

    touch();
    await flush();
    await interaction.update(await buildTimerPanel(room));
    return;
  }

  if (interaction.isButton()) {
    const settings = await getGuild(interaction.guildId);
    const room = getStudyRoom(settings, interaction.channelId);
    const key = timerKey(interaction.guildId, interaction.channelId);
    const now = Date.now();

    if (interaction.customId === 'study:start') {
      if (room.timer) {
        await interaction.reply({
          content: '⚠️ توجد جلسة نشطة بالفعل في هذه القناة.',
          ephemeral: true
        });
        return;
      }

      const focusMs = room.focusMinutes * 60_000;
      room.timer = {
        id: randomBytes(3).toString('hex'),
        phase: 'focus',
        focusMinutes: room.focusMinutes,
        breakMinutes: room.breakMinutes,
        startedAt: now,
        endsAt: now + focusMs,
        remainingMs: focusMs,
        paused: false,
        pausedAt: null,
        participants: {
          [interaction.user.id]: {
            joinedAt: now,
            activeSince: now,
            accumulatedMs: 0,
            countedSession: false
          }
        }
      };

      touch();
      await flush();

      await interaction.update(await buildTimerPanel(room));
      startRefresh(interaction.client, interaction.guildId, interaction.channelId);
      await scheduleTimerEnd(
        interaction.client,
        interaction.guildId,
        interaction.channelId,
        focusMs
      );
      return;
    }

    if (!room.timer) {
      await interaction.reply({
        content: '⚠️ لا توجد جلسة نشطة حاليًا.',
        ephemeral: true
      });
      return;
    }

    if (interaction.customId === 'study:join') {
      room.timer.participants ??= {};
      const existing = room.timer.participants[interaction.user.id];

      if (!existing) {
        room.timer.participants[interaction.user.id] = {
          joinedAt: now,
          activeSince: room.timer.paused ? null : now,
          accumulatedMs: 0,
          countedSession: false
        };
        touch();
        await flush();

        await interaction.update(await buildTimerPanel(room));
        await interaction.followUp({
          content: '✅ انضممت إلى جلسة المذاكرة.',
          ephemeral: true
        });
      } else {
        await interaction.reply({
          content: 'ℹ️ أنت منضم بالفعل إلى هذه الجلسة.',
          ephemeral: true
        });
      }
      return;
    }

    if (interaction.customId === 'study:pause') {
      if (!room.timer.paused) {
        awardParticipantTime(settings, room.timer, now);
        room.timer.paused = true;
        room.timer.pausedAt = now;
        room.timer.remainingMs = Math.max(0, room.timer.endsAt - now);

        const timeout = runningTimers.get(key);
        if (timeout) clearTimeout(timeout);
        runningTimers.delete(key);
        stopRefresh(key);
      } else {
        const remaining = Math.max(1000, room.timer.remainingMs ?? 1000);
        room.timer.paused = false;
        room.timer.pausedAt = null;
        room.timer.endsAt = now + remaining;

        for (const session of Object.values(room.timer.participants ?? {})) {
          session.activeSince = now;
        }

        startRefresh(
          interaction.client,
          interaction.guildId,
          interaction.channelId
        );
        await scheduleTimerEnd(
          interaction.client,
          interaction.guildId,
          interaction.channelId,
          remaining
        );
      }

      touch();
      await flush();
      await interaction.update(await buildTimerPanel(room));
      return;
    }

    if (interaction.customId === 'study:stop') {
      finalizeStudySession(settings, room.timer, now);
      room.timer = null;

      const timeout = runningTimers.get(key);
      if (timeout) clearTimeout(timeout);
      runningTimers.delete(key);
      stopRefresh(key);

      touch();
      await flush();
      await interaction.update(await buildTimerPanel(room));
    }
  }
}
export const handleCommand = handleInteraction;
