'use strict'

const minuteURL = 'https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20data=/GlobalFuturesService.getGlobalFuturesMinLine?symbol=GC&type=1'

const dailyURL = 'https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20data=/GlobalFuturesService.getGlobalFuturesDailyKLine?symbol=GC'

function parseDailyRows(raw) {
  if (!Array.isArray(raw)) throw Error('Missing daily series')
  const rows = []
  for (const item of raw.slice(-350)) {
    if (!item) continue
    const {date,open,high,low,close} = item
    const [o,h,l,c] = [open,high,low,close].map(Number)
    if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || ![o,h,l,c].every(Number.isFinite) ||
        l<=0 || l>Math.min(o,c) || h<Math.max(o,c)) continue
    if (rows.length && date<=rows.at(-1)[0]) throw Error('Unordered daily series')
    rows.push([date,o,h,l,c])
  }
  if (rows.length<310) throw Error('Incomplete daily series')
  return rows
}

// Globex GC: 18:00 to 17:00 New York time. Use the trade date, not
// Beijing midnight, for both the provisional candle and its FX conversion.
const nyTime = new Intl.DateTimeFormat('en-US',{
  timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',hourCycle:'h23'
})
function tradeDate(ms) {
  const parts = Object.fromEntries(nyTime.formatToParts(ms).map(p=>[p.type,p.value]))
  const hour = Number(parts.hour)
  if (hour===17) return null
  const day = new Date(Date.UTC(+parts.year, +parts.month-1, +parts.day+(hour>=18?1:0)))
  if (day.getUTCDay()===0 || day.getUTCDay()===6) return null
  return day.toISOString().slice(0,10)
}

// Always derive from the original USD daily series. Never write a live
// close back into history, even when a tab stays open across the break.
function dailyView(history, points, now=Date.now()) {
  const original = {rows:history,live:false,estimated:false}
  if (!points.length) return original
  const [time,price] = points.at(-1)
  const day = tradeDate(time)
  if (!day || time>now+60000 || now-time>5*60000 ||
      tradeDate(now)!==day || tradeDate(points[0][0])!==day) return original
  const [date,open,high,low] = history.at(-1)
  if (date>day) return original
  const values = points.map(p=>p[1])
  const max = Math.max(...values), min = Math.min(...values)
  if (day>date) {
    // The daily endpoint may not yet list the new session.
    const candle = [day,values[0],max,min,price]
    return {rows:[...history,candle],live:true,estimated:true}
  }
  const candle = [day,open,Math.max(high,max),Math.min(low,min),price]
  return {rows:[...history.slice(0,-1),candle],live:true,estimated:false}
}

// The first row prefixes the usual six fields with four session fields.
// Use full Beijing timestamps, including the calendar date after midnight.
function parseMinutes(rows, now = Date.now()) {
  if (!Array.isArray(rows) || rows.length > 1600) throw Error('Invalid minute series')
  const byTime = new Map()
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 6) continue
    const stamp = row.at(-1)
    if (typeof stamp !== 'string' || !/^\d{4}-\d\d-\d\d \d\d:\d\d:00$/.test(stamp)) continue
    const ms = Date.parse(stamp.replace(' ', 'T') + '+08:00')
    const price = Number(row.at(-5)), mean = Number(row.at(-2))
    if (!Number.isFinite(ms) || ms > now + 60000 || !(price > 0 && Number.isFinite(price))) continue
    byTime.set(ms, [ms, price, mean > 0 && Number.isFinite(mean) ? mean : null])
  }
  const points = [...byTime.values()].sort((a, b) => a[0] - b[0])
  if (!points.length || points.at(-1)[0] - points[0][0] >= 86400000) throw Error('No valid trading session')
  return points
}

function parseMinuteResponse(body) {
  const raw = JSON.parse(body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1))
  return parseMinutes(raw.minLine_1d)
}

if (typeof module !== 'undefined') module.exports = {minuteURL, dailyURL, parseMinutes, parseMinuteResponse, parseDailyRows, tradeDate, dailyView}

// Both Sina feeds are JSONP. Keep scripts in an opaque-origin frame and
// validate the returned data in the parent before using it.
function publicMinutes() {
  return publicSeries(minuteURL, 'data.minLine_1d', parseMinutes)
}
function publicDays() {
  return publicSeries(dailyURL, 'data.slice(-350)', parseDailyRows)
}
function publicSeries(url, field, parse) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.setAttribute('credentialless', '')
    frame.referrerPolicy = 'no-referrer'
    const nonce = crypto.randomUUID().replaceAll('-', '')
    const target = JSON.stringify(location.origin)
    const timer = setTimeout(() => finish(Error('Sina request timed out')), 10000)
    function finish(error, series) {
      clearTimeout(timer)
      window.removeEventListener('message', receive)
      frame.remove()
      if (error) reject(error)
      else resolve(series)
    }
    function receive(event) {
      if (event.source !== frame.contentWindow || event.origin !== 'null') return
      try { finish(null, parse(event.data)) }
      catch (error) { finish(error) }
    }
    window.addEventListener('message', receive)
    frame.srcdoc = `<meta name="referrer" content="no-referrer">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
      <script nonce="${nonce}" src="${url}&amp;_=${Date.now()}" charset="gbk"></script>
      <script nonce="${nonce}">parent.postMessage(window.${field}, ${target})</script>`
    document.body.append(frame)
  })
}

