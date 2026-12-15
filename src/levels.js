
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
    .addUserOption((o) =>
      o.setName('user').setDescription('Whose')
    ),

  new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('The top members'),

  new SlashCommandBuilder()
    .setName('levels')
    .setDescription('Level settings')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) =>
      s.setName('channel')
        .setDescription('Where level-ups are announced')
        .addChannelOption((o) =>
          o.setName('channel')
            .setDescription('Announcement channel')
            .addChannelTypes(ChannelType.GuildText)
        )
    )
    .addSubcommand((s) =>
      s.setName('ignore')
        .setDescription('A channel that gives no experience')
        .addChannelOption((o) =>
          o.setName('channel')
            .setDescription('The channel')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
    )
    .addSubcommand((s) =>
      s.setName('unignore')
        .setDescription('A channel gives experience again')
        .addChannelOption((o) =>
          o.setName('channel')
            .setDescription('The channel')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
    )
    .addSubcommand((s) =>
      s.setName('reset')
        .setDescription('Reset a member to zero')
        .addUserOption((o) =>
          o.setName('user')
            .setDescription('Whose')
            .setRequired(true)
        )
    )
].map((c) => c.toJSON());

const COOLDOWN_MS = 60_000;
const runningTimers = new Map();

export const xpForLevel = (level) =>
  5 * level * level + 50 * level + 100;

export function levelOf(totalXp) {
  let level = 0;
  let rest = totalXp;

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

  const member = settings.members[userId] ??= {
    xp: 0,
    last: 0,
    messages: 0,
    studyMs: 0,
    studySessions: 0
  };

  member.studyMs ??= 0;
  member.studySessions ??= 0;
  member.messages ??= 0;

  return member;
}

function getStudyRoom(settings, channelId) {
  settings.studyRooms ??= {};

  return settings.studyRooms[channelId] ??= {
    focusMinutes: 25,
    breakMinutes: 5,
    panelMessageId: null,
    timer: null
  };
}

function formatStudyTime(ms = 0) {
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) return `${minutes} دقيقة`;
  if (minutes === 0) return `${hours} ساعة`;
  return `${hours} ساعة و${minutes} دقيقة`;
}

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

