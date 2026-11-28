const fs = require("fs");
const path = require("path");
const http = require("http");
const {
  Client,
  GatewayIntentBits,
  Events,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType
} = require("discord.js");

const port = process.env.PORT || 3000;
http
  .createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Vexel bot is online");
  })
  .listen(port, () => console.log(`[HTTP_SERVER] Listening on ${port}`));

const CONFIG = {
  token: process.env.BOT_TOKEN || process.env.DISCORD_TOKEN || "",
  clientId: process.env.CLIENT_ID || "",
  guildId: process.env.GUILD_ID || "",
  prefix: process.env.PREFIX || "!",
  currencyName: process.env.CURRENCY_NAME || "Vex",
  dailyAmount: Number(process.env.DAILY_AMOUNT || 250),
  dataDir: path.join(__dirname, "vexel_data"),
  dbFile: path.join(__dirname, "vexel_data", "database.json")
};

fs.mkdirSync(CONFIG.dataDir, { recursive: true });

function defaultDb() {
  return {
    users: {},
    guilds: {}
  };
}

if (!fs.existsSync(CONFIG.dbFile)) {
  fs.writeFileSync(CONFIG.dbFile, JSON.stringify(defaultDb(), null, 2), "utf8");
}

function readDb() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG.dbFile, "utf8"));
    return {
      users: raw && typeof raw.users === "object" ? raw.users : {},
      guilds: raw && typeof raw.guilds === "object" ? raw.guilds : {}
    };
  } catch {
    return defaultDb();
  }
}

function writeDb(db) {
  fs.writeFileSync(CONFIG.dbFile, JSON.stringify(db, null, 2), "utf8");
}

function getUserRecord(db, userId) {
  if (!db.users[userId]) {
    db.users[userId] = {
      balance: 0,
      bank: 0,
      xp: 0,
      messages: 0,
      lastDaily: 0,
      warns: []
    };
  }
  if (!Array.isArray(db.users[userId].warns)) db.users[userId].warns = [];
  if (!Number.isFinite(Number(db.users[userId].bank))) db.users[userId].bank = 0;
  return db.users[userId];
}

function getGuildRecord(db, guildId) {
  if (!db.guilds[guildId]) {
    db.guilds[guildId] = {
      welcomeChannelId: "",
      welcomeText: "Welcome {user} to {guild}!",
      leaveChannelId: "",
      leaveText: "{user} left {guild}."
    };
  }
  return db.guilds[guildId];
}

function formatCoins(amount) {
  return `${Number(amount || 0).toLocaleString("en-US")} ${CONFIG.currencyName}`;
}

function calcLevel(xp) {
  return Math.floor(Math.sqrt(Number(xp || 0) / 25)) + 1;
}

