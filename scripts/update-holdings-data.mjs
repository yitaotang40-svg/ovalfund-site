import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configPath = path.join(projectRoot, 'data', 'holdings.json');
const outputDirectory = path.join(projectRoot, 'data', 'holdings');

function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

function parsePrice(value) {
  return Number(String(value).replace(/[$,]/g, ''));
}

function parseNasdaqDate(value) {
  const [month, day, year] = value.split('/').map(Number);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

async function fetchNasdaqBars(holding, fromDate, toDate) {
  const params = new URLSearchParams({
    assetclass: holding.assetClass,
    fromdate: fromDate,
    todate: toDate,
    limit: '5000'
  });
  const url = `https://api.nasdaq.com/api/quote/${holding.symbol}/historical?${params}`;
  const response = await fetch(url, {
    headers: {
      Accept: 'application/json, text/plain, */*',
      Origin: 'https://www.nasdaq.com',
      Referer: 'https://www.nasdaq.com/',
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/137 Safari/537.36'
    }
  });

  if (!response.ok) {
    throw new Error(`${holding.symbol}: Nasdaq returned HTTP ${response.status}`);
  }

  const payload = await response.json();
  const rows = payload?.data?.tradesTable?.rows;
  if (!Array.isArray(rows) || !rows.length) {
    const message = payload?.status?.bCodeMessage?.map((item) => item.errorMessage).join('; ');
    throw new Error(`${holding.symbol}: ${message || 'no historical rows returned'}`);
  }

  return rows
    .map((row) => ({
      time: parseNasdaqDate(row.date),
      open: parsePrice(row.open),
      high: parsePrice(row.high),
      low: parsePrice(row.low),
      close: parsePrice(row.close),
      volume: parsePrice(row.volume)
    }))
    .filter((bar) =>
      bar.time &&
      Number.isFinite(bar.open) &&
      Number.isFinite(bar.high) &&
      Number.isFinite(bar.low) &&
      Number.isFinite(bar.close) &&
      Number.isFinite(bar.volume)
    )
    .sort((left, right) => left.time.localeCompare(right.time));
}

async function fetchCoinbaseBars(holding, fromDate, toDate) {
  const pair = `${holding.symbol}-${holding.currency}`;
  const day = 86400;
  const start = Date.parse(fromDate) / 1000;
  const end = Date.parse(toDate) / 1000; // Today's UTC candle is still open.
  const bars = [];
  // Coinbase caps each request at 300 candles and can return rows before the start.
  for (let first = start; first < end; first += 299 * day) {
    const next = Math.min(first + 299 * day, end);
    const params = new URLSearchParams({
      granularity: String(day),
      start: new Date(first * 1000).toISOString(),
      end: new Date(next * 1000).toISOString()
    });
    const response = await fetch(`https://api.exchange.coinbase.com/products/${pair}/candles?${params}`);
    if (!response.ok) throw new Error(`${pair}: Coinbase returned HTTP ${response.status}`);
    for (const [time, low, high, open, close, volume] of await response.json()) {
      if (time < first || time >= next) continue;
      if (![time, low, high, open, close, volume].every(Number.isFinite) ||
          low <= 0 || low > Math.min(open, close) || high < Math.max(open, close) || volume < 0) {
        throw new Error(`${pair}: invalid candle at ${time}`);
      }
      bars.push({ time: formatDate(new Date(time * 1000)), open, high, low, close, volume });
    }
  }
  bars.sort((left, right) => left.time.localeCompare(right.time));
  if (bars.length !== (end - start) / day ||
      bars.some((bar, i) => bar.time !== formatDate(new Date((start + i * day) * 1000)))) {
    throw new Error(`${pair}: incomplete daily candle history`);
  }
  return bars;
}

const config = JSON.parse(await readFile(configPath, 'utf8'));
const toDate = new Date();
const fromDate = new Date(toDate);
fromDate.setUTCFullYear(fromDate.getUTCFullYear() - 1);
fromDate.setUTCDate(fromDate.getUTCDate() - 7);

await mkdir(outputDirectory, { recursive: true });

const datasets = await Promise.all(config.holdings.map(async (holding) => {
  const fetchBars = holding.assetClass === 'crypto' ? fetchCoinbaseBars : fetchNasdaqBars;
  const bars = await fetchBars(holding, formatDate(fromDate), formatDate(toDate));
  return {
    symbol: holding.symbol,
    source: holding.source || 'Nasdaq',
    sourceUrl: holding.sourceUrl,
    updatedAt: bars.at(-1).time,
    bars
  };
}));

for (const output of datasets) {
  const outputPath = path.join(outputDirectory, `${output.symbol.toLowerCase()}.json`);
  await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`);
  console.log(`${output.symbol}: ${output.bars.length} bars through ${output.updatedAt}`);
}
