import {
  ChannelType,
  EmbedBuilder,
  GatewayIntentBits,
  PermissionFlagsBits,
  SlashCommandBuilder
} from 'discord.js';
import { flush, getGuild, touch } from './store.js';
import {
  formatStudyTime,
  getMember,
  getStreak,
  levelOf,
  weeklyStudyMs
} from './helpers.js';
import { buildProfile } from './profile.js';
import { rateLimit } from './rateLimit.js';
import { LEVEL_UP_BONUS, MESSAGE_COINS, addCoins } from './economy.js';
import {
  extraCommands,
  handleExtraCommand,
  hookExtras,
  openRoleShopFromMessage,
  openShopFromMessage,
  openTodoFromMessage
} from './extras.js';
import {
  handleInteraction as handleStudyInteraction,
  resumeTimers as resumeStudyTimers,
  showTimerPanel
} from './timer.js';
import {
  handleVoiceCommand,
  handleVoiceInteraction,
  onVoiceStateUpdate,
  resumeVoiceRooms,
  voiceCommand
} from './voice.js';

export { levelOf, xpForLevel } from './helpers.js';
export { onVoiceStateUpdate } from './voice.js';

export const commands = [
  ...extraCommands,
  new SlashCommandBuilder()
    .setName('rank')
    .setDescription('Your level, or someone else\'s')
    .addUserOption((option) =>
      option.setName('user').setDescription('Whose profile')
    ),
  new SlashCommandBuilder()
    .setName('studyboard')
    .setDescription('Top members by study time')
    .addStringOption((option) =>
      option.setName('period')
        .setDescription('Time range')
        .addChoices(
          { name: 'Last 7 days', value: 'week' },
          { name: 'All time', value: 'all' }
        )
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
    )  ,
  voiceCommand
].map((command) => command.toJSON());

const COOLDOWN_MS = 60_000;

// أزرار الرومات الصوتية بتبدأ بـ vc: وأزرار التايمر بتبدأ بـ study:
export async function handleInteraction(interaction) {
  if (interaction.customId?.startsWith('study:')) {
    const wait = rateLimit(`btn:${interaction.user.id}`, 4, 3_000);

    if (wait) {
      await interaction.reply({
        content: '⏳ براحة شوية، جرّب بعد ثواني.',
        ephemeral: true
      }).catch(() => {});
      return;
    }
  }

  await handleStudyInteraction(interaction);
}

// الرومات الصوتية بتسمع للأحداث بنفسها (مش محتاجة تعديل في index.js)
let voiceHooked = false;

function hookVoiceRooms(client) {
  if (voiceHooked) return;
  voiceHooked = true;

  if (!client.options.intents.has(GatewayIntentBits.GuildVoiceStates)) {
    console.warn(
      '[level-bot] GuildVoiceStates intent is missing: add GatewayIntentBits.GuildVoiceStates to the client intents.'
    );
  }

  client.on('voiceStateUpdate', onVoiceStateUpdate);

  client.on('interactionCreate', (interaction) => {
    if (interaction.customId?.startsWith('vc:')) {
      const wait = rateLimit(`vc:${interaction.user.id}`, 5, 5_000);

      if (wait) {
        interaction.reply({
          content: '⏳ براحة شوية، جرّب بعد ثواني.',
          ephemeral: true
        }).catch(() => {});
        return;
      }
    }

    handleVoiceInteraction(interaction).catch((err) => {
      console.error('[level-bot] voice interaction error:', err);
    });
  });
}

export async function resumeTimers(client) {
  hookVoiceRooms(client);
  hookExtras(client);
  await resumeStudyTimers(client);
  await resumeVoiceRooms(client);
}

