import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder
} from 'discord.js';
import { flush, getGuild, touch } from './store.js';
import { showTimerPanel } from './timer.js';

const P = PermissionFlagsBits;

// صلاحيات المالك والشركاء جوه الروم
const MANAGER_PERMS = {
  ViewChannel: true,
  Connect: true,
  Speak: true,
  Stream: true,
  SendMessages: true,
  ReadMessageHistory: true
};

const MAX_PARTNERS = 3;
const CREATE_COOLDOWN_MS = 10_000;
const RENAME_LIMIT = 2;
const RENAME_WINDOW_MS = 10 * 60_000;

const createCooldown = new Map();
const renameLog = new Map();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// رسايل ترحيب متنوعة (بتتختار عشوائي كل مرة)
const WELCOMES = [
  (u) => `يا سلام على الجدعنة، ${u} في الروم 💪`,
  (u) => `الروم بقت ملكك يا ${u} 👑`,
  (u) => `${u} عمل روم... فين الشاي؟ 🍵`,
  (u) => `🚪 الباب اتفتح! أهلاً ${u}، رومك جاهز.`,
  (u) => `🔥 ${u} فتح روم جديد... يا رب جلسة مذاكرة من غير كسل!`,
  (u) => `☕ جهّز كوباية الشاي يا ${u}، الروم بتاعك جاهز.`,
  (u) => `📚 الجلسة بدأت! ${u} هو صاحب الروم دلوقتي.`,
  (u) => `🚀 ${u} وصل والروم اتفتح. يلا بينا نذاكر!`,
  (u) => `🌙 روم هادي لـ ${u} وأصحابه. بالتوفيق!`,
  (u) => `🎯 ${u} حاطط هدفه، والروم جاهز للتركيز.`,
  (u) => `🛠️ ${u}، الروم بتاعك والتحكم كله في إيدك.`,
  (u) => `✨ مكان جديد وطاقة جديدة! أهلاً ${u}.`,
  (u) => `💪 ${u} جاهز للشغل، ربنا يوفقكم.`
];

const TIPS = [
  'اضغط ⏱️ تايمر عشان تبدأ جلسة مذاكرة جماعية.',
  'اسمح لأصحابك بزرار سماح قبل ما تقفل الروم.',
  'لو قفلت الروم، اللي جواها فعلًا بيفضلوا على طول.',
  'الروم بتتمسح لوحدها لما تفضى.',
  'تقدر تضيف شريك يتحكم معاك في الروم.',
  'لو المالك مشي، أي حد جوه يقدر يضغط مطالبة.'
];

const PALETTE = [0x57f287, 0x5865f2, 0xfee75c, 0xeb459e, 0x3498db, 0x1abc9c];

// توزيعات الأزرار: كل روم بتاخد توزيع مختلف (نفس الـ 14 زر)
const LAYOUTS = [
  [['lock', 'hide', 'chat'], ['rename', 'limit', 'quality'], ['permit', 'block', 'kick'], ['partner', 'transfer', 'claim'], ['timer', 'delete']],
  [['rename', 'lock', 'hide'], ['quality', 'limit', 'chat'], ['kick', 'block', 'permit'], ['timer', 'claim', 'transfer'], ['partner', 'delete']],
  [['timer', 'lock', 'hide'], ['permit', 'block', 'kick'], ['rename', 'limit', 'quality'], ['chat', 'partner', 'transfer'], ['claim', 'delete']],
  [['lock', 'rename', 'limit'], ['hide', 'chat', 'timer'], ['permit', 'kick', 'block'], ['quality', 'transfer', 'partner'], ['delete', 'claim']]
];

const DESIGN_COUNT = 5;
const FIELD_KEYS = ['owner', 'access', 'view', 'chat', 'limit', 'quality'];

function shuffle(list) {
  const copy = [...list];

  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));

    [copy[i], copy[j]] = [copy[j], copy[i]];
  }

  return copy;
}

function getVoice(settings) {
  settings.voice ??= { creatorId: null, rooms: {} };
  settings.voice.rooms ??= {};

  return settings.voice;
}

function getRoom(voice, channelId) {
  const room = voice.rooms[channelId];

  if (room) room.partners ??= [];

  return room;
}

