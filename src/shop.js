import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder
} from 'discord.js';
import { flush, getGuild, touch } from './store.js';
import { getMember } from './helpers.js';
import { THEMES, getTheme } from './profileThemes.js';
import { renderProfile } from './profile.js';
import { rateLimit } from './rateLimit.js';

// ديسكورد بيسمح بـ 25 اختيار بس في القايمة الواحدة
const PAGE_SIZE = 25;

export const shopCommand = new SlashCommandBuilder()
  .setName('shop')
  .setDescription('Buy profile themes with coins');

function embedColor(theme) {
  return Number.parseInt(theme.card[1].slice(1), 16);
}

// بيبني رسالة المتجر: معاينة على بروفايلك + قايمة + أزرار شراء/تفعيل
export async function buildShop(settings, user, guildMember, selectedId) {
  const member = getMember(settings, user.id);
  const selected = getTheme(selectedId ?? member.theme);
  const owned = member.themes.includes(selected.id);
  const active = member.theme === selected.id;
  const coins = member.coins ?? 0;

  const pages = Math.ceil(THEMES.length / PAGE_SIZE);
  const page = Math.floor(THEMES.indexOf(selected) / PAGE_SIZE);
  const pageThemes = THEMES.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const firstOf = (p) => THEMES[Math.max(0, Math.min(pages - 1, p)) * PAGE_SIZE].id;

  const preview = await renderProfile(settings, user, guildMember, {
    themeId: selected.id,
    scale: 0.7,
    attachmentName: 'preview.png'
  });

  let status;

  if (active) status = '✅ مفعّلة حاليًا';
  else if (owned) status = '🎒 معاك، اضغط **تفعيل**';
  else if (coins >= selected.price) status = '🛒 تقدر تشتريها دلوقتي';
  else status = `🔒 ناقصك 🪙 **${(selected.price - coins).toLocaleString('en-US')}**`;

  const embed = new EmbedBuilder()
    .setColor(embedColor(selected))
    .setTitle('🛍️ متجر البروفايل')
    .setDescription(
      `رصيدك: **🪙 ${coins.toLocaleString('en-US')}**\n\n` +
      `${selected.emoji} **${selected.name}** • ` +
      `${selected.price ? `🪙 ${selected.price.toLocaleString('en-US')}` : 'مجاني'}\n` +
      status
    )
    .setImage('attachment://preview.png')
    .setFooter({
      text: `صفحة ${page + 1} من ${pages} • العملات من المذاكرة والمهام`
    });

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`shop:pick:${user.id}`)
    .setPlaceholder('اختار خلفية')
    .addOptions(
      pageThemes.map((theme) => ({
        label: theme.name,
        description: member.themes.includes(theme.id)
          ? (member.theme === theme.id ? 'مفعّلة' : 'معاك')
          : `🪙 ${theme.price.toLocaleString('en-US')}`,
        value: theme.id,
        emoji: theme.emoji,
        default: theme.id === selected.id
      }))
    );

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`shop:buy:${user.id}:${selected.id}`)
      .setLabel(owned ? 'معاك' : `شراء 🪙 ${selected.price.toLocaleString('en-US')}`)
      .setStyle(ButtonStyle.Success)
      .setDisabled(owned || coins < selected.price),
    new ButtonBuilder()
      .setCustomId(`shop:equip:${user.id}:${selected.id}`)
      .setLabel(active ? 'مفعّلة' : 'تفعيل')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(!owned || active),
    new ButtonBuilder()
      .setCustomId(`shop:close:${user.id}`)
      .setLabel('إغلاق')
      .setStyle(ButtonStyle.Secondary)
  );

  const nav = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`shop:prev:${user.id}:${firstOf(page - 1)}`)
      .setLabel('◀ السابق')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page === 0),
    new ButtonBuilder()
      .setCustomId(`shop:next:${user.id}:${firstOf(page + 1)}`)
      .setLabel('التالي ▶')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page === pages - 1)
  );

  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(menu), buttons, nav],
    files: [preview],
    attachments: []
  };
}

export async function openShopFromMessage(message, settings) {
  const payload = await buildShop(settings, message.author, message.member, null);
  const { attachments, ...rest } = payload;

  await message.reply({ ...rest, allowedMentions: { repliedUser: false } });
}

export async function openShopFromCommand(interaction, settings) {
  await interaction.deferReply({ ephemeral: true });

  const guildMember = await interaction.guild.members
    .fetch(interaction.user.id)
    .catch(() => null);

  await interaction.editReply(
    await buildShop(settings, interaction.user, guildMember, null)
  );
}

export async function handleShopInteraction(interaction) {
  const [, action, ownerId, themeId] = interaction.customId.split(':');

  if (interaction.user.id !== ownerId) {
    await interaction.reply({
      content: 'ده متجر عضو تاني. اكتب `متجر` عشان تفتح متجرك.',
      ephemeral: true
    });
    return;
  }

  if (action === 'close') {
    await interaction.update({ components: [] });
    return;
  }

  // المعاينة بترسم صورة، فنحمي البوت من الضغط السريع
  if (rateLimit(`shop:${ownerId}`, 3, 4_000)) {
    await interaction.reply({
      content: '⏳ براحة شوية.',
      ephemeral: true
    });
    return;
  }

  await interaction.deferUpdate();

  const settings = await getGuild(interaction.guildId);
  const member = getMember(settings, ownerId);
  const guildMember = interaction.member;
  let selectedId = themeId;

  if (action === 'pick') {
    selectedId = interaction.values[0];
  } else if (action === 'buy' || action === 'equip') {
    const theme = THEMES.find((t) => t.id === themeId);

    if (!theme) return;

    if (action === 'buy') {
      if (member.themes.includes(theme.id)) {
        // اشتراها قبل كده
      } else if ((member.coins ?? 0) < theme.price) {
        await interaction.followUp({
          content: `رصيدك مش كفاية. ناقصك 🪙 ${theme.price - (member.coins ?? 0)}.`,
          ephemeral: true
        });
      } else {
        member.coins -= theme.price;
        member.themes.push(theme.id);
        member.theme = theme.id;
        touch();
        await flush();
      }
    } else if (member.themes.includes(theme.id)) {
      member.theme = theme.id;
      touch();
      await flush();
    }
  }

  await interaction.editReply(
    await buildShop(settings, interaction.user, guildMember, selectedId)
  );
}
