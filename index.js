'use strict';

require('dotenv').config();

const express = require('express');
const path = require('path');
const fs = require('fs');
const MastermindCreatLogger = require('./logger');
const settings = require('./settings');
const { loadCommands } = require('./commandHandler');
const { startBot, initDatabase, getBotState, shouldAutoStart } = require('./lib/bot');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const publicDir = path.join(__dirname, 'public');

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(publicDir));

app.get('/health', async (_req, res) => {
  const botState = await getBotState();
  res.json({
    status: 'ok',
    botname: botState.botname,
    mode: botState.mode,
    botStatus: botState.status,
    connected: botState.connected,
    commandCount: botState.commandCount,
    sessionConfigured: botState.sessionConfigured,
  });
});

app.get('/api/status', async (_req, res) => {
  const botState = await getBotState();
  res.json(botState);
});

app.get('/', (_req, res) => {
  const indexPath = path.join(publicDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    return res.sendFile(indexPath);
  }
  return res.status(200).send(`${settings.botBotname} is running.`);
});

async function bootstrap() {
  await initDatabase();
  const loaded = loadCommands();
  MastermindCreatLogger.info(`Loaded ${loaded.length} local command module(s).`);

  app.listen(PORT, HOST, () => {
    MastermindCreatLogger.info(`Server Running on Port: ${PORT}`);
  });

  if (shouldAutoStart()) {
    startBot().catch((err) => {
      MastermindCreatLogger.error('Bot startup error', err);
    });
  } else {
    MastermindCreatLogger.warning(
      'Bot is in standby mode. Set SESSION, PAIR_NUMBER, or ENABLE_BOT=true (for QR login) to connect to WhatsApp.'
    );
  }
}

bootstrap().catch((err) => {
  MastermindCreatLogger.error('Fatal bootstrap error', err);
  process.exit(1);
});