// ---------------------------------------------------------------------
// الأوامر
// ---------------------------------------------------------------------
export const voiceCommand = new SlashCommandBuilder()
  .setName('voice')
  .setDescription('Temporary voice rooms')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((sub) =>
    sub.setName('setup')
      .setDescription('Pick the channel members join to create their own room')
      .addChannelOption((option) =>
        option.setName('channel')
          .setDescription('Join-to-create voice channel (leave empty to create one)')
          .addChannelTypes(ChannelType.GuildVoice)
      )
  )
  .addSubcommand((sub) =>
    sub.setName('off')
      .setDescription('Turn off temporary rooms')
  );

export async function handleVoiceCommand(interaction, settings) {
  const voice = getVoice(settings);
  const sub = interaction.options.getSubcommand();

  if (sub === 'setup') {
    let channel = interaction.options.getChannel('channel');

    // لو مفيش روم محددة، البوت بيعمل روم الإنشاء بنفسه
    if (!channel) {
      channel = await interaction.guild.channels.create({
        name: '➕ اعمل روم',
        type: ChannelType.GuildVoice,
        reason: 'Join-to-create channel'
      }).catch(() => null);

      if (!channel) {
        await interaction.reply({
          content: 'مقدرتش أعمل الروم. اتأكد إن البوت عنده صلاحية Manage Channels.',
          ephemeral: true
        });
        return;
      }
    }

    voice.creatorId = channel.id;

    touch();
    await flush();

    await interaction.reply({
      content:
        `✅ أي حد يدخل <#${channel.id}> هيتعمل له روم خاصة بيتحكم فيها.\n` +
        'اتأكد إن البوت عنده صلاحيات: Manage Channels و Manage Roles و Move Members.',
      ephemeral: true
    });

    return;
  }

  voice.creatorId = null;

  touch();
  await flush();

  await interaction.reply({
    content: 'تم إيقاف الرومات المؤقتة. الرومات الموجودة هتتمسح لما تفضى.',
    ephemeral: true
  });
}

// ---------------------------------------------------------------------
// لوحة التحكم
// ---------------------------------------------------------------------
function button(id, label, emoji, style = ButtonStyle.Secondary) {
  return new ButtonBuilder()
    .setCustomId(id)
    .setLabel(label)
    .setEmoji(emoji)
    .setStyle(style);
}

