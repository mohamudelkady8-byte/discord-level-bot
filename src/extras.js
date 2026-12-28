import { handleExamCommand, examCommand, startExamReminders } from './exams.js';
import {
  handleRoleShopCommand,
  handleRoleShopInteraction,
  roleShopCommand
} from './roleShop.js';
import { handlePanelCommand, handlePanelInteraction, panelCommand } from './panel.js';
import { handleSetupRoles, setupRolesCommand } from './setupRoles.js';
import { addCoinsCommand, handleAddCoins } from './ownerCoins.js';
import { handleShopInteraction, openShopFromCommand, shopCommand } from './shop.js';
import { handleTodoCommand, handleTodoInteraction, todoCommand } from './todo.js';

export const extraCommands = [shopCommand, roleShopCommand, examCommand, todoCommand, panelCommand, setupRolesCommand, addCoinsCommand];

export { openShopFromMessage } from './shop.js';
export { openTodoFromMessage } from './todo.js';
export { openRoleShopFromMessage } from './roleShop.js';

// بيرجّع true لو الأمر بتاع واحد من الإضافات دي
export async function handleExtraCommand(interaction, settings) {
  switch (interaction.commandName) {
    case 'shop':
      await openShopFromCommand(interaction, settings);
      return true;
    case 'roleshop':
      await handleRoleShopCommand(interaction, settings);
      return true;
    case 'exam':
      await handleExamCommand(interaction, settings);
      return true;
    case 'todo':
      await handleTodoCommand(interaction, settings);
      return true;
    case 'setuproles':
      await handleSetupRoles(interaction, settings);
      return true;
    case 'addcoins':
      await handleAddCoins(interaction, settings);
      return true;
    case 'panel':
      await handlePanelCommand(interaction);
      return true;
    default:
      return false;
  }
}

let hooked = false;

// الأزرار والقوائم والنماذج بتاعت المتجر والمهام + تذكير الامتحانات
export function hookExtras(client) {
  if (hooked) return;
  hooked = true;

  startExamReminders(client);

  client.on('interactionCreate', async (interaction) => {
    const id = interaction.customId;

    if (!id || !interaction.guildId) return;

    try {
      if (id.startsWith('shop:')) await handleShopInteraction(interaction);
      else if (id.startsWith('todo:')) await handleTodoInteraction(interaction);
      else if (id.startsWith('rshop:')) await handleRoleShopInteraction(interaction);
      else if (id.startsWith('panel:')) await handlePanelInteraction(interaction);
    } catch (err) {
      console.error('[level-bot] extras interaction error:', err);

      const response = { content: 'حصل خطأ، جرّب تاني.', ephemeral: true };

      if (interaction.deferred || interaction.replied) {
        await interaction.followUp(response).catch(() => {});
      } else {
        await interaction.reply(response).catch(() => {});
      }
    }
  });
}