const commands = [
  new SlashCommandBuilder().setName("balance").setDescription(`Check ${CONFIG.currencyName} balance`).addUserOption((o) => o.setName("user").setDescription("User")).toJSON(),
  new SlashCommandBuilder().setName("daily").setDescription(`Claim daily ${CONFIG.currencyName}`).toJSON(),
  new SlashCommandBuilder().setName("transfer").setDescription(`Transfer ${CONFIG.currencyName} to a user`).addUserOption((o) => o.setName("user").setDescription("Recipient").setRequired(true)).addIntegerOption((o) => o.setName("amount").setDescription("Amount").setMinValue(1).setRequired(true)).toJSON(),
  new SlashCommandBuilder().setName("deposit").setDescription(`Deposit ${CONFIG.currencyName} into bank`).addIntegerOption((o) => o.setName("amount").setDescription("Amount").setMinValue(1).setRequired(true)).toJSON(),
  new SlashCommandBuilder().setName("withdraw").setDescription(`Withdraw ${CONFIG.currencyName} from bank`).addIntegerOption((o) => o.setName("amount").setDescription("Amount").setMinValue(1).setRequired(true)).toJSON(),
  new SlashCommandBuilder().setName("rob").setDescription(`Try to rob ${CONFIG.currencyName} from a user`).addUserOption((o) => o.setName("user").setDescription("Target").setRequired(true)).toJSON(),
  new SlashCommandBuilder().setName("bet").setDescription(`Bet ${CONFIG.currencyName} on coinflip`).addIntegerOption((o) => o.setName("amount").setDescription("Amount").setMinValue(1).setRequired(true)).addStringOption((o) => o.setName("side").setDescription("heads or tails").setRequired(true).addChoices({ name: "Heads", value: "heads" }, { name: "Tails", value: "tails" })).toJSON(),
  new SlashCommandBuilder().setName("top").setDescription(`Top ${CONFIG.currencyName} leaderboard`).toJSON(),
  new SlashCommandBuilder().setName("profile").setDescription("User profile, balance, bank, level and messages").addUserOption((o) => o.setName("user").setDescription("User")).toJSON(),
  new SlashCommandBuilder().setName("give-coins").setDescription(`Add ${CONFIG.currencyName} to user (Admin)`).addUserOption((o) => o.setName("user").setDescription("User").setRequired(true)).addIntegerOption((o) => o.setName("amount").setDescription("Amount").setMinValue(1).setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName("take-coins").setDescription(`Remove ${CONFIG.currencyName} from user (Admin)`).addUserOption((o) => o.setName("user").setDescription("User").setRequired(true)).addIntegerOption((o) => o.setName("amount").setDescription("Amount").setMinValue(1).setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName("warn").setDescription("Warn a member").addUserOption((o) => o.setName("user").setDescription("User").setRequired(true)).addStringOption((o) => o.setName("reason").setDescription("Reason")).setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers).toJSON(),
  new SlashCommandBuilder().setName("warnings").setDescription("View warnings of a member").addUserOption((o) => o.setName("user").setDescription("User").setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers).toJSON(),
  new SlashCommandBuilder().setName("clear-warns").setDescription("Clear warnings of a member").addUserOption((o) => o.setName("user").setDescription("User").setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers).toJSON(),
  new SlashCommandBuilder().setName("timeout").setDescription("Timeout a member in minutes").addUserOption((o) => o.setName("user").setDescription("User").setRequired(true)).addIntegerOption((o) => o.setName("minutes").setDescription("Minutes").setMinValue(1).setMaxValue(40320).setRequired(true)).addStringOption((o) => o.setName("reason").setDescription("Reason")).setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers).toJSON(),
  new SlashCommandBuilder().setName("untimeout").setDescription("Remove timeout from a member").addUserOption((o) => o.setName("user").setDescription("User").setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers).toJSON(),
  new SlashCommandBuilder().setName("kick").setDescription("Kick a member").addUserOption((o) => o.setName("user").setDescription("User").setRequired(true)).addStringOption((o) => o.setName("reason").setDescription("Reason")).setDefaultMemberPermissions(PermissionFlagsBits.KickMembers).toJSON(),
  new SlashCommandBuilder().setName("ban").setDescription("Ban a member").addUserOption((o) => o.setName("user").setDescription("User").setRequired(true)).addStringOption((o) => o.setName("reason").setDescription("Reason")).setDefaultMemberPermissions(PermissionFlagsBits.BanMembers).toJSON(),
  new SlashCommandBuilder().setName("clear").setDescription("Delete recent messages (1-100)").addIntegerOption((o) => o.setName("count").setDescription("Count").setMinValue(1).setMaxValue(100).setRequired(true)).setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages).toJSON(),
  new SlashCommandBuilder().setName("lock").setDescription("Lock current channel").setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels).toJSON(),
  new SlashCommandBuilder().setName("unlock").setDescription("Unlock current channel").setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels).toJSON(),
  new SlashCommandBuilder().setName("set-welcome").setDescription("Set welcome channel & message").addChannelOption((o) => o.setName("channel").setDescription("Channel").addChannelTypes(ChannelType.GuildText).setRequired(true)).addStringOption((o) => o.setName("message").setDescription("Use {user} and {guild}")).setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName("set-leave").setDescription("Set leave channel & message").addChannelOption((o) => o.setName("channel").setDescription("Channel").addChannelTypes(ChannelType.GuildText).setRequired(true)).addStringOption((o) => o.setName("message").setDescription("Use {user} and {guild}")).setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON(),
  new SlashCommandBuilder().setName("userinfo").setDescription("Info about a user").addUserOption((o) => o.setName("user").setDescription("User")).toJSON(),
  new SlashCommandBuilder().setName("serverinfo").setDescription("Info about this server").toJSON(),
  new SlashCommandBuilder().setName("avatar").setDescription("Show user avatar").addUserOption((o) => o.setName("user").setDescription("User")).toJSON(),
  new SlashCommandBuilder().setName("ping").setDescription("Bot latency").toJSON()
];