async function buildPanel(guild, channel, room, state = {}) {
  const everyone = channel.permissionOverwrites.cache.get(guild.id);

  const locked = state.locked ?? Boolean(everyone?.deny.has(P.Connect));
  const hidden = state.hidden ?? Boolean(everyone?.deny.has(P.ViewChannel));
  const chatLocked =
    state.chatLocked ?? Boolean(everyone?.deny.has(P.SendMessages));

  const owner = await guild.members.fetch(room.ownerId).catch(() => null);
  const ownerPresent = channel.members.has(room.ownerId);

  room.tip ??= pick(TIPS);

  const accent = locked ? 0xed4245 : hidden ? 0x9b59b6 : room.color ?? 0x57f287;

  const notice =
    (ownerPresent
      ? ''
      : '⚠️ المالك مش موجود. أي حد جوه الروم يقدر يضغط **مطالبة**.\n') +
    `*${room.tip}*`;

  const kbps = Math.round(channel.bitrate / 1000);
  const limitText = channel.userLimit ? String(channel.userLimit) : 'بدون حد';

  const fieldMap = {
    owner: { name: '👑 المالك', value: `<@${room.ownerId}>`, inline: true },
    access: {
      name: '🔐 الدخول',
      value: locked ? 'مقفول 🔒' : 'مفتوح 🔓',
      inline: true
    },
    view: {
      name: '👁️ الظهور',
      value: hidden ? 'مخفي 🙈' : 'ظاهر',
      inline: true
    },
    chat: {
      name: '💬 الشات',
      value: chatLocked ? 'مقفول' : 'مفتوح',
      inline: true
    },
    limit: { name: '👥 الحد', value: limitText, inline: true },
    quality: { name: '🎚️ الجودة', value: `${kbps} kbps`, inline: true }
  };

  const order = room.fieldOrder ?? FIELD_KEYS;
  const fields = order.map((key) => fieldMap[key]);
  const avatar = owner?.displayAvatarURL?.();
  const guildIcon = guild.iconURL?.({ extension: 'png', size: 256 });
  const footer = { text: 'Focus and Play • Private Rooms' };

  const embed = new EmbedBuilder().setColor(accent);

  switch (room.design ?? 0) {
    case 1:
      embed
        .setTitle(`✨ ${channel.name}`)
        .setThumbnail(avatar ?? null)
        .setDescription(notice)
        .addFields(fields)
        .setFooter(footer);
      break;

    case 2:
      embed
        .setDescription(
          `### 🎧 ${channel.name}\n` +
          `👑 <@${room.ownerId}> • ${locked ? '🔒' : '🔓'} • ` +
          `👥 ${limitText} • 🎚️ ${kbps} kbps\n\n${notice}`
        )
        .setFooter(footer);
      break;

    case 3:
      embed
        .setTitle(`🌙 ${channel.name}`)
        .setDescription(`> ${notice.replace(/\n/g, '\n> ')}`)
        .addFields(fields)
        .setTimestamp();
      break;

    case 4:
      embed
        .setAuthor({ name: 'روم مؤقتة', iconURL: guildIcon ?? avatar })
        .setTitle(channel.name)
        .setThumbnail(guildIcon ?? avatar ?? null)
        .setDescription(notice)
        .addFields([...fields].reverse())
        .setFooter(footer);
      break;

    default:
      embed
        .setAuthor({
          name: owner?.displayName ?? 'Room owner',
          iconURL: avatar
        })
        .setTitle(`🎧 ${channel.name}`)
        .setDescription(notice)
        .addFields(fields)
        .setFooter(footer);
  }

  if (room.partners.length) {
    embed.addFields({
      name: '🤝 الشركاء',
      value: room.partners.map((id) => `<@${id}>`).join(' ')
    });
  }

  const buttons = {
    lock: button(
      'vc:lock',
      locked ? 'فتح' : 'قفل',
      locked ? '🔓' : '🔒',
      locked ? ButtonStyle.Danger : ButtonStyle.Secondary
    ),
    hide: button(
      'vc:hide',
      hidden ? 'إظهار' : 'إخفاء',
      hidden ? '👁️' : '🙈',
      hidden ? ButtonStyle.Danger : ButtonStyle.Secondary
    ),
    chat: button(
      'vc:chat',
      chatLocked ? 'فتح الشات' : 'قفل الشات',
      chatLocked ? '💬' : '🔇',
      chatLocked ? ButtonStyle.Danger : ButtonStyle.Secondary
    ),
    rename: button('vc:rename', 'الاسم', '✏️'),
    limit: button('vc:limit', 'العدد', '👥'),
    quality: button('vc:quality', 'الجودة', '🎚️'),
    permit: button('vc:permit', 'سماح', '✅', ButtonStyle.Success),
    block: button('vc:block', 'منع', '⛔'),
    kick: button('vc:kick', 'طرد', '🥾'),
    partner: button('vc:partner', 'شريك', '🤝'),
    transfer: button('vc:transfer', 'نقل الملكية', '👑'),
    claim: button('vc:claim', 'مطالبة', '✋', ButtonStyle.Primary),
    timer: button('vc:timer', 'تايمر', '⏱️', ButtonStyle.Primary),
    delete: button('vc:delete', 'مسح', '🗑️', ButtonStyle.Danger)
  };

  const layout = LAYOUTS[room.layout ?? 0] ?? LAYOUTS[0];

  const rows = layout.map((keys) =>
    new ActionRowBuilder().addComponents(keys.map((key) => buttons[key]))
  );

  return { embeds: [embed], components: rows };
}

async function refreshPanel(channel, room, state) {
  if (!room.panelMessageId) return;

  // كاش الصلاحيات بيتأخر ثواني بعد التعديل، فبنستنى شوية
  if (!state) await sleep(700);

  const message = await channel.messages
    .fetch(room.panelMessageId)
    .catch(() => null);

  if (!message) return;

  await message
    .edit(await buildPanel(channel.guild, channel, room, state))
    .catch(() => {});
}

// ---------------------------------------------------------------------
// إنشاء ومسح الرومات
// ---------------------------------------------------------------------
async function removeRoom(guild, settings, channelId) {
  const voice = getVoice(settings);

  delete voice.rooms[channelId];

  const study = settings.studyRooms?.[channelId];

  if (study && !study.timer) delete settings.studyRooms[channelId];

  touch();
  await flush();

  const channel =
    guild.channels.cache.get(channelId) ??
    await guild.channels.fetch(channelId).catch(() => null);

  if (channel) {
    await channel.delete('Temporary room removed').catch(() => {});
  }
}

