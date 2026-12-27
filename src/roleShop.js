import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder
} from 'discord.js';
import { flush, getGuild, touch } from './store.js';
import { getMember } from './helpers.js';
import { rateLimit } from './rateLimit.js';

const P = PermissionFlagsBits;
const MAX_SHOP_ROLES = 25;

// رولات فيها صلاحيات إدارية مينفعش تتباع بالغلط
const DANGEROUS = [
  P.Administrator,
  P.ManageGuild,
  P.ManageRoles,
  P.ManageChannels,
  P.ManageMessages,
  P.ManageWebhooks,
  P.KickMembers,
  P.BanMembers,
  P.MentionEveryone,
  P.ModerateMembers,
  P.ManageEvents,
  P.ViewAuditLog
];

export const roleShopCommand = new SlashCommandBuilder()
  .setName('roleshop')
  .setDescription('Buy roles with coins')
  .addSubcommand((sub) =>
    sub.setName('open').setDescription('Open the role shop')
  )
  .addSubcommand((sub) =>
    sub.setName('add')
      .setDescription('Add a role to the shop (admins)')
      .addRoleOption((option) =>
        option.setName('role').setDescription('The role').setRequired(true)
      )
      .addIntegerOption((option) =>
        option.setName('price')
          .setDescription('Price in coins')
          .setRequired(true)
          .setMinValue(10)
          .setMaxValue(1_000_000)
      )
  )
  .addSubcommand((sub) =>
    sub.setName('remove')
      .setDescription('Remove a role from the shop (admins)')
      .addRoleOption((option) =>
        option.setName('role').setDescription('The role').setRequired(true)
      )
  );

const busy = new Set();

function shopEntries(settings, guild) {
  settings.roleShop ??= [];

  // رولات اتمسحت من السيرفر بتتشال من المتجر لوحدها
  settings.roleShop = settings.roleShop.filter((entry) =>
    guild.roles.cache.has(entry.roleId)
  );

  return settings.roleShop;
}

// ---------------------------------------------------------------------
// رسالة المتجر
// ---------------------------------------------------------------------
export function buildRoleShop(guild, settings, user, guildMember, selectedId) {
  const member = getMember(settings, user.id);
  const entries = shopEntries(settings, guild);
  const coins = member.coins ?? 0;

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('🎭 متجر الرولات');

  if (!entries.length) {
    embed.setDescription(
      'لسه مفيش رولات للبيع.\nالمشرف يضيف رول بـ `/roleshop add`.'
    );

    return { embeds: [embed], components: [] };
  }

  const selectedEntry =
    entries.find((entry) => entry.roleId === selectedId) ?? entries[0];
  const selectedRole = guild.roles.cache.get(selectedEntry.roleId);
  const owned = member.ownedRoles.includes(selectedEntry.roleId);
  const worn = Boolean(guildMember?.roles?.cache?.has(selectedEntry.roleId));

  let status;

  if (worn) status = '✅ لابسها حاليًا';
  else if (owned) status = '🎒 معاك، اضغط **ارتداء**';
  else if (coins >= selectedEntry.price) status = '🛒 تقدر تشتريها دلوقتي';
  else {
    status = `🔒 ناقصك 🪙 **${(selectedEntry.price - coins).toLocaleString('en-US')}**`;
  }

  embed
    .setColor(selectedRole?.color || 0x5865f2)
    .setDescription(
      `رصيدك: **🪙 ${coins.toLocaleString('en-US')}**\n\n` +
      entries
        .map((entry) => {
          const isOwned = member.ownedRoles.includes(entry.roleId);

          return `<@&${entry.roleId}> — ${isOwned ? '🎒 معاك' : `🪙 ${entry.price.toLocaleString('en-US')}`}`;
        })
        .join('\n') +
      `\n\n**المختارة:** <@&${selectedEntry.roleId}>\n${status}`
    )
    .setFooter({ text: 'الرول بتتشال منك لو مسحتها، وتقدر تلبسها تاني من غير ما تدفع' });

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`rshop:pick:${user.id}`)
    .setPlaceholder('اختار رول')
    .addOptions(
      entries.map((entry) => ({
        label: (guild.roles.cache.get(entry.roleId)?.name ?? 'Role').slice(0, 100),
        description: member.ownedRoles.includes(entry.roleId)
          ? 'معاك'
          : `🪙 ${entry.price.toLocaleString('en-US')}`,
        value: entry.roleId,
        default: entry.roleId === selectedEntry.roleId
      }))
    );

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`rshop:buy:${user.id}:${selectedEntry.roleId}`)
      .setLabel(owned ? 'معاك' : `شراء 🪙 ${selectedEntry.price.toLocaleString('en-US')}`)
      .setStyle(ButtonStyle.Success)
      .setDisabled(owned || coins < selectedEntry.price),
    new ButtonBuilder()
      .setCustomId(`rshop:toggle:${user.id}:${selectedEntry.roleId}`)
      .setLabel(worn ? 'خلع' : 'ارتداء')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(!owned),
    new ButtonBuilder()
      .setCustomId(`rshop:close:${user.id}`)
      .setLabel('إغلاق')
      .setStyle(ButtonStyle.Secondary)
  );

  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(menu), buttons]
  };
}

export async function openRoleShopFromMessage(message, settings) {
  await message.reply({
    ...buildRoleShop(message.guild, settings, message.author, message.member, null),
    allowedMentions: { repliedUser: false }
  });
}