// ليدربورد المذاكرة (آخر 7 أيام أو الإجمالي)
function buildStudyBoard(settings, viewerId, period) {
  const weekly = period !== 'all';

  const rows = Object.entries(settings.members ?? {})
    .map(([id, m]) => ({
      id,
      ms: weekly ? weeklyStudyMs(m) : (m.studyMs ?? 0),
      streak: getStreak(m).streak
    }))
    .filter((row) => row.ms >= 60_000)
    .sort((a, b) => b.ms - a.ms);

  const medals = ['🥇', '🥈', '🥉'];

  const lines = rows.slice(0, 10).map((row, i) =>
    `${medals[i] ?? `**${i + 1}.**`} <@${row.id}> — ${formatStudyTime(row.ms)}` +
    (row.streak >= 2 ? ` 🔥${row.streak}` : '')
  );

  const mine = rows.findIndex((row) => row.id === viewerId);

  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(
      weekly
        ? '📚 أكتر المذاكرين في آخر 7 أيام'
        : '📚 أكتر المذاكرين على الإطلاق'
    )
    .setDescription(
      lines.length
        ? lines.join('\n')
        : 'لسه محدش ذاكر. ابدأ جلسة بكلمة `تايمر`!'
    )
    .setFooter({
      text: mine === -1
        ? 'ابدأ جلسة عشان تظهر في الترتيب'
        : `ترتيبك: #${mine + 1} • ${formatStudyTime(rows[mine].ms)}`
    });
}

// بيرجّع true لو العضو بيكرر الأمر بسرعة (ومن غير ما نرد عليه كل مرة)
async function throttled(message, name, perUser, perGuild = [10, 10_000]) {
  const userId = message.author.id;

  const wait =
    rateLimit(`${name}:u:${userId}`, ...perUser) ||
    rateLimit(`${name}:g:${message.guild.id}`, ...perGuild);

  if (!wait) return false;

  // علامة ⏳ مرة كل 10 ثواني بس، عشان التنبيه نفسه ما يبقاش سبام
  if (!rateLimit(`notice:${userId}`, 1, 10_000)) {
    await message.react('⏳').catch(() => {});
  }

  return true;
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

    if (await throttled(message, 'profile', [1, 8_000], [8, 10_000])) return;

    const payload = await buildProfile(settings, targetUser, targetMember);

    await message.reply(payload);
    return;
  }

  if (content === 'ليدر') {
    if (await throttled(message, 'board', [1, 10_000])) return;

    await message.reply({
      embeds: [buildStudyBoard(settings, message.author.id, 'week')],
      allowedMentions: { repliedUser: false }
    });
    return;
  }

  if (content === 'متجر' || content === 'شوب') {
    if (await throttled(message, 'shop', [1, 10_000])) return;

    await openShopFromMessage(message, settings);
    return;
  }

  if (content === 'رولات' || content === 'الرولات') {
    if (await throttled(message, 'roleshop', [1, 10_000])) return;

    await openRoleShopFromMessage(message, settings);
    return;
  }

  if (content === 'مهام') {
    if (await throttled(message, 'todo', [1, 5_000])) return;

    await openTodoFromMessage(message, settings);
    return;
  }

  if (content === 'تايمر') {
    if (await throttled(message, 'timer', [1, 5_000])) return;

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
  addCoins(member, MESSAGE_COINS);
  member.last = now;

  touch();

  const after = levelOf(member.xp).level;

  if (after > before) {
    addCoins(member, LEVEL_UP_BONUS * (after - before));

    const channel =
      (settings.channelId &&
        message.guild.channels.cache.get(settings.channelId)) ||
      message.channel;

    await channel.send({
      content: `<@${message.author.id}> reached level **${after}**.`
    }).catch(() => {});
  }
}

export async function handleCommand(interaction) {
  const cooldownMs = interaction.commandName === 'rank' ? 8_000 : 3_000;
  const wait = rateLimit(
    `cmd:${interaction.commandName}:${interaction.user.id}`,
    1,
    cooldownMs
  );

  if (wait) {
    await interaction.reply({
      content: `⏳ استنى ${wait} ثواني وجرّب تاني.`,
      ephemeral: true
    }).catch(() => {});
    return;
  }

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

  if (interaction.commandName === 'studyboard') {
    const period = interaction.options.getString('period') ?? 'week';

    await interaction.reply({
      embeds: [buildStudyBoard(settings, interaction.user.id, period)]
    });
    return;
  }

  if (await handleExtraCommand(interaction, settings)) return;

  if (interaction.commandName === 'voice') {
    await handleVoiceCommand(interaction, settings);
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
