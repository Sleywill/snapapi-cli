#!/usr/bin/env node
// snapapi-cli — CLI for https://snapapi.pics
// Usage: npx snapapi screenshot https://example.com -o shot.png

const https = require('https');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const VERSION = '1.0.0';
const BASE_URL = 'https://api.snapapi.pics';

const HELP = `
snapapi-cli v${VERSION} — CLI for SnapAPI (https://snapapi.pics)

USAGE:
  npx snapapi <command> [options]

COMMANDS:
  screenshot <url>    Capture a screenshot
  pdf <url>           Generate a PDF
  extract <url>       Extract web content as markdown/text
  ping                Check API status

OPTIONS:
  --api-key, -k       API key (or set SNAPAPI_KEY env var)
  --output, -o        Output file (default: auto)
  --format, -f        Format: png, jpeg, webp, pdf (default: png)
  --full-page         Capture full page
  --device, -d        Device: iphone-15, ipad, desktop-1080p...
  --dark-mode         Enable dark mode
  --width             Viewport width (default: 1280)
  --height            Viewport height (default: 800)
  --type              Extract type: markdown, text, article, links (default: markdown)
  --version, -v       Show version

EXAMPLES:
  npx snapapi screenshot https://example.com -o screenshot.png
  npx snapapi screenshot https://example.com --full-page --dark-mode
  npx snapapi screenshot https://example.com --device iphone-15-pro -o mobile.png
  npx snapapi pdf https://example.com -o page.pdf
  npx snapapi extract https://example.com --type markdown
  npx snapapi ping

GET FREE API KEY: https://snapapi.pics (200 captures/month free)
`;

function parseArgs(argv) {
  const args = { options: {}, positional: [] };
  let i = 0;
  while (i < argv.length) {
    const a = argv[i];
    if (a === '--full-page' || a === '--dark-mode' || a === '--block-ads') {
      args.options[a.slice(2)] = true;
    } else if (a.startsWith('--')) {
      args.options[a.slice(2)] = argv[++i];
    } else if (a.startsWith('-') && a.length === 2) {
      const map = { k: 'api-key', o: 'output', f: 'format', d: 'device', v: 'version' };
      const key = map[a[1]] || a[1];
      args.options[key] = argv[++i];
    } else {
      args.positional.push(a);
    }
    i++;
  }
  return args;
}

function request(endpoint, body, apiKey) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const options = {
      hostname: 'api.snapapi.pics',
      path: endpoint,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': apiKey,
        'Content-Length': Buffer.byteLength(data),
        'User-Agent': `snapapi-cli/${VERSION}`
      }
    };
    const req = https.request(options, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks), headers: res.headers }));
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

async function main() {
  const argv = process.argv.slice(2);
  if (!argv.length || argv[0] === '--help' || argv[0] === '-h') {
    console.log(HELP);
    process.exit(0);
  }

  const { options, positional } = parseArgs(argv);
  const cmd = positional[0];
  const url = positional[1];

  if (options.version || options.v) {
    console.log(VERSION);
    process.exit(0);
  }

  if (cmd === 'ping') {
    https.get(`${BASE_URL}/v1/ping`, res => {
      let body = '';
      res.on('data', d => body += d);
      res.on('end', () => {
        const data = JSON.parse(body);
        console.log(`✅ SnapAPI status: ${data.status} (${new Date(data.timestamp).toISOString()})`);
      });
    }).on('error', e => { console.error('❌ Ping failed:', e.message); process.exit(1); });
    return;
  }

  const apiKey = options['api-key'] || process.env.SNAPAPI_KEY;
  if (!apiKey) {
    console.error('❌ API key required. Use --api-key or set SNAPAPI_KEY env var.');
    console.error('   Get a free key at https://snapapi.pics (200 captures/month)');
    process.exit(1);
  }

  if (!url && cmd !== 'ping') {
    console.error(`❌ URL required. Usage: npx snapapi ${cmd} <url>`);
    process.exit(1);
  }

  if (cmd === 'screenshot' || cmd === 'pdf') {
    const format = cmd === 'pdf' ? 'pdf' : (options.format || 'png');
    const body = {
      url,
      format,
      fullPage: !!options['full-page'],
      darkMode: !!options['dark-mode'],
      blockAds: options['block-ads'] !== undefined ? !!options['block-ads'] : true,
      blockCookieBanners: true,
      width: parseInt(options.width || '1280'),
      height: parseInt(options.height || '800'),
    };
    if (options.device) body.device = options.device;

    const ext = format === 'pdf' ? 'pdf' : format;
    const output = options.output || options.o || `snapapi-${Date.now()}.${ext}`;

    console.log(`📸 Capturing ${url}...`);
    const res = await request('/v1/screenshot', body, apiKey);

    if (res.status === 200) {
      fs.writeFileSync(output, res.body);
      const size = (res.body.length / 1024).toFixed(1);
      console.log(`✅ Saved to ${output} (${size} KB)`);
    } else {
      console.error(`❌ Error ${res.status}: ${res.body.toString()}`);
      process.exit(1);
    }

  } else if (cmd === 'extract') {
    const body = { url, type: options.type || 'markdown', cleanOutput: true };
    console.log(`🔍 Extracting ${url}...`);
    const res = await request('/v1/extract', body, apiKey);
    if (res.status === 200) {
      const data = JSON.parse(res.body.toString());
      const output = options.output || options.o;
      if (output) {
        fs.writeFileSync(output, typeof data.data === 'string' ? data.data : JSON.stringify(data.data, null, 2));
        console.log(`✅ Saved to ${output}`);
      } else {
        console.log(typeof data.data === 'string' ? data.data : JSON.stringify(data.data, null, 2));
      }
    } else {
      console.error(`❌ Error ${res.status}: ${res.body.toString()}`);
      process.exit(1);
    }
  } else {
    console.error(`❌ Unknown command: ${cmd}`);
    console.log(HELP);
    process.exit(1);
  }
}

main().catch(e => { console.error('❌', e.message); process.exit(1); });