async function createRoom(member, creatorChannel, settings) {
  const guild = member.guild;
  const voice = getVoice(settings);

  // لو عنده روم بالفعل، نرجّعه لها بدل ما نعمل واحدة تانية
  const existingId = Object.keys(voice.rooms).find(
    (id) => voice.rooms[id].ownerId === member.id
  );

  if (existingId) {
    const existing = guild.channels.cache.get(existingId);

    if (existing) {
      await member.voice.setChannel(existing).catch(() => {});
      return;
    }

    delete voice.rooms[existingId];
  }

  const now = Date.now();

  if (now - (createCooldown.get(member.id) ?? 0) < CREATE_COOLDOWN_MS) {
    await member.voice.setChannel(null).catch(() => {});
    return;
  }

  createCooldown.set(member.id, now);

  let channel;

  try {
    channel = await guild.channels.create({
      name: `🎧 روم ${member.displayName}`.slice(0, 100),
      type: ChannelType.GuildVoice,
      parent: creatorChannel?.parentId ?? undefined,
      permissionOverwrites: [
        {
          id: guild.members.me.id,
          allow: [
            P.ViewChannel,
            P.Connect,
            P.ManageChannels,
            P.ManageRoles,
            P.SendMessages,
            P.EmbedLinks,
            P.MoveMembers
          ]
        },
        {
          id: member.id,
          allow: [
            P.ViewChannel,
            P.Connect,
            P.Speak,
            P.Stream,
            P.SendMessages,
            P.ReadMessageHistory
          ]
        }
      ]
    });
  } catch (err) {
    console.error('[level-bot] could not create voice room:', err);
    await member.voice.setChannel(null).catch(() => {});
    return;
  }

  const room = {
    ownerId: member.id,
    partners: [],
    createdAt: now,
    panelMessageId: null,
    color: pick(PALETTE),
    tip: pick(TIPS),
    layout: Math.floor(Math.random() * LAYOUTS.length),
    design: Math.floor(Math.random() * DESIGN_COUNT),
    fieldOrder: shuffle(FIELD_KEYS)
  };

  voice.rooms[channel.id] = room;

  touch();
  await flush();

  try {
    await member.voice.setChannel(channel);
  } catch {
    await removeRoom(guild, settings, channel.id);
    return;
  }

  const panel = await buildPanel(guild, channel, room);

  const message = await channel.send({
    content: pick(WELCOMES)(`<@${member.id}>`),
    ...panel
  }).catch(() => null);

  if (message) {
    room.panelMessageId = message.id;

    touch();
    await flush();
  }
}

export async function onVoiceStateUpdate(oldState, newState) {
  try {
    const guild = newState.guild ?? oldState.guild;
    const settings = await getGuild(guild.id);
    const voice = getVoice(settings);

    if (
      newState.channelId &&
      newState.channelId !== oldState.channelId &&
      newState.channelId === voice.creatorId &&
      newState.member &&
      !newState.member.user.bot
    ) {
      await createRoom(newState.member, newState.channel, settings);
    }

    const leftId = oldState.channelId;

    if (
      leftId &&
      leftId !== newState.channelId &&
      voice.rooms[leftId]
    ) {
      const channel = guild.channels.cache.get(leftId);

      if (!channel || channel.members.size === 0) {
        await removeRoom(guild, settings, leftId);
      }
    }
  } catch (err) {
    console.error('[level-bot] voice state error:', err);
  }
}

// عند تشغيل البوت: نمسح الرومات الفاضية أو المحذوفة
export async function resumeVoiceRooms(client) {
  for (const guild of client.guilds.cache.values()) {
    const settings = await getGuild(guild.id);
    const voice = getVoice(settings);

    for (const channelId of Object.keys(voice.rooms)) {
      const channel = guild.channels.cache.get(channelId);

      if (!channel) {
        delete voice.rooms[channelId];
        touch();
      } else if (channel.members.size === 0) {
        await removeRoom(guild, settings, channelId);
      }
    }
  }

  await flush();
}

// ---------------------------------------------------------------------
// التفاعلات (أزرار / قوائم / نماذج)
// ---------------------------------------------------------------------
function userPicker(customId, placeholder, max = 1) {
  return new ActionRowBuilder().addComponents(
    new UserSelectMenuBuilder()
      .setCustomId(customId)
      .setPlaceholder(placeholder)
      .setMinValues(1)
      .setMaxValues(max)
  );
}