async function registerSlashCommands(appId) {
  if (!CONFIG.token || !appId) return;
  const rest = new REST({ version: "10" }).setToken(CONFIG.token);
  try {
    if (CONFIG.guildId) {
      await rest.put(Routes.applicationGuildCommands(appId, CONFIG.guildId), { body: commands });
    } else {
      await rest.put(Routes.applicationCommands(appId), { body: commands });
    }
    console.log("[SLASH_READY] Registered", commands.length, "commands");
  } catch (err) {
    console.error("[SLASH_ERR]", err.message);
  }
}

function runDaily(userId) {
  const db = readDb();
  const rec = getUserRecord(db, userId);
  const now = Date.now();
  const cooldown = 24 * 60 * 60 * 1000;
  if (now - Number(rec.lastDaily || 0) < cooldown) {
    const rem = cooldown - (now - Number(rec.lastDaily || 0));
    const h = Math.floor(rem / 3600000);
    const m = Math.floor((rem % 3600000) / 60000);
    return { ok: false, message: `Daily already claimed. Come back in **${h}h ${m}m**.` };
  }
  rec.balance = Number(rec.balance || 0) + CONFIG.dailyAmount;
  rec.lastDaily = now;
  writeDb(db);
  return { ok: true, message: `Claimed **${formatCoins(CONFIG.dailyAmount)}**! Balance: **${formatCoins(rec.balance)}**.` };
}

function runTransfer(senderId, targetId, amount) {
  const amt = Math.floor(Number(amount));
  if (!Number.isFinite(amt) || amt <= 0) return { ok: false, message: "Enter a valid amount." };
  if (senderId === targetId) return { ok: false, message: "Cannot transfer to yourself." };
  const db = readDb();
  const s = getUserRecord(db, senderId);
  const r = getUserRecord(db, targetId);
  if (Number(s.balance || 0) < amt) return { ok: false, message: `Insufficient balance (${formatCoins(s.balance)}).` };
  s.balance = Number(s.balance || 0) - amt;
  r.balance = Number(r.balance || 0) + amt;
  writeDb(db);
  return { ok: true, message: `Transferred **${formatCoins(amt)}** to <@${targetId}>.` };
}

function runDeposit(userId, amount) {
  const amt = Math.floor(Number(amount));
  if (!Number.isFinite(amt) || amt <= 0) return { ok: false, message: "Enter a valid amount." };
  const db = readDb();
  const u = getUserRecord(db, userId);
  if (Number(u.balance || 0) < amt) return { ok: false, message: `Not enough cash (${formatCoins(u.balance)}).` };
  u.balance -= amt;
  u.bank += amt;
  writeDb(db);
  return { ok: true, message: `Deposited **${formatCoins(amt)}** to bank. Bank: **${formatCoins(u.bank)}**.` };
}

function runWithdraw(userId, amount) {
  const amt = Math.floor(Number(amount));
  if (!Number.isFinite(amt) || amt <= 0) return { ok: false, message: "Enter a valid amount." };
  const db = readDb();
  const u = getUserRecord(db, userId);
  if (Number(u.bank || 0) < amt) return { ok: false, message: `Not enough in bank (${formatCoins(u.bank)}).` };
  u.bank -= amt;
  u.balance += amt;
  writeDb(db);
  return { ok: true, message: `Withdrew **${formatCoins(amt)}** from bank. Cash: **${formatCoins(u.balance)}**.` };
}

