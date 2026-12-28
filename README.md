# 金价走势与预测

[打开网页](https://oashua.github.io/gold-price-forecast/)

浏览纽约黄金 CFD 日线、人民币每克折算价、技术指标和财经快讯。点选一根 K 线即可查看该日的开高低收、实体和影线。走势图与均线均以美元／金衡盎司计价。技术面分析使用最近的有效日线，不包含新闻情绪或经回测的预测概率。

## 在线版

GitHub Pages 托管静态文件。GitHub Actions 计划从每小时第 3 分钟起，每隔 5 分钟构建一次。推送到 main 或手动运行工作流也会触发构建。调度和部署可能延迟。浏览器在前台每分钟检查已发布的数据，刷新按钮只重新加载最新快照。长时间无仓库活动时 GitHub 可能停用定时任务，可在 Actions 中重新启用。

构建时各来源独立更新。某个来源失败时优先使用上次发布的数据，页面注明缓存。首次构建没有历史发布时可使用随仓库附带的行情和美联储快照。所有来源同时失败且存在历史发布时保留上一次部署。

## 本地版

需要 Node.js 22 与 curl。Windows 可双击 启动.cmd，也可在仓库根目录运行以下命令。

```sh
node server.cjs
```

打开 [本地网页](http://127.0.0.1:8765/)。本地版由 Node 服务按请求获取各源数据。运行 `node build-pages.cjs` 可生成静态版，使用 HTTP 服务器预览 public 目录。无需 API 密钥或第三方 npm 包。

## 数据与限制

- [新浪财经 GC](https://finance.sina.com.cn/futures/quotes/GC.shtml) 提供日线，盘中最后一根可能尚未收盘。报价可能延迟，与交易所期货、金店零售价可能存在差异。
- [欧洲央行](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html) 的欧元参考汇率用于折算。人民币每克参考价 = 美元每金衡盎司 × (EUR/CNY 报价 ÷ EUR/USD 报价) ÷ 31.1034768。使用行情日或之前最近的有效汇率，相隔超过 7 天时停止折算。
- [新浪财经快讯](https://finance.sina.com.cn/7x24/)、[东方财富黄金](https://futures.eastmoney.com/news/ahj.html) 和 [美联储货币政策公告](https://www.federalreserve.gov/feeds/feeds.htm) 提供标题与原文链接。关键词筛选可能漏报、误报。

仅供学习和研究，不构成投资建议。外部数据及文章权利归相应提供方。
