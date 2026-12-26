import { randomBytes } from 'node:crypto';
import {
  AttachmentBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder
} from 'discord.js';
import { flush, getGuild, touch } from './store.js';
import { addCoins, streakBonus, studyCoins } from './economy.js';
import {
  addStudyTime,
  formatClock,
  getMember,
  getStudyRoom
} from './helpers.js';
import { THEMES, createTimerImage } from './timerImage.js';

const FOCUS_OPTIONS = [15, 25, 30, 45, 60, 90, 120];
const BREAK_OPTIONS = [5, 10, 15, 20, 30];

// كل كام ثانية صورة التايمر تتحدث (قللها لو عاوز أدق، بس ماتنزلش عن 10 ثواني)
const TIMER_REFRESH_MS = 20_000;

const runningTimers = new Map();
const refreshers = new Map();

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
export async function showTimerPanel(message) {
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

  const streakLines = [];

  for (const [userId, earnedMs] of Object.entries(
    timer.creditedMs ?? {}
  )) {
    if (earnedMs <= 0) continue;

    const member = getMember(settings, userId);

    member.studyMs = (member.studyMs ?? 0) + earnedMs;

    const { streakUp, streak } = addStudyTime(member, earnedMs);

    const coins = studyCoins(earnedMs) + (streakUp ? streakBonus(streak) : 0);

    if (coins > 0) addCoins(member, coins);

    if (coins > 0 || (streakUp && streak >= 2)) {
      streakLines.push(
        `🪙 <@${userId}> **+${coins}**` +
        (streakUp && streak >= 2 ? ` • 🔥 ستريك ${streak} أيام` : '')
      );
    }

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

  if (streakLines.length) {
    await channel.send({
      content: streakLines.join('\n'),
      allowedMentions: { parse: [] }
    }).catch(() => {});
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
