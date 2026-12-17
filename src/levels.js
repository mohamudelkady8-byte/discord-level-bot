import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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

// كل كام ثانية صورة التايمر تتحدث (قللها لو عاوز أدق، بس ماتنزلش عن 10 ثواني)
const TIMER_REFRESH_MS = 20_000;

// أشكال الخلفية اللي يقدر العضو يختار منها
const THEMES = {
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

// ترتيب العضو في السيرفر + إجمالي الأعضاء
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
    style: 'night',
    panelMessageId: null,
    timer: null
  };

  room.focusMinutes ??= 25;
  room.breakMinutes ??= 5;
  room.style ??= 'night';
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

// ---------------------------------------------------------------------
// كارت البروفايل
// ---------------------------------------------------------------------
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

// ---------------------------------------------------------------------
// صورة التايمر (سماء ليلية + ساعة كبيرة + شريط تقدم + قبعة تخرج)
// ---------------------------------------------------------------------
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

// ---------------------------------------------------------------------
// لوحة التايمر
// ---------------------------------------------------------------------
async function buildTimerPanel(room) {
  const timer = room.timer;
  const theme = THEMES[room.style] ?? THEMES.night;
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
      `${statusLine}\n` +
      `🆔 **Timer ID:** \`${timer.id ?? '-'}\``
    );

    embed.setFooter({
      text: `${phaseName} • المشاركون: ${participantCount}`
    });
  } else {
    embed.setDescription(
      'اختار مدة التركيز ومدة الراحة وشكل التايمر، وبعدها ابدأ الجلسة.\n' +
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
        name: 'الشكل',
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
          .setPlaceholder('اختار شكل التايمر')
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
          .setCustomId('study:pause')
          .setLabel(timer.paused ? 'استئناف' : 'إيقاف مؤقت')
          .setEmoji(timer.paused ? '▶️' : '⏸️')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId('study:stop')
          .setLabel('إنهاء')
          .setEmoji('⏹️')
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId('study:join')
          .setLabel('انضم')
          .setEmoji('🙋')
          .setStyle(ButtonStyle.Success)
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

// بيبعت لوحة تايمر جديدة في آخر الشات (ويمسح القديمة لو موجودة)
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
  const panel = await message.channel.send(pa--
// صورة التايمر (سماء ليلية + ساعة كبيرة + شريط تقدم + قبعة تخرج)
// ---------------------------------------------------------------------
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

  // نجوم
  if (theme.stars) {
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
  if (theme.moon) {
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
  if (theme.petals) {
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

// ---------------------------------------------------------------------
// لوحة التايمر
// ---------------------------------------------------------------------
async function buildTimerPanel(room) {
  const timer = room.timer;
  const theme = THEMES[room.style] ?? THEMES.night;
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
      'اختار مدة التركيز ومدة الراحة وشكل التايمر، وبعدها ابدأ الجلسة.\n' +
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
        name: 'الشكل',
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
          .setPlaceholder('اختار شكل التايمر')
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

// بيبعت لوحة تايمر جديدة في آخر الشات (ويمسح القديمة لو موجودة)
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

// ---------------------------------------------------------------------
// تحديث صورة التايمر كل فترة
// ---------------------------------------------------------------------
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

      const panel = channel
        ? await channel.messages.fetch(room.panelMessageId).catch(() => null)
        : null;

      if (panel) await panel.edit(await buildTimerPanel(room));
    } catch (err) {
      console.error('[level-bot] refresh error:', err);
    }
  }, TIMER_REFRESH_MS);

  refreshers.set(key, interval);
}

function scheduleRoomTimer(
  client,
  guildId,
  channelId,
  startedAt,
  endsAt,
  phase
) {
  const key = timerKey(guildId, channelId);
  const oldTimer = runningTimers.get(key);

  if (oldTimer) clearTimeout(oldTimer);

  const delay = Math.max(0, endsAt - Date.now());

  const timeout = setTimeout(() => {
    if (runningTimers.get(key) !== timeout) return;

    runningTimers.delete(key);

    handleTimerEnd(
      client,
      guildId,
      channelId,
      startedAt,
      phase
    ).catch((err) => {
      console.error('[level-bot] timer error:', err);
    });
  }, delay);

  runningTimers.set(key, timeout);
}

function creditCurrentPhase(timer, endTime) {
  timer.creditedMs ??= {};

  const safeEnd = Math.min(endTime, timer.endsAt);

  for (const [userId, joinedAt] of Object.entries(
    timer.participants ?? {}
  )) {
    const earnedMs = Math.max(0, safeEnd - joinedAt);

    timer.creditedMs[userId] =
      (timer.creditedMs[userId] ?? 0) + earnedMs;
  }
}

async function finishRoomTimer(
  client,
  guildId,
  channelId,
  expectedStartedAt,
  reason
) {
  const settings = await getGuild(guildId);
  const room = getStudyRoom(settings, channelId);
  const timer = room.timer;

  if (!timer || timer.startedAt !== expectedStartedAt) return;

  const key = timerKey(guildId, channelId);
  const timeout = runningTimers.get(key);

  if (timeout) clearTimeout(timeout);
  runningTimers.delete(key);
  stopRefresh(key);

  // لو كان متوقف مؤقتًا، الوقت اتحسب بالفعل وقت الإيقاف
  if (!timer.paused) {
    const endTime = reason === 'finished'
      ? timer.endsAt
      : Math.min(Date.now(), timer.endsAt);

    creditCurrentPhase(timer, endTime);
  }

  for (const [userId, earnedMs] of Object.entries(
    timer.creditedMs ?? {}
  )) {
    if (earnedMs <= 0) continue;

    const member = getMember(settings, userId);

    member.studyMs = (member.studyMs ?? 0) + earnedMs;

    if (earnedMs >= 60_000) {
      member.studySessions = (member.studySessions ?? 0) + 1;
    }
  }

  room.timer = null;

  touch();
  await flush();

  const channel = await client.channels
    .fetch(channelId)
    .catch(() => null);

  if (!channel) return;

  const panel = room.panelMessageId
    ? await channel.messages
        .fetch(room.panelMessageId)
        .catch(() => null)
    : null;

  if (panel) {
    await panel.edit(await buildTimerPanel(room)).catch(() => {});
  }

  if (reason === 'finished') {
    await channel.send(
      '✅ انتهت الجلسة! تم حفظ وقت المذاكرة للمشاركين.'
    ).catch(() => {});
  } else {
    await channel.send(
      '⏹️ تم إنهاء الجلسة وحفظ وقت المشاركين.'
    ).catch(() => {});
  }
}

async function handleTimerEnd(
  client,
  guildId,
  channelId,
  expectedStartedAt,
  expectedPhase
) {
  const settings = await getGuild(guildId);
  const room = getStudyRoom(settings, channelId);
  const timer = room.timer;

  if (
    !timer ||
    timer.paused ||
    timer.startedAt !== expectedStartedAt ||
    timer.phase !== expectedPhase
  ) {
    return;
  }

  if (expectedPhase === 'focus') {
    creditCurrentPhase(timer, timer.endsAt);

    const breakStartedAt = timer.endsAt;

    timer.phase = 'break';
    timer.participants = {};

    for (const userId of Object.keys(timer.creditedMs ?? {})) {
      timer.participants[userId] = breakStartedAt;
    }

    timer.endsAt = breakStartedAt + timer.breakMinutes * 60_000;

    touch();
    await flush();

    const channel = await client.channels
      .fetch(channelId)
      .catch(() => null);

    if (channel) {
      const panel = room.panelMessageId
        ? await channel.messages
            .fetch(room.panelMessageId)
            .catch(() => null)
        : null;

      if (panel) {
        await panel.edit(await buildTimerPanel(room)).catch(() => {});
      }

      await channel.send(
        `☕ انتهى وقت التركيز! بدأت الراحة لمدة **${timer.breakMinutes} دقيقة**.`
      ).catch(() => {});
    }

    scheduleRoomTimer(
      client,
      guildId,
      channelId,
      expectedStartedAt,
      timer.endsAt,
      'break'
    );

    return;
  }

  if (expectedPhase === 'break') {
    await finishRoomTimer(
      client,
      guildId,
      channelId,
      expectedStartedAt,
      'finished'
    );
  }
}

export async function resumeTimers(client) {
  for (const guild of client.guilds.cache.values()) {
    const settings = await getGuild(guild.id);

    settings.studyRooms ??= {};

    for (const [channelId, room] of Object.entries(
      settings.studyRooms
    )) {
      if (!room.timer) continue;

      const timer = room.timer;

      timer.phase ??= 'focus';
      timer.participants ??= {};
      timer.creditedMs ??= {};
      timer.id ??= randomBytes(12).toString('hex');

      // متوقف مؤقتًا: مفيش مؤقت يتشغل لحد ما حد يضغط استئناف
      if (timer.paused) continue;

      if (timer.endsAt <= Date.now()) {
        await handleTimerEnd(
          client,
          guild.id,
          channelId,
          timer.startedAt,
          timer.phase
        );
      } else {
        scheduleRoomTimer(
          client,
          guild.id,
          channelId,
          timer.startedAt,
          timer.endsAt,
          timer.phase
        );

        startRefresh(client, guild.id, channelId);
      }
    }
  }
}

export async function onMessage(message) {
  if (!message.guild || message.author.bot) return;

  const content = message.content.trim();
  const settings = await getGuild(message.guild.id);

  // بروف  →  بروفايلك   |   بروف @فلان  →  بروفايل عضو تاني
  if (content === 'بروف' || (content.startsWith('بروف ') && message.mentions.users.size > 0)) {
    const mentioned = content === 'بروف' ? null : message.mentions.users.first();
    const targetUser = mentioned ?? message.author;
    const targetMember = mentioned
      ? message.mentions.members?.get(mentioned.id) ?? null
      : message.member;

    const payload = await buildProfile(settings, targetUser, targetMember);

    await message.reply(payload);
    return;
  }

  if (content === 'تايمر') {
    await showTimerPanel(message);
    return;
  }

  settings.ignored ??= [];

  if (settings.ignored.includes(message.channelId)) return;

  const member = getMember(settings, message.author.id);
  const now = Date.now();

  member.messages++;

  if (now - member.last < COOLDOWN_MS) {
    touch();
    return;
  }

  const before = levelOf(member.xp).level;

  member.xp += 15 + Math.floor(Math.random() * 11);
  member.last = now;

  touch();

  const after = levelOf(member.xp).level;

  if (after > before) {
    const channel =
      (settings.channelId &&
        message.guild.channels.cache.get(settings.channelId)) ||
      message.channel;

    await channel.send({
      content: `<@${message.author.id}> reached level **${after}**.`
    }).catch(() => {});
  }
}

function canControlTimer(interaction, timer) {
  return (
    timer.startedBy === interaction.user.id ||
    Boolean(
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
    )
  );
}

export async function handleInteraction(interaction) {
  if (!interaction.guildId || !interaction.channelId) return;

  const customId = interaction.customId;

  if (!customId || !customId.startsWith('study:')) return;

  const settings = await getGuild(interaction.guildId);
  const room = getStudyRoom(settings, interaction.channelId);

  // تغيير الشكل
  if (customId === 'study:style') {
    const value = interaction.values[0];

    if (!THEMES[value]) {
      await interaction.reply({
        content: 'الشكل المختار غير صحيح.',
        ephemeral: true
      });
      return;
    }

    room.style = value;

    touch();
    await flush();

    await interaction.update(await buildTimerPanel(room));
    return;
  }

  if (
    customId === 'study:focus' ||
    customId === 'study:break'
  ) {
    if (room.timer) {
      await interaction.reply({
        content: 'مينفعش تغير الإعدادات أثناء تشغيل التايمر.',
        ephemeral: true
      });
      return;
    }

    const value = Number(interaction.values[0]);
    const allowedValues = customId === 'study:focus'
      ? FOCUS_OPTIONS
      : BREAK_OPTIONS;

    if (!allowedValues.includes(value)) {
      await interaction.reply({
        content: 'المدة المختارة غير صحيحة.',
        ephemeral: true
      });
      return;
    }

    if (customId === 'study:focus') {
      room.focusMinutes = value;
    } else {
      room.breakMinutes = value;
    }

    touch();
    await flush();

    await interaction.update(await buildTimerPanel(room));
    return;
  }

  if (customId === 'study:start') {
    if (room.timer) {
      await interaction.reply({
        content: 'فيه تايمر شغال بالفعل في الروم.',
        ephemeral: true
      });
      return;
    }

    const now = Date.now();

    room.timer = {
      id: randomBytes(12).toString('hex'),
      startedAt: now,
      endsAt: now + room.focusMinutes * 60_000,
      focusMinutes: room.focusMinutes,
      breakMinutes: room.breakMinutes,
      startedBy: interaction.user.id,
      phase: 'focus',
      paused: false,
      participants: {
        [interaction.user.id]: now
      },
      creditedMs: {}
    };

    touch();
    await flush();

    scheduleRoomTimer(
      interaction.client,
      interaction.guildId,
      interaction.channelId,
      now,
      room.timer.endsAt,
      'focus'
    );

    startRefresh(
      interaction.client,
      interaction.guildId,
      interaction.channelId
    );

    await interaction.update(await buildTimerPanel(room));

    await interaction.followUp({
      content:
        '✅ بدأت الجلسة بنجاح.\n' +
        `🆔 معرّف التايمر (Timer ID): \`${room.timer.id}\`\n` +
        'الوقت بيتحسب حسب وقت المذاكرة الفعلي، والجلسة محفوظة تلقائيًا.',
      ephemeral: true
    }).catch(() => {});

    return;
  }

  if (customId === 'study:join') {
    if (!room.timer) {
      await interaction.reply({
        content: 'مفيش تايمر شغال حاليًا.',
        ephemeral: true
      });
      return;
    }

    room.timer.participants ??= {};

    if (
      Object.prototype.hasOwnProperty.call(
        room.timer.participants,
        interaction.user.id
      )
    ) {
      await interaction.reply({
        content: 'أنت بالفعل منضم للجلسة.',
        ephemeral: true
      });
      return;
    }

    room.timer.participants[interaction.user.id] = Date.now();

    touch();
    await flush();

    await interaction.update(await buildTimerPanel(room));
    return;
  }

  // إيقاف مؤقت / استئناف
  if (customId === 'study:pause') {
    const timer = room.timer;

    if (!timer) {
      await interaction.reply({
        content: 'مفيش تايمر شغال حاليًا.',
        ephemeral: true
      });
      return;
    }

    if (!canControlTimer(interaction, timer)) {
      await interaction.reply({
        content: 'الإيقاف المؤقت متاح للشخص اللي بدأ التايمر أو للمشرفين فقط.',
        ephemeral: true
      });
      return;
    }

    const key = timerKey(interaction.guildId, interaction.channelId);
    const now = Date.now();

    if (!timer.paused) {
      creditCurrentPhase(timer, now);

      timer.remainingMs = Math.max(0, timer.endsAt - now);
      timer.paused = true;

      const timeout = runningTimers.get(key);

      if (timeout) clearTimeout(timeout);
      runningTimers.delete(key);
    } else {
      timer.paused = false;
      timer.endsAt = now + (timer.remainingMs ?? 0);
      delete timer.remainingMs;

      for (const userId of Object.keys(timer.participants ?? {})) {
        timer.participants[userId] = now;
      }

      scheduleRoomTimer(
        interaction.client,
        interaction.guildId,
        interaction.channelId,
        timer.startedAt,
        timer.endsAt,
        timer.phase
      );
    }

    touch();
    await flush();

    await interaction.update(await buildTimerPanel(room));
    return;
  }

  if (customId === 'study:stop') {
    if (!room.timer) {
      await interaction.reply({
        content: 'مفيش تايمر شغال حاليًا.',
        ephemeral: true
      });
      return;
    }

    if (!canControlTimer(interaction, room.timer)) {
      await interaction.reply({
        content: 'إنهاء التايمر متاح للشخص اللي بدأه أو للمشرفين فقط.',
        ephemeral: true
      });
      return;
    }

    const startedAt = room.timer.startedAt;

    await interaction.deferUpdate();

    await finishRoomTimer(
      interaction.client,
      interaction.guildId,
      interaction.channelId,
      startedAt,
      'stopped'
    );
  }
}

export async function handleCommand(interaction) {
  const settings = await getGuild(interaction.guildId);

  settings.ignored ??= [];

  if (interaction.commandName === 'rank') {
    const user = interaction.options.getUser('user') ?? interaction.user;
    const guildMember = await interaction.guild.members
      .fetch(user.id)
      .catch(() => null);

    await interaction.deferReply();

    const payload = await buildProfile(settings, user, guildMember);

    await interaction.editReply(payload);
    return;
  }

  if (interaction.commandName === 'leaderboard') {
    const top = Object.entries(settings.members ?? {})
      .sort((a, b) => (b[1].xp ?? 0) - (a[1].xp ?? 0))
      .slice(0, 10);

    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setTitle(`Top members of ${interaction.guild.name}`)
          .setColor(0xfee75c)
          .setDescription(
            top.length
              ? top.map(([id, m], i) =>
                  `**${i + 1}.** <@${id}>, level ${levelOf(m.xp).level} (${m.xp} XP)`
                ).join('\n')
              : 'Nobody has chatted yet.'
          )
      ]
    });

    return;
  }

  const sub = interaction.options.getSubcommand();

  if (sub === 'channel') {
    const channel = interaction.options.getChannel('channel');

    settings.channelId = channel ? channel.id : null;

    touch();
    await flush();

    await interaction.reply({
      content: channel
        ? `Level-ups are announced in <#${channel.id}>.`
        : 'Level-ups are announced where the message was.',
      ephemeral: true
    });
  } else if (sub === 'ignore' || sub === 'unignore') {
    const channel = interaction.options.getChannel('channel');

    settings.ignored = settings.ignored.filter(
      (id) => id !== channel.id
    );

    if (sub === 'ignore') {
      settings.ignored.push(channel.id);
    }

    touch();
    await flush();

    await interaction.reply({
      content: sub === 'ignore'
        ? `<#${channel.id}> gives no experience.`
        : `<#${channel.id}> gives experience again.`,
      ephemeral: true
    });
  } else if (sub === 'reset') {
    const user = interaction.options.getUser('user');

    delete settings.members[user.id];

    touch();
    await flush();

    await interaction.reply({
      content: `${user.username} starts over at level 0.`,
      ephemeral: true
    });
  }
}

  
