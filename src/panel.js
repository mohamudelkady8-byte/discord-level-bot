import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder
} from 'discord.js';
import { getGuild } from './store.js';
import { buildRoleShop } from './roleShop.js';
import { buildShop } from './shop.js';
import { rateLimit } from './rateLimit.js';

export const panelCommand = new SlashCommandBuilder()
  .setName('panel')
  .setDescription('Post the shop buttons in this channel (admins)')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

function buildPanel() {
  const embed = new EmbedBuilder()
    .setColor(0x7c3aed)
    .setTitle('🛍️ المتجر')
    .setDescription(
      '🎭 **الرولات:** اختار رول واشتريها بالعملات.\n' +
      '🖼️ **البروفايل:** شوف بروفايلك، واشتري خلفيات جديدة.'
    );

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('panel:roles')
      .setLabel('متجر الرولات')
      .setEmoji('🎭')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('panel:profile')
      .setLabel('البروفايل')
      .setEmoji('🖼️')
      .setStyle(ButtonStyle.Success)
  );

  return { embeds: [embed], components: [buttons] };
}

export async function handlePanelCommand(interaction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ content: 'الأمر ده للمشرفين بس.', ephemeral: true });
    return;
  }

  await interaction.deferReply({ ephemeral: true });

  try {
    await interaction.channel.send(buildPanel());
    await interaction.editReply('✅ اللوحة اتبعتت في القناة.');
  } catch (err) {
    console.error('[level-bot] panel send error:', err);
    await interaction.editReply('مقدرتش أبعت هنا. اتأكد إن البوت يقدر يشوف القناة ويبعت رسائل و Embeds.');
  }
}

export async function handlePanelInteraction(interaction) {
  const action = interaction.customId.split(':')[1];

  if (rateLimit(`panel:${interaction.user.id}`, 1, 3_000)) {
    await interaction.reply({ content: '⏳ براحة شوية.', ephemeral: true });
    return;
  }

  // الرد بيظهر للي ضغط بس
  await interaction.deferReply({ ephemeral: true });

  const settings = await getGuild(interaction.guildId);
  const guildMember = await interaction.guild.members
    .fetch(interaction.user.id)
    .catch(() => interaction.member);

  if (action === 'roles') {
    await interaction.editReply(
      buildRoleShop(interaction.guild, settings, interaction.user, guildMember, null)
    );
  } else if (action === 'profile') {
    await interaction.editReply(
      await buildShop(settings, interaction.user, guildMember, null)
    );
  }
}
