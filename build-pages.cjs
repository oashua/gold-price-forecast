const fs = require('node:fs')
const {loadSeries, exchangeRates, loadMinutes} = require('./server.cjs')
const {getMarket} = require('./market.cjs')

const sources = {
  prices: () => loadSeries(0),
  intraday: loadMinutes,
  fx: exchangeRates,
  news: () => loadSeries(1),
  flash: async () => (await getMarket('/flash')).rows,
  gold: async () => (await getMarket('/gold')).rows
}

async function lastBuild() {
  const url = process.env.PREVIOUS_DATA_URL
  if (!url) return {}
  try {
    const response = await fetch(url, {signal: AbortSignal.timeout(10000)})
    if (!response.ok) throw Error('HTTP ' + response.status)
    const previous = await response.json()
    if (previous.version === 1) return previous
  } catch (error) {
    console.log('Previous deployment unavailable:', error.message)
  }
  return {}
}

function mergeHeadlines(items, previous = []) {
  const seen = new Map()
  for (const row of [...previous, ...items]) {
    if (Date.now() - row.published < 7 * 86400000 &&
        /^https:\/\/(?:finance\.sina\.com\.cn|(?:finance|futures)\.eastmoney\.com)\//.test(row.url)) {
      seen.set(row.url, row)
    }
  }
  return [...seen.values()].sort((a,b) => b.published - a.published).slice(0,40)
}

async function build() {
  const previous = await lastBuild()
  const bootstrap = JSON.parse(fs.readFileSync('snapshot.js', 'utf8').split('window.seed=')[1])
  const fallback = {intraday: [], prices: bootstrap[0], news: bootstrap[1], fx: bootstrap[2], flash: [], gold: []}
  const bundle = {version: 1}
  await Promise.all(Object.entries(sources).map(async ([key, collect]) => {
    const old = previous[key] || {data: fallback[key], checked: null}
    if (key === 'fx') old.data = {...bootstrap[2], ...old.data}
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        let data = await collect()
        if (key === 'intraday' && data.at(-1)[0] < old.data.at(-1)?.[0]) throw Error('Older minute series')
        if (key === 'prices' && data.at(-1)[0] < old.data.at(-1)[0]) throw Error('Older price series')
        if (key === 'flash' || key === 'gold') data = mergeHeadlines(data, old.data)
        bundle[key] = {data, checked: Date.now(), stale: false}
        console.log(key, 'OK', Object.keys(data).length)
        return
      } catch (error) {
        console.warn(key, 'attempt', attempt + 1, error.message.slice(-120))
      }
    }
    bundle[key] = {...old, stale: true}
    console.warn('::warning::Using saved data for ' + key)
  }))
  if (Object.keys(sources).every(key => bundle[key].stale) && previous.version) {
    throw Error('All sources failed. Keeping the current deployment.')
  }
  bundle.created = Date.now()
  console.log('Market date', bundle.prices.data.at(-1)[0])
  fs.mkdirSync('public', {recursive: true})
  fs.copyFileSync('index.html', 'public/index.html')
  fs.copyFileSync('intraday.js', 'public/intraday.js')
  fs.writeFileSync('public/market.json', JSON.stringify(bundle))
  // Seed the selected display currency even before the first JSON request.
  const seed = JSON.stringify([bundle.prices.data, bundle.news.data, bundle.fx.data]).replaceAll('<', '\\u003c')
  fs.writeFileSync('public/snapshot.js', 'window.isPages=true;window.seed=' + seed)
}
build().catch(error => { console.error(error.message); process.exitCode = 1 })
