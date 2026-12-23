
import {
  Client,
  GatewayIntentBits,
  Events,
  REST,
  Routes
} from 'discord.js';

import {
  commands,
  handleCommand,
  onMessage,
  handleInteraction,
  resumeTimers
} from './src/levels.js';

import { flush } from './src/store.js';

const token = (process.env.DISCORD_TOKEN || '').trim();

if (!token) {
  console.error('[level-bot] DISCORD_TOKEN is not set.');
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates
  ]
});

client.once(Events.ClientReady, async (c) => {
  console.log(`[level-bot] online as ${c.user.tag}`);

  c.user.setActivity('the chat', { type: 3 });

  try {
    await new REST()
      .setToken(token)
      .put(Routes.applicationCommands(c.user.id), {
        body: commands
      });

    console.log('[level-bot] slash commands registered');
  } catch (err) {
    console.error('[level-bot] command registration error:', err.message);
  }

  try {
    await resumeTimers(client);
    console.log('[level-bot] study timers restored');
  } catch (err) {
    console.error('[level-bot] timer restore error:', err);
  }
});

client.on(Events.MessageCreate, async (message) => {
  try {
    await onMessage(message);
  } catch (err) {
    console.error('[level-bot] message error:', err);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      await handleCommand(interaction);
      return;
    }

    if (
      interaction.isButton() ||
      interaction.isStringSelectMenu()
    ) {
      await handleInteraction(interaction);
    }
  } catch (err) {
    console.error('[level-bot] interaction error:', err);

    const response = {
      content: 'حصل خطأ، حاول مرة تانية.',
      ephemeral: true
    };

    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(response).catch(() => {});
    } else {
      await interaction.reply(response).catch(() => {});
    }
  }
});

client.login(token).catch((error) => {
  console.error('[level-bot] Could not log in:', error.message);
  process.exit(1);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, async () => {
    await flush();
    client.destroy();
    process.exit(0);
  });
}
