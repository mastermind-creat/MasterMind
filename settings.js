const fs = require('fs-extra');
const path = require('path');

if (fs.existsSync('set.env')) {
    require('dotenv').config({ path: __dirname + '/set.env' });
}

const session = process.env.SESSION || '';
const dev = process.env.OWNER_NUMBER || '254748387614';

const waUsername = process.env.WHATSAPP_USERNAME || 'mastermindcreat';

const devUsernames = (process.env.DEV_USERNAMES
    ? process.env.DEV_USERNAMES.split(',').map(u => u.trim().replace(/^@/, '').toLowerCase())
    : ['mastermindcreat', 'veske_rs']
);

const autostatusAutoviewStatus = process.env.AUTOVIEW_STATUS || 'true';
const autostatusAutoLikeStatus = process.env.AUTOLIKE_STATUS || 'false';
const autostatusAutoReplyStatus = process.env.AUTOREPLY_STATUS || 'false';
const autostatusStatusReplyText = process.env.STATUS_REPLY_TEXT || '✅ Status Viewed By MastermindCreat';
const autostatusStatusLikeEmojis = process.env.STATUS_LIKE_EMOJIS || '🫟,🫟';

const noPrefixWords = ['none', 'null', 'nil', 'off', 'empty', 'no', 'noprefix'];
const rawPrefix = (process.env.PREFIX || '').trim();
const botPrefix = noPrefixWords.includes(rawPrefix.toLowerCase()) ? '' : (rawPrefix || '.');
const botAuthor = process.env.OWNER_NAME || "MastermindCreat";
const botexpiration = process.env.BOT_EXPIRATION_DATE || "11/03/2040";
const botUrl = process.env.BOT_PIC || "https://u.pone.rs/yoomrmfa.jpeg";
const botGurl = process.env.BOT_GURL || "https://github.com/mastermind-creat/MasterBot";
const botTimezone = process.env.BOT_TIMEZONE || "Africa/Nairobi";
const botBotname = process.env.BOTNAME || "MastermindCreat";
const botPackname = process.env.BOT_PACKNAME || "MastermindCreat";
const botMode = process.env.BOT_MODE || "public";
const botSessionName = process.env.BOT_SESSION_NAME || "mastermindcreat";
const autosocialdownload = process.env.AUTO_SOCIAL_DOWNLOAD || "false";
const autogreytick = String(process.env.AUTO_GREY_TICK || 'false').toLowerCase() === 'true';

const { createMockDatabase } = require('./lib/mockDatabase');

function canResolve(modName) {
  try {
    require.resolve(modName);
    return true;
  } catch (_) {
    return false;
  }
}

function createDatabase() {
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  const isPostgresUrl = /^postgres(ql)?:\/\//i.test(dbUrl);
  const useSqliteFlag = String(process.env.USE_SQLITE || '').toLowerCase() === 'true';
  const isSqliteUrl = Boolean(dbUrl && (dbUrl.endsWith('.db') || dbUrl.endsWith('.sqlite') || dbUrl.startsWith('sqlite:')));

  if (isPostgresUrl && canResolve('pg')) {
    const { Sequelize } = require('sequelize');
    const useSsl = String(process.env.DB_SSL || 'true').toLowerCase() !== 'false';
    const seq = new Sequelize(dbUrl, {
      dialect: 'postgres',
      protocol: 'postgres',
      dialectOptions: useSsl ? { ssl: { require: true, rejectUnauthorized: false } } : {},
      logging: false,
    });
    return { database: seq, dbMode: 'postgres' };
  }

  if ((useSqliteFlag || isSqliteUrl) && canResolve('sqlite3')) {
    const { Sequelize } = require('sequelize');
    const storagePath = dbUrl ? dbUrl.replace(/^sqlite:(\/\/)?/, '') : path.join(__dirname, 'database.db');
    const seq = new Sequelize({
      dialect: 'sqlite',
      storage: storagePath,
      logging: false,
    });
    return { database: seq, dbMode: 'sqlite' };
  }

  if (isPostgresUrl && !canResolve('pg')) {
    console.warn('[Database] DATABASE_URL points to PostgreSQL but "pg" is not installed — using in-memory store.');
  } else if ((useSqliteFlag || isSqliteUrl) && !canResolve('sqlite3')) {
    console.warn('[Database] SQLite requested but "sqlite3" is not installed — using in-memory store.');
  }
  return { database: createMockDatabase(), dbMode: 'memory' };
}

const { database, dbMode } = createDatabase();

module.exports = {
  database,
  dbMode,
  dev,
  session,
  waUsername,
  devUsernames,
  autostatusAutoviewStatus,
  autostatusAutoLikeStatus,
  autostatusAutoReplyStatus,
  autostatusStatusReplyText,
  autostatusStatusLikeEmojis,
  botPrefix,
  noPrefixWords,
  botAuthor,
  autosocialdownload,
  botUrl,
  botGurl,
  botTimezone,
  botBotname,
  botexpiration,
  botPackname,
  botMode,
  botSessionName,
  autogreytick
};
