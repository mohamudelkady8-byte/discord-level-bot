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

// أشكال التايمر اللي يقدر العضو يختار منها
const TIMER_STYLES = {
  classic: {
    label: 'كلاسيك',
    emoji: '🎯',
    title: '🎯 Focus & Play | جلسة المذاكرة',
    colors: { idle: 0x5865f2, focus: 0xf1c40f, break: 0x57f287 },
    compact: false
  },
  tomato: {
    label: 'بومودورو',
    emoji: '🍅',
    title: '🍅 بومودورو | Focus & Play',
    colors: { idle: 0xe74c3c, focus: 0xe74c3c, break: 0x2ecc71 },
    compact: false
  },
  night: {
    label: 'ليلي',
    emoji: '🌙',
    title: '🌙 جلسة مذاكرة ليلية',
    colors: { idle: 0x2b2d7c, focus: 0x4b3fa0, break: 0x1f6f8b },
    compact: false
  },
  minimal: {
    label: 'بسيط',
    emoji: '⏱️',
    title: '⏱️ تايمر',
    colors: { idle: 0x2b2d31, focus: 0x2b2d31, break: 0x2b2d31 },
    compact: true
  }
};

const runningTimers = new Map();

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
    style: 'classic',
    panelMessageId: null,
    timer: null
  };

  room.focusMinutes ??= 25;
  room.breakMinutes ??= 5;
  room.style ??= 'classic';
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

function roundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.closePath();
}

// displayName = اسم العضو في السيرفر، avatarURL = صورته (صورة السيرفر لو موجودة)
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

  // الصورة الشخصية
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

  // الاسم + اللفل
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 42px sans-serif';
  ctx.fillText(String(displayName).slice(0, 20), 300, 175);

  ctx.fillStyle = '#aab8ff';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(`LEVEL ${level}`, 302, 220);

  // الرانك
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

  // الإحصائيات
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

  // شريط التقدم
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

// يبني كارت البروفايل لعضو معين (بيجيب اسمه وصورته من السيرفر)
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

function buildTimerPanel(room) {
  const timer = room.timer;
  const style = TIMER_STYLES[room.style] ?? TIMER_STYLES.classic;

  const phaseKey = !timer ? 'idle' : timer.phase === 'break' ? 'break' : 'focus';

  const embed = new EmbedBuilder()
    .setColor(style.colors[phaseKey])
    .setTitle(style.title);

  if (timer) {
    const participantCount = Object.keys(timer.participants ?? {}).length;
    const endTs = Math.floor(timer.endsAt / 1000);
    const phaseName = timer.phase === 'break' ? '☕ وقت الراحة' : '📚 وقت التركيز';

    if (style.compact) {
      embed.setDescription(
        `${phaseName} • ينتهي <t:${endTs}:R> • 👥 ${participantCount}`
      );
    } else {
      embed.setDescription(
        `**المرحلة:** ${phaseName}\n` +
        `**ينتهي في:** <t:${endTs}:R> (<t:${endTs}:t>)\n` +
        `**المشاركون:** ${participantCount}\n\n` +
        'استمتعوا بالجلسة!'
      );
    }
  } else if (style.compact) {
    embed.setDescription('اختار المدة وابدأ الجلسة.');
  } else {
    embed.setDescription(
      'اختار مدة التركيز ومدة الراحة وشكل التايمر، وبعدها ابدأ الجلسة.\n' +
      'أي عضو يقدر ينضم للجلسة ويُحسب له الوقت من لحظة انضمامه.'
    );
  }

  if (!style.compact) {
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
        value: `${style.emoji} ${style.label}`,
        inline: true
      }
    );
  } else {
    embed.setFooter({
      text: `تركيز ${room.focusMinutes}د • راحة ${room.breakMinutes}د`
    });
  }

  const focusMenu = new StringSelectMenuBuilder()
    .setCustomId('study:focus')
    .setPlaceholder('اختار مدة التركيز')
    .setDisabled(Boolean(timer))
    .addOptions(
      FOCUS_OPTIONS.map((n) => ({
        label: `${n} دقيقة`,
        value: String(n),
        default: room.focusMinutes === n
      }))
    );

  const breakMenu = new StringSelectMenuBuilder()
    .setCustomId('study:break')
    .setPlaceholder('اختار مدة الراحة')
    .setDisabled(Boolean(timer))
    .addOptions(
      BREAK_OPTIONS.map((n) => ({
        label: `${n} دقيقة`,
        value: String(n),
        default: room.breakMinutes === n
      }))
    );

  const styleMenu = new StringSelectMenuBuilder()
    .setCustomId('study:style')
    .setPlaceholder('اختار شكل التايمر')
    .addOptions(
      Object.entries(TIMER_STYLES).map(([key, s]) => ({
        label: s.label,
        value: key,
        emoji: s.emoji,
        default: room.style === key
      }))
    );

  const focusRow = new ActionRowBuilder().addComponents(focusMenu);
  const breakRow = new ActionRowBuilder().addComponents(breakMenu);
  const styleRow = new ActionRowBuilder().addComponents(styleMenu);
  const buttons = new ActionRowBuilder();

  if (timer) {
    buttons.addComponents(
      new ButtonBuilder()
        .setCustomId('study:join')
        .setLabel('انضم للجلسة')
        .setEmoji('🙋')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId('study:stop')
        .setLabel('إيقاف الجلسة')
        .setEmoji('⏹️')
        .setStyle(ButtonStyle.Danger)
    );
  } else {
    buttons.addComponents(
      new ButtonBuilder()
        .setCustomId('study:start')
        .setLabel('ابدأ الجلسة')
        .setEmoji('▶️')
        .setStyle(ButtonStyle.Success)
    );
  }

  return {
    embeds: [embed],
    components: [focusRow, breakRow, styleRow, buttons]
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
const panel = await message.channel.send(buildTimerPanel(room));

  room.panelMessageId = panel.id;
  touch();
  await flush();
}

