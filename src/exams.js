import {
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder
} from 'discord.js';
import { flush, getGuild, touch } from './store.js';
import { TIMEZONE, dayKey, getMember } from './helpers.js';
import { parseExamDate, sortedExams } from './studyData.js';

const MAX_EXAMS = 8;

export const examCommand = new SlashCommandBuilder()
  .setName('exam')
  .setDescription('Exam countdown')
  .addSubcommand((sub) =>
    sub.setName('add')
      .setDescription('Add an exam')
      .addStringOption((option) =>
        option.setName('subject')
          .setDescription('Subject name')
          .setRequired(true)
          .setMaxLength(40)
      )
      .addStringOption((option) =>
        option.setName('date')
          .setDescription('Date, like 2027-01-15 or 15/1')
          .setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub.setName('list').setDescription('Your upcoming exams')
  )
  .addSubcommand((sub) =>
    sub.setName('remove')
      .setDescription('Remove an exam')
      .addIntegerOption((option) =>
        option.setName('number')
          .setDescription('Number from /exam list')
          .setRequired(true)
          .setMinValue(1)
          .setMaxValue(MAX_EXAMS)
      )
  )
  .addSubcommand((sub) =>
    sub.setName('channel')
      .setDescription('Channel for the daily 9 AM exam reminder (admins)')
      .addChannelOption((option) =>
        option.setName('channel')
          .setDescription('Leave empty to turn the reminder off')
          .addChannelTypes(ChannelType.GuildText)
      )
  );

function dayText(days) {
  if (days === 0) return '**النهاردة!** 🔥';
  if (days === 1) return '**بكرة**';

  return `**${days}** يوم`;
}

function listEmbed(member) {
  const exams = sortedExams(member);

  return new EmbedBuilder()
    .setColor(0xf59e0b)
    .setTitle('📅 امتحاناتك الجاية')
    .setDescription(
      exams.length
        ? exams
            .map((exam, i) => `${i + 1}. **${exam.subject}** • ${exam.date} • باقي ${dayText(exam.days)}`)
            .join('\n')
        : 'مفيش امتحانات. ضيف واحد بـ `/exam add`.'
    );
}

export async function handleExamCommand(interaction, settings) {
  const sub = interaction.options.getSubcommand();

  if (sub === 'channel') {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({
        content: 'الأمر ده للمشرفين بس.',
        ephemeral: true
      });
      return;
    }

    const channel = interaction.options.getChannel('channel');

    settings.examChannelId = channel?.id ?? null;
    touch();
    await flush();

    await interaction.reply({
      content: channel
        ? `✅ هبعت تذكير الامتحانات كل يوم 9 الصبح في <#${channel.id}>.`
        : 'التذكير اليومي اتقفل.',
      ephemeral: true
    });
    return;
  }

  const member = getMember(settings, interaction.user.id);

  member.exams = member.exams.filter((exam) => exam.date >= dayKey());

  if (sub === 'add') {
    const subject = interaction.options.getString('subject').trim();
    const date = parseExamDate(interaction.options.getString('date'));

    if (!date) {
      await interaction.reply({
        content: 'التاريخ مش مفهوم أو عدّى. اكتبه زي `2027-01-15` أو `15/1/2027` أو `15/1`.',
        ephemeral: true
      });
      return;
    }

    if (member.exams.length >= MAX_EXAMS) {
      await interaction.reply({
        content: `أقصى عدد امتحانات ${MAX_EXAMS}. امسح واحد بـ \`/exam remove\`.`,
        ephemeral: true
      });
      return;
    }

    member.exams.push({ subject, date });
    touch();
    await flush();

    await interaction.reply({
      embeds: [listEmbed(member)],
      content: `✅ اتضاف: **${subject}** يوم ${date}`,
      ephemeral: true
    });
    return;
  }

  if (sub === 'remove') {
    const index = interaction.options.getInteger('number') - 1;
    const target = sortedExams(member)[index];

    if (!target) {
      await interaction.reply({
        content: 'الرقم ده مش موجود في قايمتك.',
        ephemeral: true
      });
      return;
    }

    member.exams = member.exams.filter(
      (exam) => !(exam.subject === target.subject && exam.date === target.date)
    );
    touch();
    await flush();

    await interaction.reply({
      content: `🗑️ اتمسح: **${target.subject}**`,
      embeds: [listEmbed(member)],
      ephemeral: true
    });
    return;
  }

  await interaction.reply({ embeds: [listEmbed(member)], ephemeral: true });
}

// ---------------------------------------------------------------------
// تذكير يومي الساعة 9 الصبح (بتوقيت القاهرة) في القناة اللي المشرف يحددها
// ---------------------------------------------------------------------
function cairoHour() {
  return Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: TIMEZONE,
      hour: '2-digit',
      hour12: false
    }).format(new Date())
  );
}

async function sendReminders(client) {
  if (cairoHour() !== 9) return;

  const today = dayKey();

  for (const guild of client.guilds.cache.values()) {
    const settings = await getGuild(guild.id);

    if (!settings.examChannelId || settings.examLastSent === today) continue;

    const lines = [];

    for (const [userId, member] of Object.entries(settings.members ?? {})) {
      for (const exam of sortedExams(member)) {
        if (exam.days <= 14) {
          lines.push({ days: exam.days, text: `<@${userId}> • **${exam.subject}** • باقي ${dayText(exam.days)}` });
        }
      }
    }

    settings.examLastSent = today;
    touch();
    await flush();

    if (!lines.length) continue;

    const channel = await client.channels
      .fetch(settings.examChannelId)
      .catch(() => null);

    if (!channel) continue;

    lines.sort((a, b) => a.days - b.days);

    await channel.send({
      embeds: [
        new EmbedBuilder()
          .setColor(0xf59e0b)
          .setTitle('📅 تذكير الامتحانات')
          .setDescription(lines.slice(0, 20).map((line) => line.text).join('\n'))
          .setFooter({ text: 'ذاكروا وربنا يوفقكم ✨' })
      ],
      allowedMentions: { parse: [] }
    }).catch(() => {});
  }
}

export function startExamReminders(client) {
  setInterval(() => {
    sendReminders(client).catch((err) => {
      console.error('[level-bot] exam reminder error:', err);
    });
  }, 60_000).unref();
}
