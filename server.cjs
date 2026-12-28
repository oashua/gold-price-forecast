const fs=require('node:fs'),http=require('node:http'),run=require('node:util').promisify(require('node:child_process').execFile)
process.chdir(__dirname)
const {getMarket,curl}=require('./market.cjs')
const {minuteURL,parseMinuteResponse}=require('./intraday.js')
let minuteCache,minutePending
async function loadMinutes(){
 if(minuteCache && Date.now()-minuteCache.time<15000)return minuteCache.data
 if(!minutePending){
  minutePending=run(curl,['-fsSL','--max-time','10',minuteURL]).then(({stdout})=>{
    const data=parseMinuteResponse(stdout)
    if(minuteCache && minuteCache.data.at(-1)[0]>data.at(-1)[0])return minuteCache.data
    minuteCache={data,time:Date.now()}
    return data
  }).finally(()=>{minutePending=null})
 }
 return minutePending
}
let fxCache
async function exchangeRates(){
 if(fxCache && Date.now()-fxCache.time<600000)return fxCache.rates
 const {stdout}=await run(curl,['-fsSL','--max-time','10','https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml'])
 const rates={}
 for(const [,date,xml] of stdout.matchAll(/<Cube\s+time=['"](\d{4}-\d\d-\d\d)['"]>([\s\S]*?)<\/Cube>/g)){
   const usd=Number(xml.match(/currency=['"]USD['"]\s+rate=['"]([\d.]+)['"]/)?.[1])
   const cny=Number(xml.match(/currency=['"]CNY['"]\s+rate=['"]([\d.]+)['"]/)?.[1])
   if(usd>0 && cny>0 && Number.isFinite(cny/usd))rates[date]=cny/usd
 }
 if(!Object.keys(rates).length)throw Error('Missing ECB rates')
 fxCache={time:Date.now(),rates}
 return rates
}
const urls=['https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20data=/GlobalFuturesService.getGlobalFuturesDailyKLine?symbol=GC','https://www.federalreserve.gov/feeds/press_monetary.xml']
function parse(s,i){
 if(i)return [...s.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0,4).map(([,t])=>['title','link','pubDate'].map(k=>t.split('<'+k+'>')[1].split('</')[0].replace('<![CDATA[','').replace(']]>','').trim())).filter(a=>a[1].startsWith('https://www.federalreserve.gov/'))
 return JSON.parse(s.slice(s.indexOf('['),s.lastIndexOf(']')+1)).slice(-350).map(r=>[r.date,+r.open,+r.high,+r.low,+r.close]).filter(([d,o,h,l,c])=>/^\d{4}-\d\d-\d\d$/.test(d)&&l>0&&l<=Math.min(o,c)&&h>=Math.max(o,c)&&isFinite(h))
}
async function loadSeries(i){
 const {stdout}=await run(curl,['-fsSL','--max-time','12',urls[i]])
 const a=parse(stdout,i)
 if(a.length<(i?1:310))throw Error('Incomplete response')
 return a
}
module.exports={loadSeries,exchangeRates,loadMinutes}
if(require.main===module && process.argv.includes('--seed')){
 const data=['gc.tmp','fed.tmp'].map((p,i)=>parse(fs.readFileSync(p,'utf8'),i))
 console.log(data[0].length,data[0].slice(-2),data[1].length)
 fs.writeFileSync('snapshot.js','window.seed='+JSON.stringify(data))
}else if(require.main===module){
 http.createServer(async(req,res)=>{
 const i=['/prices','/news'].indexOf(req.url)
 res.setHeader('Cache-Control','no-store')
 if(req.url==='/fx'||req.url==='/intraday'){
   res.setHeader('Content-Type','application/json; charset=utf-8')
   try { res.end(JSON.stringify(await (req.url==='/intraday'?loadMinutes():exchangeRates()))) }
   catch { res.writeHead(502).end() }
   return
 }
 if(req.url==='/flash'||req.url==='/gold'){
   res.setHeader('Content-Type','application/json; charset=utf-8')
   try { res.end(JSON.stringify(await getMarket(req.url))) }
   catch { res.writeHead(502).end() }
   return
 }
 if(i>=0)try{
 res.end(JSON.stringify(await loadSeries(i)))
 }catch{res.writeHead(502).end()}
 else if(['/','/index.html','/snapshot.js','/intraday.js'].includes(req.url)){
 res.setHeader('Content-Type',req.url.endsWith('js')?'application/javascript':'text/html; charset=utf-8')
 res.end(fs.readFileSync(req.url.endsWith('js')?req.url.slice(1):'index.html'))
 }else res.writeHead(404).end()
 }).listen(8765,'127.0.0.1',()=>console.log('http://127.0.0.1:8765'))
}