async function createRankCard(user, member, level, rank, into, needed) {
  const canvas = createCanvas(1000, 360);
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 1000, 360);
  bg.addColorStop(0, '#101a38');
  bg.addColorStop(0.5, '#25235a');
  bg.addColorStop(1, '#10172d');

  ctx.fillStyle = bg;
  roundedRect(ctx, 0, 0, 1000, 360, 30);
  ctx.fill();

  ctx.strokeStyle = '#6478e8';
  ctx.lineWidth = 3;
  roundedRect(ctx, 3, 3, 994, 354, 27);
  ctx.stroke();

  ctx.fillStyle = '#aab8ff';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('MEMBER PROFILE', 55, 55);

  try {
    const avatar = await loadImage(
      user.displayAvatarURL({ extension: 'png', size: 256 })
    );

    ctx.save();
    ctx.beginPath();
    ctx.arc(145, 165, 78, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(avatar, 67, 87, 156, 156);
    ctx.restore();

    ctx.strokeStyle = '#8295ff';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(145, 165, 81, 0, Math.PI * 2);
    ctx.stroke();
  } catch {
    ctx.fillStyle = '#596baf';
    ctx.beginPath();
    ctx.arc(145, 165, 78, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 38px sans-serif';
  ctx.fillText(user.username.slice(0, 22), 265, 145);

  ctx.fillStyle = '#aab8ff';
  ctx.font = 'bold 27px sans-serif';
  ctx.fillText(`LEVEL ${level}`, 265, 195);

  ctx.fillStyle = '#30396c';
  roundedRect(ctx, 790, 85, 155, 105, 20);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = 'bold 42px sans-serif';
  ctx.fillText(`#${rank || '-'}`, 867, 135);

  ctx.font = 'bold 20px sans-serif';
  ctx.fillStyle = '#b7c4ff';
  ctx.fillText('RANK', 867, 165);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#b7c4ff';
  ctx.font = 'bold 19px sans-serif';
  ctx.fillText('TOTAL XP', 65, 270);
  ctx.fillText('MESSAGES', 350, 270);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(String(member.xp ?? 0), 65, 310);
  ctx.fillText(String(member.messages ?? 0), 350, 310);

  const progress = Math.max(0, Math.min(1, into / needed));

  ctx.fillStyle = '#b7c4ff';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('PROGRESS TO NEXT LEVEL', 650, 250);

  ctx.fillStyle = '#303b69';
  roundedRect(ctx, 650, 270, 285, 18, 9);
  ctx.fill();

  if (progress > 0) {
    const bar = ctx.createLinearGradient(650, 0, 935, 0);
    bar.addColorStop(0, '#6e8cff');
    bar.addColorStop(1, '#bd83ff');

    ctx.fillStyle = bar;
    roundedRect(ctx, 650, 270, Math.max(18, 285 * progress), 18, 9);
    ctx.fill();
  }

  ctx.fillStyle = '#ffffff';
  ctx.font = '16px sans-serif';
  ctx.fillText(`${into} / ${needed} XP`, 650, 320);

  return new AttachmentBuilder(
    await canvas.encode('png'),
    { name: 'rank-card.png' }
  );
}

function buildTimerPanel(room) {
  const timer = room.timer;

  const embed = new EmbedBuilder()
    .setColor(
      !timer ? 0x5865f2 :
      timer.phase === 'break' ? 0x57b8f2 : 0x57f287
    )
    .setTitle('📚 تايمر المذاكرة الجماعي');

  if (timer) {
    const participantCount =
      Object.keys(timer.participants ?? {}).length;

    const phaseName =
      timer.phase === 'break' ? '☕ وقت الراحة' : '📖 وقت التركيز';

    embed.setDescription(
      `**الحالة:** ${phaseName}\n` +
      `**ينتهي:** <t:${Math.floor(timer.endsAt / 1000)}:R>\n` +
      `**المشاركون:** ${participantCount} عضو\n\n` +
      'انضم للجلسة عشان يتحسب وقتك.'
    );

    embed.addFields(
      {
        name: 'مدة التركيز',
        value: `${timer.focusMinutes} دقيقة`,
        inline: true
      },
      {
        name: 'مدة الراحة',
        value: `${timer.breakMinutes} دقيقة`,
        inline: true
      }
    );
  } else {
    embed.setDescription(
      'اختار مدة التركيز ومدة الراحة، وبعدها اضغط ابدأ.\n' +
      'التايمر واحد فقط في الروم، وكل عضو ينضم يتحسب له وقته.'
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
      }
    );
  }

  const focusMenu = new StringSelectMenuBuilder()
    .setCustomId('study:focus')
    .setPlaceholder('اختار مدة التركيز')
    .setDisabled(Boolean(timer))
    .addOptions(
      [15, 25, 30, 45, 60, 90, 120].map((n) => ({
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
      [5, 10, 15, 20, 30].map((n) => ({
        label: `${n} دقيقة`,
        value: String(n),
        default: room.breakMinutes === n
      }))
    );

  const settingsRow = new ActionRowBuilder()
    .addComponents(focusMenu);

  const breakRow = new ActionRowBuilder()
    .addComponents(breakMenu);

  const buttons = new ActionRowBuilder();

  if (timer) {
    buttons.addComponents(
      new ButtonBuilder()
        .setCustomId('study:join')
        .setLabel('انضم للجلسة')
        .setStyle(ButtonStyle.Success),

      new ButtonBuilder()
        .setCustomId('study:stop')
        .setLabel('إيقاف التايمر')
        .setStyle(ButtonStyle.Danger)
    );
  } else {
    buttons.addComponents(
      new ButtonBuilder()
        .setCustomId('study:start')
        .setLabel('ابدأ التايمر')
        .setStyle(ButtonStyle.Success)
    );
  }

  return {
    embeds: [embed],
    components: [settingsRow, breakRow, buttons]
  };
}

async function showTimerPanel(message) {
  const settings = await getGuild(message.guild.id);
  const room = getStudyRoom(settings, message.channelId);

  let panel = null;

  if (room.panelMessageId) {
    panel = await message.channel.messages
      .fetch(room.panelMessageId)
      .catch(() => null);
  }

  if (panel) {
    await panel.edit(buildTimerPanel(room));

    const link =
      `https://discord.com/channels/${message.guild.id}/` +
      `${message.channelId}/${panel.id}`;

    await message.reply(`لوحة التايمر موجودة بالفعل: ${link}`);
    return;
  }

  panel = await message.channel.send(buildTimerPanel(room));

  room.panelMessageId = panel.id;
  touch();
  await flush();

  await message.reply('تم إنشاء لوحة التايمر الجماعي في الروم.');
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
    runningTimers.delete(key);

    handleTimerEnd(
      client,
      guildId,
      channelId,
      startedAt,
      phase
    ).catch((err) =>
      console.error('[level-bot] timer error:', err)
    );
  }, delay);

  runningTimers.set(key, timeout);
}

function creditCurrentPhase(timer, endTime) {
  timer.creditedMs ??= {};

  for (const [userId, joinedAt] of Object.entries(
    timer.participants ?? {}
  )) {
    const earnedMs = Math.max(0, endTime - joinedAt);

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

  const channel = await client.channels.fetch(channelId).catch(() => null);

  if (channel) {
    const panel = room.panelMessageId
      ? await channel.messages.fetch(room.panelMessageId).catch(() => null)
      : null;

    if (panel) {
      await panel.edit(buildTimerPanel(room)).catch(() => {});
    }

    await channel.send(
      reason === 'finished'
        ? '✅ انتهت جلسة المذاكرة والراحة! تم حفظ وقت المشاركين.'
        : 'تم إيقاف التايمر وحفظ وقت المشاركين.'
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

  if (timer.phase === 'focus') {
    const breakStartedAt = timer.endsAt;

    creditCurrentPhase(timer, breakStartedAt);

    timer.phase = 'break';

    timer.participants = Object.fromEntries(
      Object.keys(timer.participants ?? {}).map((userId) => [
        userId,
        breakStartedAt
      ])
    );

    timer.endsAt =
      breakStartedAt + timer.breakMinutes * 60_000;

    touch();
    await flush();

    const channel = await client.channels.fetch(channelId).catch(() => null);

    if (channel) {
      const panel = room.panelMessageId
        ? await channel.messages.fetch(room.panelMessageId).catch(() => null)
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

  await finishRoomTimer(
    client,
    guildId,
    channelId,
    expectedStartedAt,
    'finished'
  );
}

export async function resumeTimers(client) {
  for (const guild of client.guilds.cache.values()) {
    const settings = await getGuild(guild.id);
    settings.studyRooms ??= {};

    for (const [channelId, room] of Object.entries(settings.studyRooms)) {
      if (!room.timer) continue;

      const timer = room.timer;

      timer.creditedMs ??= {};
      timer.participants ??= {};
      timer.phase ??= 'focus';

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

  if (content === 'بروف') {
    const member = getMember(settings, message.author.id);
    const { level, into, needed } = levelOf(member.xp);

    const sorted = Object.entries(settings.members)
      .sort((a, b) => b[1].xp - a[1].xp);

    const position = sorted.findIndex(([id]) => id === message.author.id);
    const rank = position === -1 ? 0 : position + 1;

    const card = await createRankCard(
      message.author,
      member,
      level,
      rank,
      into,
      needed
    );

    await message.reply({
      content:
        `📚 **وقت المذاكرة:** ${formatStudyTime(member.studyMs)}\n` +
        `🎯 **عدد الجلسات:** ${member.studySessions ?? 0}`,
      files: [card]
    });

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

  if (
    !customId ||
    !customId.startsWith('study:')
  ) {
    return;
  }

  const settings = await getGuild(interaction.guildId);
  const room = getStudyRoom(settings, interaction.channelId);

  if (customId === 'study:focus' || customId === 'study:break') {
    if (room.timer) {
      await interaction.reply({
        content: 'مينفعش تغير الإعدادات أثناء تشغيل التايمر.',
        ephemeral: true
      });
      return;
    }

    const value = Number(interaction.values[0]);

    const allowedValues = customId === 'study:focus'
      ? [15, 25, 30, 45, 60, 90, 120]
      : [5, 10, 15, 20, 30];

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

    const isStarter =
      room.timer.startedBy === interaction.user.id;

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
    const user =
      interaction.options.getUser('user') ?? interaction.user;

    const member = getMember(settings, user.id);
    const { level, into, needed } = levelOf(member.xp);

    const sorted = Object.entries(settings.members)
      .sort((a, b) => b[er.startedAt !== expectedStartedAt) return;

  const key = timerKey(guildId, channelId);
  const timeout = runningTimers.get(key);

  if (timeout) clearTimeout(timeout);
  runningTimers.delete(key);

  const endTime = reason === 'finished'
    ? timer.endsAt
    : Math.min(Date.now(), timer.endsAt);

  for (const [userId, joinedAt] of Object.entries(timer.participants ?? {})) {
    const earnedMs = Math.max(0, endTime - joinedAt);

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

  const channel = await client.channels.fetch(channelId).catch(() => null);

  if (channel) {
    const panel = room.panelMessageId
      ? await channel.messages.fetch(room.panelMessageId).catch(() => null)
      : null;

    if (panel) {
      await panel.edit(buildTimerPanel(room, channelId)).catch(() => {});
    }

    if (reason === 'finished') {
      await channel.send(
        `⏰ انتهى وقت التركيز! خذوا راحة لمدة **${timer.breakMinutes} دقيقة**.`
      ).catch(() => {});
    } else {
      await channel.send('تم إيقاف التايمر وحفظ وقت المشاركين.').catch(() => {});
    }
  }
}

export async function resumeTimers(client) {
  for (const guild of client.guilds.cache.values()) {
    const settings = await getGuild(guild.id);
    settings.studyRooms ??= {};

    for (const [channelId, room] of Object.entries(settings.studyRooms)) {
      if (!room.timer) continue;

      if (room.timer.endsAt <= Date.now()) {
        await finishRoomTimer(
          client,
          guild.id,
          channelId,
          room.timer.startedAt,
          'finished'
        );
      } else {
        scheduleRoomTimer(
          client,
          guild.id,
          channelId,
          room.timer.startedAt,
          room.timer.endsAt
        );
      }
    }
  }
}

export async function onMessage(message) {
  if (!message.guild || message.author.bot) return;

  const content = message.content.trim();
  const settings = await getGuild(message.guild.id);

  // Plain-text commands
  if (content === 'بروف') {
    const member = getMember(settings, message.author.id);
    const { level, into, needed } = levelOf(member.xp);

    const sorted = Object.entries(settings.members)
      .sort((a, b) => b[1].xp - a[1].xp);

    const position = sorted.findIndex(([id]) => id === message.author.id);
    const rank = position === -1 ? 0 : position + 1;

    const card = await createRankCard(
      message.author,
      member,
      level,
      rank,
      into,
      needed
    );

    await message.reply({
      content:
        `📚 **وقت المذاكرة:** ${formatStudyTime(member.studyMs)}\n` +
        `🎯 **عدد الجلسات:** ${member.studySessions ?? 0}`,
      files: [card]
    });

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

  const settings = await getGuild(interaction.guildId);
  const room = getStudyRoom(settings, interaction.channelId);
  const customId = interaction.customId;

  if (customId === 'study:focus' || customId === 'study:break') {
    if (room.timer) {
      await interaction.reply({
        content: 'مينفعش تغير الإعدادات أثناء تشغيل التايمر.',
        ephemeral: true
      });
      return;
    }

    const value = Number(interaction.values[0]);

    if (customId === 'study:focus') {
      room.focusMinutes = value;
    } else {
      room.breakMinutes = value;
    }

    touch();
    await flush();
    await interaction.update(buildTimerPanel(room, interaction.channelId));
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
      }
    };

    touch();
    await flush();

    scheduleRoomTimer(
      interaction.client,
      interaction.guildId,
      interaction.channelId,
      now,
      room.timer.endsAt
    );

    await interaction.update(buildTimerPanel(room, interaction.channelId));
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

    if (room.timer.participants[interaction.user.id]) {
      await interaction.reply({
        content: 'أنت بالفعل منضم للجلسة.',
        ephemeral: true
      });
      return;
    }

    room.timer.participants[interaction.user.id] = Date.now();

    touch();
    await flush();

    await interaction.update(buildTimerPanel(room, interaction.channelId));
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
    const user =
      interaction.options.getUser('user') ?? interaction.user;

    const member = getMember(settings, user.id);
    const { level, into, needed } = levelOf(member.xp);

    const sorted = Object.entries(settings.members)
      .sort((a, b) => b[1].xp - a[1].xp);

    const position = sorted.findIndex(([id]) => id === user.id);
    const rank = position === -1 ? 0 : position + 1;

    await interaction.deferReply();

    const card = await createRankCard(
      user,
      member,
      level,
      rank,
      into,
      needed
    );

    await interaction.editReply({
      content:
        `📚 **Study time:** ${formatStudyTime(member.studyMs)}\n` +
        `🎯 **Study sessions:** ${member.studySessions ?? 0}`,
      files: [card]
    });

    return;
  }

  if (interaction.commandName === 'leaderboard') {
    const top = Object.entries(settings.members)
      .sort((a, b) => b[1].xp - a[1].xp)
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
