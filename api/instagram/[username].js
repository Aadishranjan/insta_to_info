import { getInstagramProfile } from '../../server.js';

export default async function handler(req, res) {
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('access-control-allow-origin', '*');

  if (req.method !== 'GET') {
    res.writeHead(405).end(JSON.stringify({ status: 'Error', message: 'Use GET /api/instagram/:username' }));
    return;
  }

  const username = String(req.query.username || '');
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
}
