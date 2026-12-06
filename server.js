import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const port = Number(process.env.PORT || 3000);
let browserPromise;
function jsonObjectAt(text, start) {
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

function htmlEntities(value = '') {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt);/gi, (entity, code) => {
    if (code[0] === '#') {
      const number = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(number) ? String.fromCodePoint(number) : entity;
    }
    return ({ amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' })[code.toLowerCase()];
  });
}

function metadata(html, key) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const attrs = Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)]
      .map((match) => [match[1].toLowerCase(), htmlEntities(match[2] ?? match[3] ?? match[4] ?? '')]));
    if ((attrs.property || attrs.name || '').toLowerCase() === key.toLowerCase()) return attrs.content || null;
  }
  return null;
}

function parseCount(value) {
  if (typeof value !== 'string') return value ?? null;
  const match = value.match(/^\s*([\d,.]+)\s*([KMB])?\s*$/i);
  if (!match) return value;
  const multiplier = ({ K: 1e3, M: 1e6, B: 1e9 })[match[2]?.toUpperCase()] || 1;
  return Math.round(Number(match[1].replaceAll(',', '')) * multiplier);
}

function findProfile(html, username) {
  const payload = /["']xig_user_by_username["']\s*:\s*/g;
  for (const match of html.matchAll(payload)) {
    const start = html.indexOf('{', match.index + match[0].length);
    if (start < 0) continue;
    try {
      const user = JSON.parse(jsonObjectAt(html, start));
      if (user.username?.toLowerCase() === username.toLowerCase()) return user;
    } catch { /* Ignore malformed or escaped copies of the payload. */ }
  }

  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  for (const script of scripts) {
    const start = script.indexOf('{');
    if (start < 0) continue;
    try {
      const json = jsonObjectAt(script, start);
      if (!json) continue;
      const root = JSON.parse(json);
      const stack = [root];
      while (stack.length) {
        const value = stack.pop();
        if (!value || typeof value !== 'object') continue;
        if (typeof value.username === 'string' && value.username.toLowerCase() === username.toLowerCase()) return value;
        stack.push(...Object.values(value));
      }
    } catch { /* Instagram also embeds non-JSON scripts. */ }
  }
  const title = metadata(html, 'og:title');
  const description = metadata(html, 'description') || metadata(html, 'og:description');
  const image = metadata(html, 'og:image');
  if (!title && !description && !image) return null;

  const counts = description?.match(/([\d,.]+\s*[KMB]?)\s*Followers?,\s*([\d,.]+\s*[KMB]?)\s*Following/i);
  const titleMatch = title?.match(/^(.*?)\s*\(@([^)]*)\)/);
  const titleUsername = titleMatch?.[2];
  if (titleUsername?.toLowerCase() !== username.toLowerCase() && !counts) return null;
  return {
    username: titleUsername || username,
    full_name: titleMatch?.[1] || null,
    biography: description?.replace(/^\s*[\d,.]+\s*[KMB]?\s*Followers?,\s*[\d,.]+\s*[KMB]?\s*Following,?\s*/i, '').replace(/\s*[-·|].*$/, '') || null,
    followers: parseCount(counts?.[1]),
    following: parseCount(counts?.[2]),
    profile_pic_url: image,
  };
}

function readProfile(source, username) {
  if (!source) return null;
  const user = source.user || source;
  const followers = user.edge_followed_by?.count ?? user.follower_count ?? user.followers_count;
  const following = user.edge_follow?.count ?? user.following_count ?? user.follows_count;
  return {
    biography: user.biography ?? null,
    followers: followers ?? null,
    following: following ?? null,
    full_name: user.full_name ?? user.name ?? null,
    id: user.pk ?? user.id ?? user.ig_id ?? null,
    is_private: user.is_private ?? null,
    is_verified: user.is_verified ?? user.verified ?? null,
    profile_pic_url: user.profile_pic_url_hd ?? user.profile_pic_url ?? null,
    username: user.username ?? username,
    has_reels: user.has_reels ?? user.has_any_clips ?? null,
    has_threads_profile: Boolean(user.has_threads_profile ?? user.show_text_post_app_badge ?? user.text_post_app_badge_label),
  };
}