function textModal(customId, title, inputId, label, options = {}) {
  const input = new TextInputBuilder()
    .setCustomId(inputId)
    .setLabel(label)
    .setStyle(TextInputStyle.Short)
    .setRequired(true);

  if (options.max) input.setMaxLength(options.max);
  if (options.placeholder) input.setPlaceholder(options.placeholder);
  if (options.value) input.setValue(options.value);

  return new ModalBuilder()
    .setCustomId(customId)
    .setTitle(title)
    .addComponents(new ActionRowBuilder().addComponents(input));
}

async function grantManager(channel, userId) {
  await channel.permissionOverwrites
    .edit(userId, MANAGER_PERMS)
    .catch(() => {});
}

// لما الروم تتقفل أو تتخفى، اللي جواها فعلًا يفضلوا
async function keepMembersAccess(channel) {
  await Promise.all(
    [...channel.members.values()]
      .filter((m) => !m.user.bot)
      .map((m) =>
        channel.permissionOverwrites
          .edit(m.id, { ViewChannel: true, Connect: true })
          .catch(() => {})
      )
  );
}

function mentionList(ids) {
  return ids.map((id) => `<@${id}>`).join(' ');
}

export async function handleVoiceInteraction(interaction) {
  const id = interaction.customId;

  if (!id || !id.startsWith('vc:')) return false;

  try {
    await runVoiceAction(interaction, id);
  } catch (err) {
    console.error('[level-bot] voice interaction error:', err);

    const payload = { content: 'حصل خطأ، جرّب تاني.', ephemeral: true };

    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(payload).catch(() => {});
    } else {
      await interaction.reply(payload).catch(() => {});
    }
  }

  return true;
}

