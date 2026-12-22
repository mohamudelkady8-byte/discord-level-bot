import {
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder
} from 'discord.js';
import { flush, getGuild, touch } from './store.js';
import { getMember, levelOf } from './helpers.js';
import { buildProfile } from './profile.js';
import { showTimerPanel } from './timer.js';

export { levelOf, xpForLevel } from './helpers.js';
export { handleInteraction, resumeTimers } from './timer.js';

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