function runRob(thiefId, victimId) {
  if (thiefId === victimId) return { ok: false, message: "You cannot rob yourself." };
  const db = readDb();
  const thief = getUserRecord(db, thiefId);
  const victim = getUserRecord(db, victimId);
  if (Number(victim.balance || 0) < 50) return { ok: false, message: "Target has less than 50 cash." };
  const win = Math.random() < 0.5;
  if (win) {
    const stolen = Math.max(10, Math.floor(victim.balance * (0.1 + Math.random() * 0.25)));
    victim.balance -= stolen;
    thief.balance += stolen;
    writeDb(db);
    return { ok: true, message: `Success! You stole **${formatCoins(stolen)}** from <@${victimId}>.` };
  }
  const fine = Math.min(Number(thief.balance || 0), 50);
  thief.balance = Math.max(0, Number(thief.balance || 0) - fine);
  writeDb(db);
  return { ok: false, message: `Caught! You lost **${formatCoins(fine)}**.` };
}

function runBet(userId, amount, side) {
  const amt = Math.floor(Number(amount));
  const choice = String(side || "").toLowerCase();
  if (!Number.isFinite(amt) || amt <= 0) return { ok: false, message: "Enter a valid bet amount." };
  if (!["heads", "tails"].includes(choice)) return { ok: false, message: "Choose `heads` or `tails`." };
  const db = readDb();
  const u = getUserRecord(db, userId);
  if (Number(u.balance || 0) < amt) return { ok: false, message: `Insufficient balance (${formatCoins(u.balance)}).` };
  const flip = Math.random() < 0.5 ? "heads" : "tails";
  if (flip === choice) {
    u.balance += amt;
    writeDb(db);
    return { ok: true, message: `Coin landed on **${flip}**! You won **${formatCoins(amt)}**. Balance: **${formatCoins(u.balance)}**.` };
  }
  u.balance -= amt;
  writeDb(db);
  return { ok: false, message: `Coin landed on **${flip}**. You lost **${formatCoins(amt)}**. Balance: **${formatCoins(u.balance)}**.` };
}

function topEmbed() {
  const sorted = Object.entries(readDb().users)
    .map(([uid, u]) => [uid, Number(u.balance || 0) + Number(u.bank || 0)])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
  return new EmbedBuilder()
    .setColor("#f1c40f")
    .setTitle(`Top ${CONFIG.currencyName} Holders`)
    .setDescription(sorted.length ? sorted.map(([uid, total], i) => `${i + 1}. <@${uid}> — **${formatCoins(total)}**`).join("\n") : "No data yet.");
}

function profileEmbed(user) {
  const u = getUserRecord(readDb(), user.id);
  const total = Number(u.balance || 0) + Number(u.bank || 0);
  return new EmbedBuilder()
    .setColor("#5865f2")
    .setTitle(`${user.username} Profile`)
    .setThumbnail(user.displayAvatarURL())
    .addFields(
      { name: "Cash", value: formatCoins(u.balance), inline: true },
      { name: "Bank", value: formatCoins(u.bank), inline: true },
      { name: "Total", value: formatCoins(total), inline: true },
      { name: "Level", value: `${calcLevel(u.xp)} (${u.xp} XP)`, inline: true },
      { name: "Messages", value: `${u.messages}`, inline: true },
      { name: "Warnings", value: `${u.warns.length}`, inline: true }
    );
}

if (!CONFIG.token) {
  console.error("[NO_TOKEN] Set BOT_TOKEN in environment variables.");
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers
  ]
});

client.once(Events.ClientReady, async (cl) => {
  console.log(`[BOT_ONLINE] ${cl.user.tag} | Currency: ${CONFIG.currencyName}`);
  await registerSlashCommands(CONFIG.clientId || cl.user.id);
});

client.on(Events.GuildMemberAdd, async (member) => {
  const gRec = getGuildRecord(readDb(), member.guild.id);
  if (!gRec.welcomeChannelId) return;
  const ch = member.guild.channels.cache.get(gRec.welcomeChannelId);
  if (!ch || !ch.isTextBased()) return;
  const txt = String(gRec.welcomeText || "Welcome {user}!").replace(/\{user\}/g, `<@${member.id}>`).replace(/\{guild\}/g, member.guild.name);
  await ch.send(txt).catch(() => {});
});