async function runVoiceAction(interaction, id) {
  const guild = interaction.guild;

  if (!guild) return;

  const settings = await getGuild(guild.id);
  const voice = getVoice(settings);
  const channel = guild.channels.cache.get(interaction.channelId);
  const room = getRoom(voice, interaction.channelId);

  if (!channel || !room) {
    await interaction.reply({
      content: 'الروم دي مبقتش موجودة.',
      ephemeral: true
    });
    return;
  }

  const userId = interaction.user.id;
  const isOwner = room.ownerId === userId;
  const isManager = isOwner || room.partners.includes(userId);

  // المطالبة بالملكية: متاحة لأي حد جوه الروم لو المالك مش موجود
  if (id === 'vc:claim') {
    if (isOwner) {
      await interaction.reply({
        content: 'أنت المالك بالفعل.',
        ephemeral: true
      });
      return;
    }

    if (!channel.members.has(userId)) {
      await interaction.reply({
        content: 'لازم تكون جوه الروم.',
        ephemeral: true
      });
      return;
    }

    if (channel.members.has(room.ownerId)) {
      await interaction.reply({
        content: 'المالك لسه موجود في الروم.',
        ephemeral: true
      });
      return;
    }

    room.ownerId = userId;
    room.partners = room.partners.filter((p) => p !== userId);

    await grantManager(channel, userId);

    touch();
    await flush();

    await interaction.reply({
      content: '👑 بقيت مالك الروم.',
      ephemeral: true
    });

    await refreshPanel(channel, room);
    return;
  }

  if (!isManager) {
    await interaction.reply({
      content: 'التحكم في الروم للمالك والشركاء بس.',
      ephemeral: true
    });
    return;
  }

  const everyone = channel.permissionOverwrites.cache.get(guild.id);
  const denied = (flag) => Boolean(everyone?.deny.has(flag));

  // ---------------- الأزرار ----------------
  if (id === 'vc:lock') {
    await interaction.deferUpdate();

    const nowLocked = !denied(P.Connect);

    if (nowLocked) await keepMembersAccess(channel);

    await channel.permissionOverwrites.edit(guild.id, {
      Connect: nowLocked ? false : null
    });

    await refreshPanel(channel, room, { locked: nowLocked });
    return;
  }

  if (id === 'vc:hide') {
    await interaction.deferUpdate();

    const nowHidden = !denied(P.ViewChannel);

    if (nowHidden) await keepMembersAccess(channel);

    await channel.permissionOverwrites.edit(guild.id, {
      ViewChannel: nowHidden ? false : null
    });

    await refreshPanel(channel, room, { hidden: nowHidden });
    return;
  }

  if (id === 'vc:chat') {
    await interaction.deferUpdate();

    const nowLocked = !denied(P.SendMessages);

    await channel.permissionOverwrites.edit(guild.id, {
      SendMessages: nowLocked ? false : null
    });

    await refreshPanel(channel, room, { chatLocked: nowLocked });
    return;
  }

  if (id === 'vc:rename') {
    await interaction.showModal(
      textModal('vc:rename_modal', 'تغيير اسم الروم', 'name', 'الاسم الجديد', {
        max: 90,
        value: channel.name.slice(0, 90)
      })
    );
    return;
  }

  if (id === 'vc:limit') {
    await interaction.showModal(
      textModal('vc:limit_modal', 'عدد الأعضاء', 'limit', 'الحد الأقصى (0 = بدون حد)', {
        max: 2,
        placeholder: '0 - 99'
      })
    );
    return;
  }

  if (id === 'vc:quality') {
    const maxKbps = Math.floor((guild.maximumBitrate ?? 96_000) / 1000);
    const options = [32, 64, 96, 128, 256, 384].filter((n) => n <= maxKbps);

    await interaction.reply({
      content: 'اختار جودة الصوت:',
      components: [
        new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId('vc:quality_pick')
            .setPlaceholder('الجودة')
            .addOptions(
              options.map((n) => ({
                label: `${n} kbps`,
                value: String(n),
                default: Math.round(channel.bitrate / 1000) === n
              }))
            )
        )
      ],
      ephemeral: true
    });
    return;
  }

  if (id === 'vc:permit') {
    await interaction.reply({
      content: 'اختار الأعضاء اللي هتسمح لهم يدخلوا الروم:',
      components: [userPicker('vc:permit_pick', 'اختار أعضاء', 5)],
      ephemeral: true
    });
    return;
  }

  if (id === 'vc:block') {
    await interaction.reply({
      content: 'اختار الأعضاء اللي هتمنعهم من الروم:',
      components: [userPicker('vc:block_pick', 'اختار أعضاء', 5)],
      ephemeral: true
    });
    return;
  }

  if (id === 'vc:kick') {
    await interaction.reply({
      content: 'اختار الأعضاء اللي هتطردهم من الروم:',
      components: [userPicker('vc:kick_pick', 'اختار أعضاء', 5)],
      ephemeral: true
    });
    return;
  }

  if (id === 'vc:partner' || id === 'vc:transfer') {
    if (!isOwner) {
      await interaction.reply({
        content: 'ده متاح للمالك بس.',
        ephemeral: true
      });
      return;
    }

    await interaction.reply({
      content: id === 'vc:partner'
        ? 'اختار شريك (لو هو شريك بالفعل هيتشال):'
        : 'اختار المالك الجديد:',
      components: [
        userPicker(
          id === 'vc:partner' ? 'vc:partner_pick' : 'vc:transfer_pick',
          'اختار عضو'
        )
      ],
      ephemeral: true
    });
    return;
  }

  if (id === 'vc:timer') {
    await interaction.deferReply({ ephemeral: true });

    await showTimerPanel({
      guild,
      channelId: channel.id,
      channel,
      client: interaction.client
    });

    await interaction.editReply('⏱️ اتبعتت لوحة التايمر في شات الروم.');
    return;
  }

  if (id === 'vc:delete') {
    if (!isOwner) {
      await interaction.reply({
        content: 'مسح الروم للمالك بس.',
        ephemeral: true
      });
      return;
    }

    await interaction.reply({
      content: '🗑️ الروم هتتمسح دلوقتي.',
      ephemeral: true
    });

    await removeRoom(guild, settings, channel.id);
    return;
  }

  // ---------------- النماذج ----------------
  if (id === 'vc:rename_modal') {
    const name = interaction.fields.getTextInputValue('name').trim();

    if (!name) {
      await interaction.reply({
        content: 'الاسم فاضي.',
        ephemeral: true
      });
      return;
    }

    const now = Date.now();
    const log = (renameLog.get(channel.id) ?? []).filter(
      (t) => now - t < RENAME_WINDOW_MS
    );

    if (log.length >= RENAME_LIMIT) {
      const waitMin = Math.ceil((RENAME_WINDOW_MS - (now - log[0])) / 60_000);

      await interaction.reply({
        content: `ديسكورد بيسمح بتغيير الاسم مرتين كل 10 دقايق. استنى ${waitMin} دقيقة.`,
        ephemeral: true
      });
      return;
    }

    log.push(now);
    renameLog.set(channel.id, log);

    await interaction.deferReply({ ephemeral: true });
    await channel.setName(name.slice(0, 100));
    await interaction.editReply('✅ تم تغيير الاسم.');

    await refreshPanel(channel, room);
    return;
  }

  if (id === 'vc:limit_modal') {
    const value = Number.parseInt(
      interaction.fields.getTextInputValue('limit'),
      10
    );

    if (!Number.isInteger(value) || value < 0 || value > 99) {
      await interaction.reply({
        content: 'اكتب رقم من 0 لـ 99.',
        ephemeral: true
      });
      return;
    }

    await interaction.deferReply({ ephemeral: true });
    await channel.setUserLimit(value);
    await interaction.editReply(
      value ? `✅ الحد بقى ${value}.` : '✅ اتشال الحد.'
    );

    await refreshPanel(channel, room);
    return;
  }

  // ---------------- القوائم ----------------
  if (id === 'vc:quality_pick') {
    const kbps = Number(interaction.values[0]);

    await channel.setBitrate(kbps * 1000);

    await interaction.update({
      content: `✅ الجودة بقت ${kbps} kbps.`,
      components: []
    });

    await refreshPanel(channel, room);
    return;
  }

  if (id === 'vc:permit_pick') {
    const ids = interaction.values;

    for (const uid of ids) {
      await channel.permissionOverwrites
        .edit(uid, {
          ViewChannel: true,
          Connect: true,
          SendMessages: true
        })
        .catch(() => {});
    }

    await interaction.update({
      content: `✅ اتسمح لـ ${mentionList(ids)}`,
      components: []
    });
    return;
  }

  if (id === 'vc:block_pick' || id === 'vc:kick_pick') {
    const blocking = id === 'vc:block_pick';
    const protectedIds = new Set([
      room.ownerId,
      userId,
      guild.members.me.id
    ]);

    const ids = interaction.values.filter((uid) => !protectedIds.has(uid));

    for (const uid of ids) {
      if (blocking) {
        await channel.permissionOverwrites
          .edit(uid, { ViewChannel: false, Connect: false })
          .catch(() => {});
      }

      await channel.members.get(uid)?.voice.disconnect().catch(() => {});
    }

    await interaction.update({
      content: ids.length
        ? `${blocking ? '⛔ اتمنع' : '🥾 اتطرد'}: ${mentionList(ids)}`
        : 'مينفعش تعمل كده على المالك أو على نفسك.',
      components: []
    });
    return;
  }

  if (id === 'vc:partner_pick') {
    if (!isOwner) return;

    const uid = interaction.values[0];
    const target = await guild.members.fetch(uid).catch(() => null);

    if (!target || target.user.bot || uid === room.ownerId) {
      await interaction.update({
        content: 'مينفعش تختار العضو ده.',
        components: []
      });
      return;
    }

    if (room.partners.includes(uid)) {
      room.partners = room.partners.filter((p) => p !== uid);
      await channel.permissionOverwrites.delete(uid).catch(() => {});

      await interaction.update({
        content: `تم إزالة <@${uid}> من الشركاء.`,
        components: []
      });
    } else if (room.partners.length >= MAX_PARTNERS) {
      await interaction.update({
        content: `أقصى عدد شركاء ${MAX_PARTNERS}.`,
        components: []
      });
      return;
    } else {
      room.partners.push(uid);
      await grantManager(channel, uid);

      await interaction.update({
        content: `🤝 <@${uid}> بقى شريك في الروم.`,
        components: []
      });
    }

    touch();
    await flush();

    await refreshPanel(channel, room);
    return;
  }

  if (id === 'vc:transfer_pick') {
    if (!isOwner) return;

    const uid = interaction.values[0];
    const target = await guild.members.fetch(uid).catch(() => null);

    if (!target || target.user.bot || uid === room.ownerId) {
      await interaction.update({
        content: 'مينفعش تختار العضو ده.',
        components: []
      });
      return;
    }

    const oldOwner = room.ownerId;

    room.ownerId = uid;
    room.partners = room.partners.filter((p) => p !== uid);

    if (!room.partners.includes(oldOwner)) room.partners.push(oldOwner);

    await grantManager(channel, uid);

    touch();
    await flush();

    await interaction.update({
      content: `👑 الملكية انتقلت لـ <@${uid}>، وأنت بقيت شريك.`,
      components: []
    });

    await refreshPanel(channel, room);
  }
}