function plotMinutes(canvas, points, cursor) {
  const ctx = canvas.getContext('2d')
  const width = canvas.clientWidth, height = canvas.clientHeight
  const scale = window.devicePixelRatio || 1
  canvas.width = width * scale
  canvas.height = height * scale
  ctx.scale(scale, scale)
  ctx.font = '12px Arial'
  const right = width - 70, bottom = height - 35, left = 5
  const priceColor = '#a66c00', avgColor = '#586682'
  const first = points[0][0], end = points.at(-1)[0]
  const values = points.flatMap(r => r[2] == null ? [r[1]] : [r[1],r[2]])
  const low = Math.min(...values), high = Math.max(...values)
  const pad = Math.max(0.1, (high-low)*0.08)
  const x = time => left + (time-first)/Math.max(60000,end-first)*(right-left)
  const y = price => 12 + (high+pad-price)/(high-low+pad*2)*(bottom-12)
  function stroke(x1,y1,x2,y2,color) {
    ctx.strokeStyle=color
    ctx.lineWidth=1
    ctx.beginPath()
    ctx.moveTo(x1,y1)
    ctx.lineTo(x2,y2)
    ctx.stroke()
  }
  for(let i=0;i<=5;i++){
    const value=low-pad+i*(high-low+pad*2)/5
    stroke(left,y(value),right,y(value),'#eae3d4')
    ctx.fillStyle='#716652'
    ctx.fillText(f(value),right+9,y(value)+4)
  }
  const target=(end-first)/60000/Math.max(1,Math.floor((right-left)/70))
  const step=60000*([1,2,5,10,15,30,60,120,180,240,360,480,720].find(v=>v>=target)||1440)
  const ticks=[first]
  for(let t=Math.ceil((first+28800000)/step)*step-28800000;t<end;t+=step){
    if(x(t)-left>=50 && right-x(t)>=50)ticks.push(t)
  }
  if(end>first)ticks.push(end)
  for(const t of ticks){
    const xx=x(t)
    stroke(xx,12,xx,bottom,'#f4eee2')
    ctx.fillStyle='#716652'
    ctx.textAlign=t===first?'left':t===end?'right':'center'
    ctx.fillText(beijing(t).slice(11),xx,bottom+21)
  }
  ctx.textAlign='left'
  const fade=ctx.createLinearGradient(0,12,0,bottom)
  fade.addColorStop(0,'rgba(230,164,19,.34)')
  fade.addColorStop(1,'rgba(240,182,46,.025)')
  ctx.lineJoin='miter'
  ctx.miterLimit=2
  // Draw disjoint segments across missing minutes instead of interpolating outages.
  function series(field,color,weight,area){
    let start=null,last=null
    function finish(){
      if(last==null)return
      ctx.strokeStyle=color
      ctx.lineWidth=weight
      ctx.stroke()
      if(area){
        ctx.lineTo(x(last),bottom)
        ctx.lineTo(x(start),bottom)
        ctx.closePath()
        ctx.fillStyle=fade
        ctx.fill()
      }
      start=last=null
    }
    for(const row of points){
      const t=row[0],value=row[field]
      if(value==null || (last!=null && t-last>60000))finish()
      if(value==null)continue
      if(start==null){ctx.beginPath();ctx.moveTo(x(t),y(value));start=t}
      else ctx.lineTo(x(t),y(value))
      last=t
    }
    finish()
  }
  series(1,priceColor,1.8,true)
  series(2,avgColor,1.7,false)
  const desired=cursor==null?end:first+(end-first)*(cursor-left)/Math.max(1,right-left)
  const selected=points.reduce((a,b)=>Math.abs(b[0]-desired)<Math.abs(a[0]-desired)?b:a)
  const xx=x(selected[0]),yy=y(selected[1])
  ctx.setLineDash([4,4])
  if(cursor!=null)stroke(xx,12,xx,bottom,'#998156')
  stroke(left,yy,right,yy,'#998156')
  ctx.setLineDash([])
  ctx.fillStyle='#664405'
  ctx.fillRect(right+3,yy-10,67,20)
  ctx.fillStyle='white'
  ctx.fillText(f(selected[1]),right+9,yy+4)
  for(const row of [points.at(-1),selected]){
    const px=x(row[0])-3.5,py=y(row[1])-3.5
    ctx.fillStyle='#664405'
    ctx.fillRect(px,py,7,7)
    ctx.strokeStyle='white'
    ctx.lineWidth=1.5
    ctx.strokeRect(px,py,7,7)
  }
  if(cursor!=null){
    const offset=Math.max(0,Math.min(xx-24,right-48))
    ctx.fillStyle=priceColor
    ctx.fillRect(offset,bottom+6,48,21)
    ctx.fillStyle='#fff'
    ctx.fillText(beijing(selected[0]).slice(11),offset+8,bottom+21)
  }
  return selected
}