// ---------------------------------------------------------------------
// أوامر السلاش (فتح المتجر + إدارة الرولات للمشرفين)
// ---------------------------------------------------------------------
export async function handleRoleShopCommand(interaction, settings) {
  const sub = interaction.options.getSubcommand();
  const guild = interaction.guild;

  if (sub === 'open') {
    await interaction.reply({
      ...buildRoleShop(guild, settings, interaction.user, interaction.member, null),
      ephemeral: true
    });
    return;
  }

  if (!interaction.memberPermissions?.has(P.ManageGuild)) {
    await interaction.reply({
      content: 'الأمر ده للمشرفين بس.',
      ephemeral: true
    });
    return;
  }

  const role = interaction.options.getRole('role');
  const entries = shopEntries(settings, guild);

  if (sub === 'remove') {
    settings.roleShop = entries.filter((entry) => entry.roleId !== role.id);
    touch();
    await flush();

    await interaction.reply({
      content: `🗑️ اتشالت <@&${role.id}> من المتجر. اللي اشتراها هيحتفظ بيها.`,
      ephemeral: true,
      allowedMentions: { parse: [] }
    });
    return;
  }

  const fullRole = guild.roles.cache.get(role.id);

  if (!fullRole || fullRole.id === guild.id || fullRole.managed) {
    await interaction.reply({
      content: 'الرول دي مينفعش تتباع (رول @everyone أو رول بوت).',
      ephemeral: true
    });
    return;
  }

  if (DANGEROUS.some((flag) => fullRole.permissions.has(flag))) {
    await interaction.reply({
      content: '⚠️ الرول دي فيها صلاحيات إدارية، مينفعش تتباع بالعملات.',
      ephemeral: true
    });
    return;
  }

  if (!fullRole.editable) {
    await interaction.reply({
      content: 'البوت مش قادر يدّي الرول دي. لازم رتبة البوت تبقى **أعلى** منها في ترتيب الرولات، وصلاحية Manage Roles.',
      ephemeral: true
    });
    return;
  }

  const price = interaction.options.getInteger('price');
  const existing = entries.find((entry) => entry.roleId === role.id);

  if (!existing && entries.length >= MAX_SHOP_ROLES) {
    await interaction.reply({
      content: `أقصى عدد رولات في المتجر ${MAX_SHOP_ROLES}.`,
      ephemeral: true
    });
    return;
  }

  if (existing) existing.price = price;
  else entries.push({ roleId: role.id, price });

  touch();
  await flush();

  await interaction.reply({
    content: `✅ <@&${role.id}> في المتجر بسعر 🪙 ${price.toLocaleString('en-US')}`,
    ephemeral: true,
    allowedMentions: { parse: [] }
  });
}

// ---------------------------------------------------------------------
// الأزرار والقايمة
// ---------------------------------------------------------------------
export async function handleRoleShopInteraction(interaction) {
  const [, action, ownerId, roleId] = interaction.customId.split(':');

  if (interaction.user.id !== ownerId) {
    await interaction.reply({
      content: 'ده متجر عضو تاني. اكتب `رولات` عشان تفتح متجرك.',
      ephemeral: true
    });
    return;
  }

  if (action === 'close') {
    await interaction.update({ components: [] });
    return;
  }

  if (rateLimit(`rshop:${ownerId}`, 3, 4_000)) {
    await interaction.reply({ content: '⏳ براحة شوية.', ephemeral: true });
    return;
  }

  await interaction.deferUpdate();

  const guild = interaction.guild;
  const settings = await getGuild(guild.id);
  const member = getMember(settings, ownerId);
  const entries = shopEntries(settings, guild);
  const entry = entries.find((e) => e.roleId === roleId);
  const role = guild.roles.cache.get(roleId);
  let selectedId = roleId;

  if (action === 'pick') {
    selectedId = interaction.values[0];
  } else if (action === 'buy' || action === 'toggle') {
    const guildMember = await guild.members
      .fetch({ user: ownerId, force: true })
      .catch(() => null);

    if (!entry || !role || !guildMember) {
      await interaction.followUp({
        content: 'الرول دي مش متاحة دلوقتي.',
        ephemeral: true
      });
    } else if (action === 'buy') {
      // قفل صغير عشان ضغطتين ورا بعض ما يخصموش مرتين
      if (busy.has(ownerId)) return;
      busy.add(ownerId);

      try {
        if (member.ownedRoles.includes(roleId)) {
          // اشتراها قبل كده
        } else if ((member.coins ?? 0) < entry.price) {
          await interaction.followUp({
            content: `رصيدك مش كفاية. ناقصك 🪙 ${entry.price - (member.coins ?? 0)}.`,
            ephemeral: true
          });
        } else if (!role.editable) {
          await interaction.followUp({
            content: 'البوت مش قادر يدّيك الرول دي دلوقتي. بلّغ المشرف.',
            ephemeral: true
          });
        } else {
          await guildMember.roles.add(role, 'Role shop purchase');

          member.coins -= entry.price;
          member.ownedRoles.push(roleId);
          touch();
          await flush();
        }
      } catch (err) {
        console.error('[level-bot] role purchase error:', err);

        await interaction.followUp({
          content: 'مقدرتش أدّيك الرول. محدش اتخصم منه حاجة.',
          ephemeral: true
        });
      } finally {
        busy.delete(ownerId);
      }
    } else if (member.ownedRoles.includes(roleId) && role.editable) {
      if (guildMember.roles.cache.has(roleId)) {
        await guildMember.roles.remove(role, 'Role shop toggle').catch(() => {});
      } else {
        await guildMember.roles.add(role, 'Role shop toggle').catch(() => {});
      }
    }
  }

  const freshMember = await guild.members
    .fetch({ user: ownerId, force: true })
    .catch(() => interaction.member);

  await interaction.editReply(
    buildRoleShop(guild, settings, interaction.user, freshMember, selectedId)
  );
}
