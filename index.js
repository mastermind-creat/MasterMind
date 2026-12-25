'use strict';

require('dotenv').config();

const express = require('express');
const path = require('path');
const fs = require('fs');
const MastermindCreatLogger = require('./logger');
const settings = require('./settings');
const { loadCommands } = require('./commandHandler');
const {
  startBot,
  initDatabase,
  getBotState,
  getDashboardOverview,
  connectFromDashboard,
  shouldAutoStart,
} = require('./lib/bot');
const { updateSettings } = require('./database/settings');
const { updateAutoReadSettings } = require('./database/autoread');
const { updateAntiCallSettings } = require('./database/anticall');
const { updateAntiDeleteSettings } = require('./database/antidelete');
const { updateAutoStatusSettings } = require('./database/autostatus');
const {
  getAuthMode,
  handleClaimSetup,
  handleLogin,
  revokeToken,
  requireAuth,
} = require('./lib/dashboardAuth');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const publicDir = path.join(__dirname, 'public');

app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));
app.use(express.static(publicDir));

// Public minimal health & status (no secrets, QR, pairing code, or group data)
app.get('/health', async (_req, res) => {
  const botState = await getBotState();
  res.json({
    status: 'ok',
    botname: botState.botname,
    mode: botState.mode,
    botStatus: botState.status,
    connected: botState.connected,
    dbMode: botState.dbMode,
    aiConfigured: botState.aiConfigured,
    commandCount: botState.commandCount,
    sessionConfigured: botState.sessionConfigured,
  });
});

app.get('/api/status', async (_req, res) => {
  const botState = await getBotState();
  res.json(botState);
});

// Dashboard authentication routes
app.get('/api/auth/state', (_req, res) => {
  res.json({ mode: getAuthMode() });
});

app.post('/api/auth/setup', (req, res) => {
  const result = handleClaimSetup(req.body?.password);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ token: result.token });
});

app.post('/api/auth/login', (req, res) => {
  const ip = req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.ip || 'unknown';
  const result = handleLogin(req.body?.password, ip);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ token: result.token });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  revokeToken(req.authToken);
  res.json({ ok: true });
});

// Protected dashboard admin routes
app.get('/api/admin/overview', requireAuth, async (_req, res) => {
  try {
    const overview = await getDashboardOverview();
    res.json(overview);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/settings', requireAuth, async (req, res) => {
  try {
    const body = req.body || {};
    const mainUpdates = {};

    if (typeof body.mode === 'string' && ['public', 'private'].includes(body.mode.toLowerCase())) {
      mainUpdates.mode = body.mode.toLowerCase();
    }
    if (typeof body.prefix === 'string' && body.prefix.trim().length <= 5) {
      const p = body.prefix.trim();
      mainUpdates.prefix = ['none', 'off', 'null'].includes(p.toLowerCase()) ? '' : p;
    }
    if (typeof body.botname === 'string') {
      const n = body.botname.trim().slice(0, 60);
      if (n) mainUpdates.botname = n;
    }

    if (Object.keys(mainUpdates).length) {
      await updateSettings(mainUpdates);
    }
    if (typeof body.autoread === 'boolean') {
      await updateAutoReadSettings({ status: body.autoread });
    }
    if (typeof body.anticall === 'boolean') {
      await updateAntiCallSettings({ status: body.anticall });
    }
    if (typeof body.antidelete === 'boolean') {
      await updateAntiDeleteSettings({ status: body.antidelete });
    }
    if (typeof body.autostatusView === 'boolean') {
      await updateAutoStatusSettings({ autoviewStatus: body.autostatusView ? 'true' : 'false' });
    }
    if (typeof body.autostatusLike === 'boolean') {
      await updateAutoStatusSettings({ autoLikeStatus: body.autostatusLike ? 'true' : 'false' });
    }

    const overview = await getDashboardOverview();
    res.json(overview);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/bot/connect', requireAuth, async (req, res) => {
  try {
    const pairNumber = req.body?.pairNumber ? String(req.body.pairNumber) : '';
    const state = await connectFromDashboard(pairNumber);
    res.json({ ok: true, state });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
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
  MastermindCreatLogger.info(`Loaded ${loaded.length} local command module(s). (DB: ${settings.dbMode})`);

  app.listen(PORT, HOST, () => {
    MastermindCreatLogger.info(`Server Running on Port: ${PORT}`);
  });

  if (shouldAutoStart()) {
    startBot().catch((err) => {
      MastermindCreatLogger.error('Bot startup error', err);
    });
  } else {
    MastermindCreatLogger.warning(
      'Bot is in standby mode. Use the web dashboard or set SESSION, PAIR_NUMBER, or ENABLE_BOT=true to connect.'
    );
  }
}

bootstrap().catch((err) => {
  MastermindCreatLogger.error('Fatal bootstrap error', err);
  process.exit(1);
});