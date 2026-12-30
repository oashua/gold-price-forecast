'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {dailyView, tradeDate, parseDailyRows, parseMinutes} = require('../intraday.js')

const bj = stamp => Date.parse(stamp + ':00+08:00')
const lastDay = ['2026-12-29', 3607, 3637.7, 3550.2, 3555.9]
const liveDay = ['2026-12-30', 3558.7, 3567.3, 3541.3, 3553.1]
const history = Object.freeze([Object.freeze(lastDay), Object.freeze(liveDay)])
const start = bj('2026-12-30T07:00')
const tick = bj('2026-12-30T10:31')
const points = [[start,3557.523,null],[tick,3563.62,null]]

test('live close follows minutes, preserving actual open, intraminute extremes and history', () => {
  const view = dailyView(history,points,tick)
  assert.equal(view.live,true)
  assert.equal(view.estimated,false)
  assert.deepEqual(view.rows.at(-1),['2026-12-30',3558.7,3567.3,3541.3,3563.62])
  assert.equal(view.rows[0],lastDay)
  assert.equal(history[1][4],3553.1)
  const breakout = [...points,[tick+60000,3530,null],[tick+120000,3580,null]]
  assert.deepEqual(dailyView(history,breakout,tick+120000).rows.at(-1),
    ['2026-12-30',3558.7,3580,3530,3580])
})

test('a new session appends one estimated candle until its own daily data is published', () => {
  const result = dailyView([lastDay],points,tick)
  assert.equal(result.estimated,true)
  assert.deepEqual(result.rows, [lastDay,['2026-12-30',3557.523,3563.62,3557.523,3563.62]])
  assert.equal(dailyView(history,points,tick).rows.length,2)
  const rollover = [[bj('2026-12-31T07:00'),3701,null]]
  const rolled = dailyView(history,rollover,rollover[0][0])
  assert.equal(rolled.rows[1],liveDay)
  assert.deepEqual(rolled.rows[2],['2026-12-31',3701,3701,3701,3701])
})

test('Beijing midnight stays on the same GC date, winter and summer breaks are distinct', () => {
  for (const [stamp,day] of [
    ['2026-12-31T00:01','2026-12-30'],['2026-12-31T05:59','2026-12-30'],
    ['2026-12-31T06:00',null],['2026-12-31T07:00','2026-12-31'],
    ['2026-07-08T04:59','2026-07-07'],['2026-07-08T05:00',null],
    ['2026-07-08T06:00','2026-07-08'],['2026-07-11T04:59','2026-07-10'],
    ['2026-07-11T06:00',null],['2026-07-12T20:00',null],
    ['2026-07-13T05:59',null],['2026-07-13T06:00','2026-07-13']
  ]) assert.equal(tradeDate(bj(stamp)),day,stamp)
  const night = bj('2026-12-31T01:15')
  const result = dailyView(history,[...points,[night,3566,null]],night)
  assert.equal(result.live,true)
  assert.equal(result.rows.at(-1)[0],'2026-12-30')
  assert.equal(result.rows.at(-1)[4],3566)
})

test('stale, cross-session, future and closed-market minutes never overwrite daily data', () => {
  const end = bj('2026-12-31T05:59')
  for (const [series,now] of [
    [[],tick],[points,tick+301000],[points,tick-120000],
    [[[start-7200000,3700,null],...points],tick],
    [[...points,[end,3600,null]],end+60000]
  ]) assert.equal(dailyView(history,series,now).rows,history)
  const newer = [...history,['2026-12-31',3500,3600,3400,3550]]
  assert.equal(dailyView(newer,points,tick).rows,newer)
})

test('Sina normalization rejects short daily series and uses the latest minute revision', () => {
  assert.throws(()=>parseDailyRows([]))
  const minute = p=>['10:31',p,'0','0','3555.243','2026-12-30 10:31:00']
  assert.deepEqual(parseMinutes([minute(3563.62),minute(3564.808)],tick), [[tick,3564.808,3555.243]])
})
