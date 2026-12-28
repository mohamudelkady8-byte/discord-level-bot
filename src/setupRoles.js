import { PermissionFlagsBits as P, SlashCommandBuilder } from 'discord.js';
import { flush, touch } from './store.js';

// من الأرخص للأغلى. كل رول بتاخد مميزات اللي قبلها + الجديد بتاعها
const TIERS = [
  { name: '🌱 Beginner', old: '🌱 مبتدئ', price: 1000, color: 0x95d5b2, add: ['ChangeNickname'] },
  { name: '⚡ Active', old: '⚡ نشيط', price: 2500, color: 0x48cae4, add: ['EmbedLinks', 'AttachFiles'] },
  { name: '🔥 Hardworker', old: '🔥 مجتهد', price: 5000, color: 0xf77f00, add: ['UseExternalEmojis', 'UseExternalStickers'] },
  { name: '💎 Pro', old: '💎 محترف', price: 9000, color: 0x4361ee, add: ['CreatePublicThreads', 'SendVoiceMessages'], hoist: true },
  { name: '🌌 Legend', old: '🌌 أسطورة', price: 14000, color: 0x9d4edd, add: ['Stream', 'UseSoundboard'], hoist: true },
  { name: '🐉 Study Beast', old: '🐉 وحش المذاكرة', price: 19000, color: 0xd90429, add: ['UseExternalSounds', 'UseEmbeddedActivities'], hoist: true },
  { name: '👑 Server King', old: '👑 ملك السيرفر', price: 25000, color: 0xffd60a, add: ['CreatePrivateThreads', 'SendPolls'], hoist: true },
  { name: '🏆 Eternal Legend', old: '🏆 الأسطورة الخالدة', price: 30000, color: 0xff4d9d, add: ['PrioritySpeaker', 'CreateEvents'], hoist: true }
];

export const setupRolesCommand = new SlashCommandBuilder()
  .setName('setuproles')
  .setDescription('Create the shop roles (admins)')
  .setDefaultMemberPermissions(P.ManageGuild);

export async function handleSetupRoles(interaction, settings) {
  if (!interaction.memberPermissions?.has(P.ManageGuild)) {
    await interaction.reply({ content: 'الأمر ده للمشرفين بس.', ephemeral: true });
    return;
  }

  await interaction.deferReply({ ephemeral: true });

  const guild = interaction.guild;
  const me = await guild.members.fetchMe();

  if (!me.permissions.has(P.ManageRoles)) {
    await interaction.editReply('البوت محتاج صلاحية **Manage Roles** الأول.');
    return;
  }

  await guild.roles.fetch();
  settings.roleShop ??= [];

  // كل رول جديدة بتتحط تحت، فبنبدأ بالأغلى عشان يفضل فوق
  const perms = [];
  const tiers = TIERS.map((tier) => {
    perms.push(...tier.add);
    // البوت مايقدرش يدّي صلاحية هو مش معاه
    return { ...tier, perms: perms.filter((p) => P[p] && me.permissions.has(P[p])) };
  }).reverse();

  const done = [];

  try {
    for (const tier of tiers) {
      // لو الرول اتعملت قبل كده بالاسم العربي، بنغيّر اسمها بدل ما نعمل نسخة تانية
      const existing = guild.roles.cache.find((r) => r.name === tier.name || r.name === tier.old);

      if (existing && existing.name !== tier.name) await existing.setName(tier.name);

      const role =
        existing ??
        (await guild.roles.create({
          name: tier.name,
          color: tier.color,
          hoist: Boolean(tier.hoist),
          permissions: tier.perms.map((p) => P[p]),
          reason: 'Role shop setup'
        }));

      const entry = settings.roleShop.find((e) => e.roleId === role.id);

      if (entry) entry.price = tier.price;
      else if (settings.roleShop.length < 25) {
        settings.roleShop.push({ roleId: role.id, price: tier.price });
      }

      done.push(`<@&${role.id}>`);
    }
  } catch (err) {
    console.error('[level-bot] setup roles error:', err);
  }

  settings.roleShop.sort((a, b) => a.price - b.price);
  touch();
  await flush();

  await interaction.editReply(
    done.length === TIERS.length
      ? `✅ الرولات اتعملت واتضافت في المتجر:\n${done.reverse().join('\n')}`
      : `اتعمل ${done.length} من ${TIERS.length} بس. راجع صلاحيات البوت وجرّب الأمر تاني.`
  );
}