client.on(Events.GuildMemberRemove, async (member) => {
  const gRec = getGuildRecord(readDb(), member.guild.id);
  if (!gRec.leaveChannelId) return;
  const ch = member.guild.channels.cache.get(gRec.leaveChannelId);
  if (!ch || !ch.isTextBased()) return;
  const txt = String(gRec.leaveText || "{user} left.").replace(/\{user\}/g, `**${member.user.tag}**`).replace(/\{guild\}/g, member.guild.name);
  await ch.send(txt).catch(() => {});
});

client.on(Events.MessageCreate, async (msg) => {
  if (!msg || !msg.author || msg.author.bot || !msg.guild) return;

  const db = readDb();
  const rec = getUserRecord(db, msg.author.id);
  rec.messages += 1;
  rec.xp += 5;
  writeDb(db);

  if (!msg.content.startsWith(CONFIG.prefix)) return;
  const args = msg.content.slice(CONFIG.prefix.length).trim().split(/\s+/);
  const cmd = (args.shift() || "").toLowerCase();

  if (cmd === "ping") return msg.reply(`Pong! **${Math.round(client.ws.ping)}ms**`);
  if (cmd === "bal" || cmd === "balance") {
    const t = msg.mentions.users.first() || msg.author;
    const u = getUserRecord(readDb(), t.id);
    return msg.reply(`<@${t.id}> Cash: **${formatCoins(u.balance)}** | Bank: **${formatCoins(u.bank)}**`);
  }
  if (cmd === "daily") return msg.reply(runDaily(msg.author.id).message);
  if (cmd === "dep" || cmd === "deposit") return msg.reply(runDeposit(msg.author.id, args[0]).message);
  if (cmd === "with" || cmd === "withdraw") return msg.reply(runWithdraw(msg.author.id, args[0]).message);
  if (cmd === "give" || cmd === "transfer") {
    const t = msg.mentions.users.first();
    if (!t || !args[1]) return msg.reply(`Usage: \`${CONFIG.prefix}${cmd} @user 100\``);
    return msg.reply(runTransfer(msg.author.id, t.id, args[1]).message);
  }
  if (cmd === "rob") {
    const t = msg.mentions.users.first();
    if (!t) return msg.reply(`Usage: \`${CONFIG.prefix}rob @user\``);
    return msg.reply(runRob(msg.author.id, t.id).message);
  }
  if (cmd === "bet" || cmd === "cf") {
    if (!args[0] || !args[1]) return msg.reply(`Usage: \`${CONFIG.prefix}bet 100 heads\``);
    return msg.reply(runBet(msg.author.id, args[0], args[1]).message);
  }
  if (cmd === "top") return msg.reply({ embeds: [topEmbed()] });
  if (cmd === "profile") return msg.reply({ embeds: [profileEmbed(msg.mentions.users.first() || msg.author)] });
  if (cmd === "avatar") return msg.reply((msg.mentions.users.first() || msg.author).displayAvatarURL({ size: 512 }));
  if (cmd === "clear" && msg.member?.permissions.has(PermissionFlagsBits.ManageMessages)) {
    const n = Math.min(100, Math.max(1, Number(args[0]) || 10));
    const del = await msg.channel.bulkDelete(n, true).catch(() => null);
    return msg.channel.send(`Deleted **${del ? del.size : 0}** messages.`).then((m) => setTimeout(() => m.delete().catch(() => {}), 3000));
  }
});

