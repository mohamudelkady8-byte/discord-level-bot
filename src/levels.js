
import {
  ChannelType,
  EmbedBuilder,
  AttachmentBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder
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

  // Avatar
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

  // Rank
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

  // Stats
  ctx.fillStyle = '#b7c4ff';
  ctx.font = 'bold 19px sans-serif';
  ctx.fillText('TOTAL XP', 65, 270);
  ctx.fillText('MESSAGES', 350, 270);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(String(member.xp ?? 0), 65, 310);
  ctx.fillText(String(member.messages ?? 0), 350, 310);

  // Progress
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

export async function onMessage(message) {
  if (!message.guild || message.author.bot) return;

  const settings = await getGuild(message.guild.id);
  if (settings.ignored.includes(message.channelId)) return;

  const member = (settings.members[message.author.id] ??= {
    xp: 0,
    last: 0,
    messages: 0
  });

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

  if (interaction.commandName === 'rank') {
    const user =
      interaction.options.getUser('user') ?? interaction.user;

    const member = settings.members[user.id] ?? {
      xp: 0,
      messages: 0
    };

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
