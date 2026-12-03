// verify.js - for a website you own that runs Node (Express, Netlify/Vercel functions, Cloudflare Workers with node:crypto).
// Call verifyReward(requestUrl, SECRET) before serving a video. It returns true only for a valid, unexpired link.
const crypto = require('crypto');

function verifyReward(requestUrl, secret){
  const url = new URL(requestUrl, 'https://placeholder.invalid');
  const u = url.searchParams.get('u'), v = url.searchParams.get('v');
  const exp = url.searchParams.get('exp'), sig = url.searchParams.get('sig') || '';
  if(!/^[0-9a-f-]{36}$/.test(u || '') || !/^[0-9a-f-]{36}$/.test(v || '') || !/^\d+$/.test(exp || '') || !/^[0-9a-f]{64}$/.test(sig)) return false;
  if(Number(exp) < Date.now() / 1000) return false;
  // path + query of the address you saved in the vault, without our 4 added parts
  const k = (url.pathname + url.search).replace(/[?&]u=[^&]*&v=[^&]*&exp=[^&]*&sig=[^&]*$/, '');
  const calc = crypto.createHmac('sha256', secret).update(`${u}|${v}|${exp}|${k}`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(sig));
}
module.exports = { verifyReward };

/* Express example:
   app.get('/stream', (req, res) => {
     if(!verifyReward(req.originalUrl, process.env.REWARD_SECRET)) return res.status(403).send('Locked');
     res.setHeader('Content-Security-Policy', 'frame-ancestors https://selfdevelopmentschool.netlify.app');
     res.sendFile(path.join(__dirname, 'videos', path.basename(req.query.file)));   // sendFile handles Range
   });
*/
