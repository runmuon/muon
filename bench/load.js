// load.js ENDPOINT BODYFILE N C IPPOOL
// Concurrent load generator with per-request IP rotation (realistic distinct visitors)
// and latency percentiles. Uses keep-alive. Machine-readable output.
const http = require('http');
const fs = require('fs');
const [,, ENDPOINT, BODYFILE, Ns, Cs, POOLs] = process.argv;
const N = parseInt(Ns), C = parseInt(Cs), POOL = parseInt(POOLs || '5000');
const url = new URL(ENDPOINT);
const baseBody = fs.readFileSync(BODYFILE, 'utf8');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const agent = new http.Agent({ keepAlive: true, maxSockets: C });
const PAGES = ['/', '/pricing', '/features', '/blog', '/signup', '/docs', '/contact'];

let sent = 0, done = 0, errors = 0, non2xx = 0;
const lat = new Float64Array(N);
const t0 = process.hrtime.bigint();

function randIp(i){ const v = i % POOL; return `10.${(v>>16)&255}.${(v>>8)&255}.${v&255}`; }

function one(){
  if (sent >= N) return;
  const i = sent++;
  // vary visitor (ip) and page so traffic looks realistic
  const ip = randIp(Math.floor(Math.random()*POOL));
  const body = baseBody.replace('"/bench"', JSON.stringify(PAGES[i % PAGES.length]));
  const start = process.hrtime.bigint();
  const req = http.request({
    hostname: url.hostname, port: url.port, path: url.pathname, method: 'POST', agent,
    headers: { 'Content-Type':'application/json', 'User-Agent':UA, 'X-Forwarded-For':ip,
               'Content-Length': Buffer.byteLength(body) }
  }, res => {
    if (res.statusCode < 200 || res.statusCode >= 300) non2xx++;
    res.on('data',()=>{}); res.on('end',()=>{
      lat[i] = Number(process.hrtime.bigint()-start)/1e6;
      done++; one(); finish();
    });
  });
  req.on('error', ()=>{ errors++; done++; lat[i]=NaN; one(); finish(); });
  req.write(body); req.end();
}
function finish(){
  if (done < N) return;
  const secs = Number(process.hrtime.bigint()-t0)/1e9;
  const arr = Array.from(lat).filter(x=>!Number.isNaN(x)).sort((a,b)=>a-b);
  const q = p => arr.length? arr[Math.min(arr.length-1, Math.floor(p/100*arr.length))].toFixed(1) : 'NA';
  process.stdout.write(
    `LOAD rps=${(N/secs).toFixed(1)} secs=${secs.toFixed(2)} errors=${errors} non2xx=${non2xx} `+
    `p50=${q(50)} p95=${q(95)} p99=${q(99)} max=${arr.length?arr[arr.length-1].toFixed(1):'NA'}\n`);
  process.exit(0);
}
for (let k=0;k<C;k++) one();
