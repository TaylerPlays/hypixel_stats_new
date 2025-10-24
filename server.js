// server.js — Render-ready button-only consent IP demo with modern styling
require('dotenv').config();
const express = require('express');
const fs = require('fs');
const fetch = (...args) => import('node-fetch').then(({default: fetch}) => fetch(...args));
const path = require('path');
const app = express();
const PORT = process.env.PORT || 3000;
const LOGFILE = path.join(__dirname, 'consent_logs.csv');


app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static('public'));


// Trust proxy headers for real visitor IP
app.set('trust proxy', true);

// Ensure CSV exists with header
if (!fs.existsSync(LOGFILE)) {
  fs.writeFileSync(LOGFILE, 'timestamp,ip,user_agent,accept_header,consent\n');
}

// HYPIXEL API KEY
const HYPIXEL_API_KEY = process.env.HYPIXEL_API_KEY;
if (!HYPIXEL_API_KEY) console.warn("Warning: HYPIXEL_API_KEY not set!");

// Helper: normalize and extract real client IP
function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'] || req.headers['X-Forwarded-For'];
  if (xff && typeof xff === 'string') {
    const first = xff.split(',').map(s => s.trim()).find(Boolean);
    if (first) return first.replace(/^::ffff:/, '');
  }
  if (req.ip) return req.ip.replace(/^::ffff:/, '');
  if (req.socket && req.socket.remoteAddress) return req.socket.remoteAddress.replace(/^::ffff:/, '');
  return '';
}