client.on(Events.InteractionCreate, async (inter) => {
  if (!inter.isChatInputCommand()) return;

  if (inter.commandName === "ping") return inter.reply(`Pong! **${Math.round(client.ws.ping)}ms**`);
  if (inter.commandName === "balance") {
    const t = inter.options.getUser("user") || inter.user;
    const u = getUserRecord(readDb(), t.id);
    return inter.reply(`<@${t.id}> Cash: **${formatCoins(u.balance)}** | Bank: **${formatCoins(u.bank)}**`);
  }
  if (inter.commandName === "daily") {
    const r = runDaily(inter.user.id);
    return inter.reply({ content: r.message, ephemeral: !r.ok });
  }
  if (inter.commandName === "transfer") {
    const r = runTransfer(inter.user.id, inter.options.getUser("user", true).id, inter.options.getInteger("amount", true));
    return inter.reply({ content: r.message, ephemeral: !r.ok });
  }
  if (inter.commandName === "deposit") {
    const r = runDeposit(inter.user.id, inter.options.getInteger("amount", true));
    return inter.reply({ content: r.message, ephemeral: !r.ok });
  }
  if (inter.commandName === "withdraw") {
    const r = runWithdraw(inter.user.id, inter.options.getInteger("amount", true));
    return inter.reply({ content: r.message, ephemeral: !r.ok });
  }
  if (inter.commandName === "rob") {
    const r = runRob(inter.user.id, inter.options.getUser("user", true).id);
    return inter.reply({ content: r.message, ephemeral: !r.ok });
  }
  if (inter.commandName === "bet") {
    const r = runBet(inter.user.id, inter.options.getInteger("amount", true), inter.options.getString("side", true));
    return inter.reply({ content: r.message, ephemeral: !r.ok });
  }
  if (inter.commandName === "top") return inter.reply({ embeds: [topEmbed()] });
  if (inter.commandName === "profile") return inter.reply({ embeds: [profileEmbed(inter.options.getUser("user") || inter.user)] });

  if (inter.commandName === "give-coins") {
    const t = inter.options.getUser("user", true);
    const amt = inter.options.getInteger("amount", true);
    const db = readDb();
    const u = getUserRecord(db, t.id);
    u.balance += amt;
    writeDb(db);
    return inter.reply({ content: `Added **${formatCoins(amt)}** to <@${t.id}>.`, ephemeral: true });
  }
  if (inter.commandName === "take-coins") {
    const t = inter.options.getUser("user", true);
    const amt = inter.options.getInteger("amount", true);
    const db = readDb();
    const u = getUserRecord(db, t.id);
    u.balance = Math.max(0, Number(u.balance || 0) - amt);
    writeDb(db);
    return inter.reply({ content: `Removed **${formatCoins(amt)}** from <@${t.id}>.`, ephemeral: true });
  }

  if (inter.commandName === "warn") {
    const t = inter.options.getUser("user", true);
    const reason = inter.options.getString("reason") || "No reason";
    const db = readDb();
    const u = getUserRecord(db, t.id);
    u.warns.push({ reason, by: inter.user.id, at: Date.now() });
    writeDb(db);
    return inter.reply(`Warned <@${t.id}> (#${u.warns.length}) — ${reason}`);
  }
  if (inter.commandName === "warnings") {
    const t = inter.options.getUser("user", true);
    const u = getUserRecord(readDb(), t.id);
    return inter.reply({ content: u.warns.length ? u.warns.map((w, i) => `${i + 1}. ${w.reason}`).join("\n") : "No warnings.", ephemeral: true });
  }
  if (inter.commandName === "clear-warns") {
    const t = inter.options.getUser("user", true);
    const db = readDb();
    const u = getUserRecord(db, t.id);
    u.warns = [];
    writeDb(db);
    return inter.reply({ content: `Cleared warnings for <@${t.id}>.`, ephemeral: true });
  }

  if (inter.commandName === "timeout" && inter.guild) {
    const t = inter.options.getUser("user", true);
    const mins = inter.options.getInteger("minutes", true);
    const reason = inter.options.getString("reason") || "Timeout";
    const member = await inter.guild.members.fetch(t.id).catch(() => null);
    if (!member) return inter.reply({ content: "Member not found.", ephemeral: true });
    await member.timeout(mins * 60 * 1000, reason).catch(() => {});
    return inter.reply(`Timed out <@${t.id}> for **${mins}m** — ${reason}`);
  }
  if (inter.commandName === "untimeout" && inter.guild) {
    const t = inter.options.getUser("user", true);
    const member = await inter.guild.members.fetch(t.id).catch(() => null);
    if (!member) return inter.reply({ content: "Member not found.", ephemeral: true });
    await member.timeout(null).catch(() => {});
    return inter.reply(`Removed timeout from <@${t.id}>.`);
  }

  if (inter.commandName === "kick" && inter.guild) {
    const t = inter.options.getUser("user", true);
    const reason = inter.options.getString("reason") || "No reason";
    const member = await inter.guild.members.fetch(t.id).catch(() => null);
    if (member) await member.kick(reason).catch(() => {});
    return inter.reply(`Kicked <@${t.id}> — ${reason}`);
  }
  if (inter.commandName === "ban" && inter.guild) {
    const t = inter.options.getUser("user", true);
    const reason = inter.options.getString("reason") || "No reason";
    await inter.guild.members.ban(t.id, { reason }).catch(() => {});
    return inter.reply(`Banned <@${t.id}> — ${reason}`);
  }
  if (inter.commandName === "clear" && inter.channel) {
    const count = inter.options.getInteger("count", true);
    const del = await inter.channel.bulkDelete(count, true).catch(() => null);
    return inter.reply({ content: `Deleted **${del ? del.size : 0}** messages.`, ephemeral: true });
  }
  if (inter.commandName === "lock" && inter.channel && inter.guild) {
    await inter.channel.permissionOverwrites.edit(inter.guild.id, { SendMessages: false }).catch(() => {});
    return inter.reply("Channel locked.");
  }
  if (inter.commandName === "unlock" && inter.channel && inter.guild) {
    await inter.channel.permissionOverwrites.edit(inter.guild.id, { SendMessages: true }).catch(() => {});
    return inter.reply("Channel unlocked.");
  }

  if (inter.commandName === "set-welcome" && inter.guild) {
    const ch = inter.options.getChannel("channel", true);
    const msg = inter.options.getString("message");
    const db = readDb();
    const g = getGuildRecord(db, inter.guild.id);
    g.welcomeChannelId = ch.id;
    if (msg) g.welcomeText = msg;
    writeDb(db);
    return inter.reply({ content: `Welcome channel set to <#${ch.id}>.`, ephemeral: true });
  }
  if (inter.commandName === "set-leave" && inter.guild) {
    const ch = inter.options.getChannel("channel", true);
    const msg = inter.options.getString("message");
    const db = readDb();
    const g = getGuildRecord(db, inter.guild.id);
    g.leaveChannelId = ch.id;
    if (msg) g.leaveText = msg;
    writeDb(db);
    return inter.reply({ content: `Leave channel set to <#${ch.id}>.`, ephemeral: true });
  }

  if (inter.commandName === "avatar") {
    const u = inter.options.getUser("user") || inter.user;
    return inter.reply(u.displayAvatarURL({ size: 512 }));
  }
  if (inter.commandName === "userinfo" && inter.guild) {
    const u = inter.options.getUser("user") || inter.user;
    const m = await inter.guild.members.fetch(u.id).catch(() => null);
    const emb = new EmbedBuilder()
      .setColor("#3498db")
      .setTitle(u.tag)
      .setThumbnail(u.displayAvatarURL())
      .addFields(
        { name: "ID", value: u.id, inline: true },
        { name: "Joined", value: m?.joinedTimestamp ? `<t:${Math.floor(m.joinedTimestamp / 1000)}:R>` : "N/A", inline: true },
        { name: "Created", value: `<t:${Math.floor(u.createdTimestamp / 1000)}:R>`, inline: true }
      );
    return inter.reply({ embeds: [emb] });
  }
  if (inter.commandName === "serverinfo" && inter.guild) {
    const emb = new EmbedBuilder()
      .setColor("#2ecc71")
      .setTitle(inter.guild.name)
      .addFields(
        { name: "Members", value: `${inter.guild.memberCount}`, inline: true },
        { name: "Channels", value: `${inter.guild.channels.cache.size}`, inline: true },
        { name: "Roles", value: `${inter.guild.roles.cache.size}`, inline: true }
      );
    return inter.reply({ embeds: [emb] });
  }
});

client.login(CONFIG.token);

