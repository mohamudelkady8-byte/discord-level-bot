import { randomBytes } from 'node:crypto';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle
} from 'discord.js';
import { flush, getGuild, touch } from './store.js';
import { dayKey, getMember } from './helpers.js';
import { TASK_COINS, TASK_COINS_DAILY_CAP, addCoins } from './economy.js';
import { cleanupTodos } from './studyData.js';

const MAX_TASKS = 10;

export const todoCommand = new SlashCommandBuilder()
  .setName('todo')
  .setDescription('Your daily to-do list')
  .addSubcommand((sub) =>
    sub.setName('show').setDescription('Show your list')
  )
  .addSubcommand((sub) =>
    sub.setName('add')
      .setDescription('Add a task')
      .addStringOption((option) =>
        option.setName('task')
          .setDescription('The task')
          .setRequired(true)
          .setMaxLength(80)
      )
  );

function addTask(member, text) {
  const list = cleanupTodos(member);

  if (list.length >= MAX_TASKS) return false;

  list.push({
    id: randomBytes(4).toString('hex'),
    text: text.trim().replace(/\s+/g, ' ').slice(0, 80),
    done: false,
    doneDay: null,
    rewarded: false
  });

  return true;
}

export function buildTodo(member, userId) {
  const list = cleanupTodos(member);
  const done = list.filter((task) => task.done).length;

  const embed = new EmbedBuilder()
    .setColor(0x22c55e)
    .setTitle('📝 مهام النهاردة')
    .setDescription(
      list.length
        ? list.map((task) => (task.done ? `☑️ ~~${task.text}~~` : `⬜ ${task.text}`)).join('\n')
        : 'مفيش مهام لسه. اضغط **➕ إضافة**.'
    )
    .setFooter({
      text:
        `منجز ${done}/${list.length} • 🪙 +${TASK_COINS} لكل مهمة (لحد ${TASK_COINS_DAILY_CAP} في اليوم) • رصيدك ${(member.coins ?? 0).toLocaleString('en-US')}`
    });

  const components = [];

  if (list.length) {
    components.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`todo:toggle:${userId}`)
          .setPlaceholder('علّم مهمة (منجزة / غير منجزة)')
          .addOptions(
            list.map((task) => ({
              label: `${task.done ? '☑️' : '⬜'} ${task.text}`.slice(0, 100),
              value: task.id
            }))
          )
      )
    );
  }

  components.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`todo:add:${userId}`)
        .setLabel('إضافة')
        .setEmoji('➕')
        .setStyle(ButtonStyle.Success)
        .setDisabled(list.length >= MAX_TASKS),
      new ButtonBuilder()
        .setCustomId(`todo:clear:${userId}`)
        .setLabel('مسح المنجز')
        .setEmoji('🧹')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(!done)
    )
  );

  return { embeds: [embed], components };
}

export async function openTodoFromMessage(message, settings) {
  const member = getMember(settings, message.author.id);

  await message.reply({
    ...buildTodo(member, message.author.id),
    allowedMentions: { repliedUser: false }
  });
}

export async function handleTodoCommand(interaction, settings) {
  const member = getMember(settings, interaction.user.id);

  if (interaction.options.getSubcommand() === 'add') {
    const ok = addTask(member, interaction.options.getString('task'));

    touch();
    await flush();

    if (!ok) {
      await interaction.reply({
        content: `أقصى عدد مهام ${MAX_TASKS}. خلّص شوية الأول.`,
        ephemeral: true
      });
      return;
    }
  }

  await interaction.reply({
    ...buildTodo(member, interaction.user.id),
    ephemeral: true
  });
}

export async function handleTodoInteraction(interaction) {
  const [, action, ownerId] = interaction.customId.split(':');

  if (interaction.user.id !== ownerId) {
    await interaction.reply({
      content: 'دي قايمة عضو تاني. اكتب `مهام` عشان تفتح قايمتك.',
      ephemeral: true
    });
    return;
  }

  const settings = await getGuild(interaction.guildId);
  const member = getMember(settings, ownerId);

  if (action === 'add') {
    await interaction.showModal(
      new ModalBuilder()
        .setCustomId(`todo:addmodal:${ownerId}`)
        .setTitle('مهمة جديدة')
        .addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('task')
              .setLabel('اكتب المهمة')
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
              .setMaxLength(80)
          )
        )
    );
    return;
  }

  if (action === 'addmodal') {
    addTask(member, interaction.fields.getTextInputValue('task'));
  } else if (action === 'clear') {
    member.todos = cleanupTodos(member).filter((task) => !task.done);
  } else if (action === 'toggle') {
    const task = cleanupTodos(member).find((t) => t.id === interaction.values[0]);

    if (task && !task.done) {
      const today = dayKey();

      task.done = true;
      task.doneDay = today;

      if (!task.rewarded) {
        if (member.taskCoins.day !== today) member.taskCoins = { day: today, n: 0 };

        if (member.taskCoins.n + TASK_COINS <= TASK_COINS_DAILY_CAP) {
          member.taskCoins.n += TASK_COINS;
          addCoins(member, TASK_COINS);
          task.rewarded = true;
        }
      }
    } else if (task) {
      task.done = false;
      task.doneDay = null;
    }
  }

  touch();
  await flush();

  const payload = buildTodo(member, ownerId);

  if (interaction.isFromMessage?.()) {
    await interaction.update(payload);
  } else {
    await interaction.reply({ ...payload, ephemeral: true });
  }
}