function timerKey(guildId, channelId) {
  return `${guildId}:${channelId}`;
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

  const endTime = reason === 'finished'
    ? timer.endsAt
    : Math.min(Date.now(), timer.endsAt);

  creditCurrentPhase(timer, endTime);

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
    await panel.edit(buildTimerPanel(room)).catch(() => {});
  }

  if (reason === 'finished') {
    await channel.send(
      '✅ انتهت الجلسة! تم حفظ وقت المذاكرة للمشاركين.'
    ).catch(() => {});
  } else {
    await channel.send(
      '⏹️ تم إيقاف الجلسة وحفظ وقت المشاركين.'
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
        await panel.edit(buildTimerPanel(room)).catch(() => {});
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

export async function handleInteraction(interaction) {
  if (!interaction.guildId || !interaction.channelId) return;

  const customId = interaction.customId;

  if (!customId || !customId.startsWith('study:')) return;

  const settings = await getGuild(interaction.guildId);
  const room = getStudyRoom(settings, interaction.channelId);

  // تغيير شكل التايمر (متاح حتى أثناء الجلسة)
  if (customId === 'study:style') {
    const value = interaction.values[0];

    if (!TIMER_STYLES[value]) {
      await interaction.reply({
        content: 'الشكل المختار غير صحيح.',
        ephemeral: true
      });
      return;
    }

    room.style = value;

    touch();
    await flush();

    await interaction.update(buildTimerPanel(room));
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

    await interaction.update(buildTimerPanel(room));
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
      startedAt: now,
      endsAt: now + room.focusMinutes * 60_000,
      focusMinutes: room.focusMinutes,
      breakMinutes: room.breakMinutes,
      startedBy: interaction.user.id,
      phase: 'focus',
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

    await interaction.update(buildTimerPanel(room));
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

    await interaction.update(buildTimerPanel(room));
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

    const isStarter = room.timer.startedBy === interaction.user.id;
    const isAdmin = interaction.memberPermissions?.has(
      PermissionFlagsBits.ManageGuild
    );

    if (!isStarter && !isAdmin) {
      await interaction.reply({
        content: 'إيقاف التايمر متاح للشخص اللي بدأه أو للمشرفين فقط.',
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
