import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { flush, touch } from './store.js';
import { getMember } from './helpers.js';

export const addCoinsCommand = new SlashCommandBuilder()
  .setName('addcoins')
  .setDescription('Give coins (server owner only)')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addIntegerOption((option) =>
    option.setName('amount')
      .setDescription('How many coins')
      .setRequired(true)
      .setMinValue(1)
      .setMaxValue(10_000_000)
  )
  .addUserOption((option) =>
    option.setName('user').setDescription('Who (default: you)')
  );

export async function handleAddCoins(interaction, settings) {
  if (interaction.user.id !== interaction.guild.ownerId) {
    await interaction.reply({ content: 'الأمر ده لأونر السيرفر بس.', ephemeral: true });
    return;
  }

  const user = interaction.options.getUser('user') ?? interaction.user;
  const amount = interaction.options.getInteger('amount');
  const member = getMember(settings, user.id);

  member.coins = (member.coins ?? 0) + amount;
  touch();
  await flush();

  await interaction.reply({
    content: `✅ اتضاف 🪙 ${amount.toLocaleString('en-US')} لـ <@${user.id}>. الرصيد دلوقتي 🪙 ${member.coins.toLocaleString('en-US')}`,
    ephemeral: true,
    allowedMentions: { parse: [] }
  });
}