async function getInstagramProfile(username) {
  const browser = await (browserPromise ||= chromium.launch({ headless: true }));
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    const response = await page.goto(`https://www.instagram.com/${encodeURIComponent(username)}/`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    if (response?.status() === 404) return { error: 'Instagram profile not found', status: 404 };
    let html = await page.content();
    let source = findProfile(html, username);
    if (!source) {
      await page.waitForFunction(() => /followers/i.test(document.body.innerText), { timeout: 10000 }).catch(() => {});
      html = await page.content();
      source = findProfile(html, username);
    }
    if (!source) {
      const message = html.includes('httpErrorPage')
        ? 'Instagram served an error page instead of profile data. Try again later.'
        : 'Instagram did not provide profile data. The account may be unavailable or Instagram may have blocked the request.';
      return { error: message, status: 502 };
    }
    const profile = readProfile(source, username);
    if (!profile.has_threads_profile) {
      profile.has_threads_profile = Boolean(await page.locator('a[href*="threads.com/@"], a[href*="threads.net/@"]').count());
    }
    return { profile };
  } finally {
    await page.close();
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const match = url.pathname.match(/^\/api\/instagram\/([^/]+)\/?$/);
  const queryApiRequest = url.pathname === '/api' && url.searchParams.get('action') === 'instagram' && url.searchParams.has('username');
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-methods', 'GET, OPTIONS');
  res.setHeader('access-control-allow-headers', 'x-api-key');

  if (req.method === 'OPTIONS') {
    res.writeHead(204).end();
    return;
  }

  if (req.method === 'GET' && url.pathname === '/health') {
    res.writeHead(200).end(JSON.stringify({ status: 'ok' }));
    return;
  }

  if (req.method !== 'GET' || (!match && !queryApiRequest)) {
    res.writeHead(404).end(JSON.stringify({ status: 'Error', message: 'Use GET /api?key=...&action=instagram&username=...' }));
    return;
  }

  const expectedApiKey = process.env.YUTABOTS_API_KEY || 'Yutabots';
  const providedApiKey = queryApiRequest ? url.searchParams.get('key') : req.headers['x-api-key'];
  const expectedKeyBuffer = Buffer.from(expectedApiKey || '');
  const providedKeyBuffer = Buffer.from(typeof providedApiKey === 'string' ? providedApiKey : '');
  if (typeof providedApiKey !== 'string' || providedKeyBuffer.length !== expectedKeyBuffer.length ||
      !timingSafeEqual(providedKeyBuffer, expectedKeyBuffer)) {
    res.writeHead(401).end(JSON.stringify({ status: 'Error', message: 'Invalid or missing API key' }));
    return;
  }

  const username = queryApiRequest ? url.searchParams.get('username') : decodeURIComponent(match[1]);
  if (!/^[A-Za-z0-9._]{1,30}$/.test(username)) {
    res.writeHead(400).end(JSON.stringify({ status: 'Error', message: 'Invalid Instagram username' }));
    return;
  }

  try {
    const result = await getInstagramProfile(username);
    if (result.error) {
      res.writeHead(result.status).end(JSON.stringify({ status: 'false', message: result.error }));
      return;
    }
    res.writeHead(200).end(JSON.stringify({
      status: 'Success',
      instagram_profile_url: `https://www.instagram.com/${encodeURIComponent(username)}`,
      profile_results: result.profile,
    }));
  } catch (error) {
    const timedOut = error.name === 'TimeoutError';
    res.writeHead(502).end(JSON.stringify({ status: 'false', message: timedOut ? 'Instagram request timed out' : 'Could not reach Instagram' }));
  }
});

export { getInstagramProfile };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  server.listen(port, '0.0.0.0', () => console.log(`Instagram userinfo API listening on http://localhost:${port}`));
}