// Helper: get Minecraft UUID from username
async function getUUID(username) {
  try {
    const res = await fetch(`https://api.mojang.com/users/profiles/minecraft/${username}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data.id;
  } catch (err) {
    console.error("Error fetching UUID:", err);
    return null;
  }
}

// Function to wrap content in consistent styled HTML
function wrapPage(title, content) {
  return `
  <!DOCTYPE html>
  <html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title}</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="/style.css">
  </head>
  <body>
    <div class="container">
      ${content}
    </div>
  </body>
  </html>
  `;
}

// Map Hypixel rank to color and display name
function getRankInfo(player) {
  const rankData = {
    'MVP_PLUS': { color: '#55FFFF', display: 'MVP+' },
    'MVP': { color: '#55FFFF', display: 'MVP' },
    'VIP_PLUS': { color: '#00AA00', display: 'VIP+' },
    'VIP': { color: '#00AA00', display: 'VIP' },
    'DEFAULT': { color: '#FFFFFF', display: '' }
  };

  if (player.rank && player.rank !== 'NORMAL') return rankData[player.rank] || rankData['DEFAULT'];
  if (player.monthlyPackageRank === 'SUPERSTAR') return { color: '#FFAA00', display: 'MVP++' };
  if (player.newPackageRank) return rankData[player.newPackageRank] || rankData['DEFAULT'];
  return rankData['DEFAULT'];
}

// Compute network level
function getNetworkLevel(exp) {
  return ((Math.sqrt((2 * exp) + 30625) / 50) - 2.5).toFixed(2);
}

// Helper to get player rank + color
function formatPlayerName(player) {
  let rank = 'NONE';
  let color = '#FFFFFF'; // default white
  let plus = '';

  if (player.newPackageRank) rank = player.newPackageRank;
  else if (player.rank) rank = player.rank;
  else if (player.monthlyPackageRank) rank = player.monthlyPackageRank;

  if (player.rankPlusColor) plus = `<span style="color:#${player.rankPlusColor}">+</span>`;

  const rankColors = {
    YOUTUBER: '#FF0000',
    MVP: '#55FFFF',
    VIP: '#00FF00',
    VIP_PLUS: '#00FF00',
    MVP_PLUS: '#55FFFF',
    ADMIN: '#FF5555',
    MODERATOR: '#55FF55',
    OWNER: '#FF5555',
    NONE: '#FFFFFF'
  };

  color = rankColors[rank] || '#FFFFFF';

  return `<span style="color:${color}; font-weight:600;">${rank !== 'NONE' ? rank + ' ' : ''}${player.displayname}${plus}</span>`;
}


// GET / — homepage with consent button
app.get('/', (req, res) => {
  const content = `
    <h1>Hypixel Stats Checker</h1>
    <p>Enter a Minecraft username to see their Hypixel stats.</p>
    <form method="POST" action="/stats">
      <input type="text" name="username" placeholder="Minecraft username" required>
      <button type="submit">Get Stats</button>
    </form>
  `;
  res.send(wrapPage("Hypixel Stats Checker", content));
});

// POST /consent — log info after button press
app.post('/stats', async (req, res) => {
  const consent = 'yes';
  const ip = getClientIp(req);
  const ua = (req.get('User-Agent') || '').replace(/,/g, '');
  const accept = (req.get('Accept') || '').replace(/,/g, '');
  const time = new Date().toISOString();

  // Append to CSV logfile
  const line = `${time},${ip},${ua},${accept},${consent}\n`;
  fs.appendFile(LOGFILE, line, (err) => {
    if (err) console.error('Failed to write log:', err);
  });

  // Console log for instructor visibility
  console.log(`[LOG] ${time} ip=${ip} ua="${ua}"`);

  //HYPIXEL

  const username = req.body.username?.trim();
  if (!username) return res.send(wrapPage("Error", "<p>Please provide a username.</p><a href='/'>Go back</a>"));

  try {
    // 1️⃣ Get UUID from Mojang
    const uuidRes = await fetch(`https://api.mojang.com/users/profiles/minecraft/${username}`);
    if (!uuidRes.ok) throw new Error("Minecraft player not found");
    const uuidData = await uuidRes.json();
    const uuid = uuidData.id;

    // 2️⃣ Get player stats from Hypixel
    const hypixelApiKey = process.env.HYPIXEL_API_KEY;
    const hypixelRes = await fetch(`https://api.hypixel.net/player?key=${hypixelApiKey}&uuid=${uuid}`);
     if (!hypixelRes.ok) {
      const bodyText = await hypixelRes.text().catch(() => '<no body>');
      console.error(`Hypixel API returned ${hypixelRes.status} ${hypixelRes.statusText} — body: ${bodyText}`);
      throw new Error("Failed to fetch Hypixel stats");
    }
    const hypixelData = await hypixelRes.json();
    const player = hypixelData.player;
    if (!player) throw new Error("Minecraft player not found on Hypixel");

    // 3️⃣ Extract stats
    const networkLevel = player.networkExp ? getNetworkLevel(player.networkExp) : "N/A";
    const karma = player.karma ?? 0;
    const achievementPoints = player.achievementPoints ?? 0;

    // 4️⃣ Rank info
    const rankInfo = getRankInfo(player); 
    let rankDisplay = rankInfo.display || '';
    let rankColor = rankInfo.color || '#FFFFFF';

    // 5️⃣ Plus color fix
    const RANK_PLUS_COLOR_NAMES = {
      DARK_GREEN: '#00AA00',
      RED: '#FF5555',
      GOLD: '#FFAA00',
      BLUE: '#55FFFF',
      LIGHT_PURPLE: '#AA55FF',
      WHITE: '#FFFFFF',
      YELLOW: '#FFFF55',
      AQUA: '#55FFFF',
      DARK_AQUA: '#00AAAA',
      DARK_BLUE: '#0000AA',
      DARK_PURPLE: '#AA00AA',
      GREEN: '#55FF55',
      DARK_RED: '#AA0000',
      GRAY: '#AAAAAA',
      DARK_GRAY: '#555555',
      BLACK: '#000000'
    };

    let plusColor = player.rankPlusColor || '';
    if (!plusColor) {
      plusColor = rankColor; // fallback
    } else if (/^[0-9A-Fa-f]{6}$/.test(plusColor)) {
      plusColor = `#${plusColor}`;
    } else if (RANK_PLUS_COLOR_NAMES[plusColor.toUpperCase()]) {
      plusColor = RANK_PLUS_COLOR_NAMES[plusColor.toUpperCase()];
    } else {
      plusColor = rankColor;
    }

    // 6️⃣ Build display HTML
    let plusSign = '';
    if (rankDisplay.includes('+')) {
      plusSign = rankDisplay.slice(rankDisplay.indexOf('+'));
      rankDisplay = rankDisplay.replace(/\++$/, ''); // remove plus from main rank
    }

    const displayHTML = `
      <span style="color:${rankColor}; font-weight:600;">[${rankDisplay}</span>
      <span style="color:${plusColor}; font-weight:600;">${plusSign}</span>
      <span style="color:${rankColor}; font-weight:600;">] ${player.displayname}</span>
    `;

    const content = `
      <h1>Stats for ${displayHTML}</h1>
      <div class="stats">
        Network Level: ${networkLevel}<br>
        Karma: ${karma}<br>
        Achievement Points: ${achievementPoints}
      </div>
      <a href="/">Check another player</a>
    `;

    res.send(wrapPage(`Stats for ${player.displayname}`, content));
  } catch (err) {
    const content = `
      <h1>Error</h1>
      <p>${err.message}</p>
      <a href="/">Go back</a>
    `;
    res.send(wrapPage("Error", content));
  }
});


// Start server
app.listen(PORT, () => {
  console.log(`hypixel stats running at http://localhost:${PORT} (or Render port)`);
});
