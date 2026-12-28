const {execFile} = require('node:child_process')
const run = require('node:util').promisify(execFile)
const curl = process.platform === 'win32' ? 'curl.exe' : 'curl'

const sources = {
  '/flash': {
    url: 'https://zhibo.sina.com.cn/api/zhibo/feed?zhibo_id=152&page=1&page_size=100',
    parse: parseSina,
    ttl: 50_000
  },
  '/gold': {
    url: 'https://np-listapi.eastmoney.com/comm/web/getNewsByScColumns?client=web&biz=web_news_sccol&scColumns=202&order=1&page_index=1&page_size=30&req_trace=goldprice&fields=code,showTime,title,mediaName,url,uniqueUrl&types=1,20',
    parse: parseEastmoney,
    ttl: 110_000
  }
}

function topic(title) {
  if (/金价|黄金(?!周|时段|时代|时间|赛道|期(?!货)|档|窗口|地段|搭档|一代)|沪金|伦敦金|现货金|纽约金|金条|购金(?!额)|金银比|贵金属(?:板块|期货|市场|价格)|金、银|XAUUSD/i.test(title)) return '黄金'
  if (/美联储|联邦基金利率|美元指数|美债|美国国债|美国.{0,10}(?:通胀|非农|就业|CPI|PCE|PPI|利率|失业)|FOMC|非农就业|实际收益率/i.test(title)) return '宏观'
}

function item(title, url, time, source) {
  const category = topic(title)
  const published = Date.parse(String(time).replace(' ', 'T') + '+08:00')
  if (!category || !Number.isFinite(published) || published > Date.now() + 60000) return
  return {title, url, published, source, category}
}

function parseSina(raw) {
  const list = JSON.parse(raw).result.data.feed.list
  if (!list.length) throw Error('Empty Sina feed')
  const rows = []
  for (const row of list) {
    const text = String(row.rich_text || '').replace(/<[^>]*>/g, '').trim()
    const title = text.match(/^【([^】]+)】/)?.[1] || text.split(/[。\n]/)[0].slice(0, 80)
    if (!topic(title) || row.is_delete == 1) continue
    let url
    try { url = JSON.parse(row.ext).docurl } catch { continue }
    if (!/^https:\/\/finance\.sina\.com\.cn\/7x24\/\d{4}-\d\d-\d\d\/doc-[\w-]+\.shtml$/.test(url)) continue
    rows.push(item(title, url, row.create_time, '新浪财经 7×24'))
  }
  return rows.filter(Boolean)
}

function parseEastmoney(raw) {
  const list = JSON.parse(raw).data.list
  if (!list.length) throw Error('Empty Eastmoney feed')
  return list.filter(r => /^https:\/\/(finance|futures)\.eastmoney\.com\/a\/\d+\.html$/.test(r.uniqueUrl))
    .map(r => item(r.title, r.uniqueUrl, r.showTime, r.mediaName ? '东方财富 · ' + r.mediaName : '东方财富'))
    .filter(Boolean)
}

async function getMarket(path) {
  const source = sources[path]
  if (source.pending) return source.pending
  if (source.cache && Date.now() - source.cache.checked < source.ttl) return source.cache
  source.pending = run(curl, ['-fsSL', '--max-time', '12', source.url], {maxBuffer: 4 * 1024 ** 2})
    .then(({stdout}) => {
      const rows = source.parse(stdout)
      // Keep earlier matches as unrelated stories push them out of the rolling feed.
      const byUrl = new Map((source.cache?.rows || []).map(r => [r.url, r]))
      for (const row of rows) byUrl.set(row.url, row)
      const checked = Date.now()
      source.cache = {
        checked,
        rows: [...byUrl.values()].filter(r => checked - r.published < 7 * 86400000)
          .sort((a, b) => b.published - a.published).slice(0, 40)
      }
      return source.cache
    })
    .catch(error => {
      if (!source.cache) throw error
      return {...source.cache, stale: true}
    })
    .finally(() => { source.pending = null })
  return source.pending
}

module.exports = {getMarket, parseSina, parseEastmoney, curl}
