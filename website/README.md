# TG Translate 官网

线上入口为 [tgtranslate.app](https://tgtranslate.app/)，[简体中文](https://tgtranslate.app/zh-hans/)使用独立路径。网站与浏览器扩展分开构建。网页中的聊天演示只在本地切换预设文本，不调用翻译接口，不连接 Telegram，也不需要登录。

## 本地构建和检查

从仓库根目录运行，使用 Node.js 24 和锁文件里的 Playwright。

```sh
npm ci
npx playwright install chromium
npm run site:build
npm run site:test
```

静态产物位于 `website/dist/`。测试在浏览器中离线加载静态文件，检查 SEO 标记、跨语言链接、五种屏幕宽度和交互。验证已部署站点可以运行 `LIVE=1 node website/check.mjs`。

## 更新内容

- 每个语种在 `locales/` 有一个 UTF-8 文本文件，以 `en.txt` 为模板。八行依次是页面标识及标题、简介、导航、演示、功能、安装、问答和页脚。字段以竖线分开，首字段使用规范 BCP 47 语言标签。新的从右到左语言还要在构建脚本里标记方向。
- 每个网址都能直接返回完整 HTML。英文首页为默认页，其他语种使用小写路径。首页按浏览器语言显示快捷链接，不强制跳转。构建脚本生成双向 hreflang 链接、规范网址、结构化数据、robots.txt 和 sitemap.xml。
- 英语、西班牙语、葡萄牙语和俄语的设置对照说明在 `guides.json`。用 `#settings` 可直接展开。对应的 15 秒视频位于 `public/assets/draft-<语言代码>.mp4`，均为虚构示例，不会自动播放。
- 首页和安装指南都链接到 Chrome 网上应用店的正式条目。商店版本可能与 GitHub 发布版不同，官网不展示仓库版本号。网站不打包密钥、API 配置、浏览器会话或真实聊天。
- 预览图来自本项目的界面，实际截图来自 store 目录。Manrope 字体由 Fontsource 提供，授权见 public/manrope-LICENSE.txt。

## Cloudflare 生产部署

使用有权管理该域名的 Cloudflare 账户登录 Wrangler。从仓库根目录运行。只部署静态目录，无需服务器端脚本或数据库。

```sh
npm run site:test
npx wrangler deploy --config website/wrangler.jsonc
npx wrangler deploy --config website/www.jsonc
LIVE=1 node website/check.mjs
```

主域名使用 tgtranslate-site。www 单独使用 tgtranslate-www，保留请求路径并永久跳转到主域名。两个部署都关闭了 workers.dev 和预览地址。

如果使用 IndexNow，构建前在 `website/.indexnow` 放置本站的 32 位十六进制验证字符串。此文件不提交到 Git，构建时会按协议在站点根目录生成对应的验证文件。更换部署环境时请保留验证字符串，或生成新的字符串后重新验证。部署不会自动提交网址。

## 搜索监测与验证

正式站的 Search Console 资源是 [https://tgtranslate.app/](https://search.google.com/search-console?resource_id=https%3A%2F%2Ftgtranslate.app%2F)。首页用 HTML 标签验证。发布前保留本工作区的 `website/.google-site-verification`，内容为 Google 提供的 meta 标签中的 content 值。与 `.indexnow` 一样，它不随仓库分发。换环境发布时要先恢复两份验证文件，避免丢失所有权。无需重新验证、重复提交 sitemap 或逐日请求收录。

每日巡检从根目录执行，按以下顺序读取数据。

1. 运行 `npm run site:build` 和 `SEO_ONLY=1 node website/check.mjs`。以禁用脚本的方式请求线上页面，同时检查线上 robots、站点地图和永久跳转。发布前另跑 `npm run site:test`，发布后运行 `LIVE=1 node website/check.mjs` 做完整交互回归。
2. 运行 `node website/search-console.mjs`。如果显示 `credentials_missing`，在配有本机浏览器的工作区**继续执行** `node .seo/google.mjs`，通过已授权的万能浏览器读取站点地图及效果报告。浏览器脚本与报告只保存在本机，具体操作见 `.seo/README.md`。处理中的报表留空，不能填成 0。
3. 运行 `node website/traffic.mjs`，读取 Cloudflare 昨日 UTC 统计。需要现有 Wrangler 登录或环境变量 CLOUDFLARE_API_TOKEN，且能读取该站点及其分析数据。请求数可能包含机器人、巡检和重复请求，不能用来估计自然搜索点击。
4. 每天将结果与已发布的变更、待复查日期写入 `.seo/YYYY-MM-DD.md`。比较最近有数据的 7 天和 28 天与各自前一期。CTR 使用总点击除以总展示，排名按展示次数加权。缺日时不计算完整周期增减。搜索报告和密钥均不得放入 public、dist 或 Git。

可选的只读 API 方式支持 GSC_ACCESS_TOKEN 或 GSC_CREDENTIALS_FILE，后者指向仓库外已有读取权限的服务账号 JSON。仅请求 webmasters.readonly。先查域资源，权限不足或资源不存在时查 HTTPS 前缀资源。使用 `node --test website/search-console.test.mjs` 检查时区、缺失日期和加权统计。

## 服务引导与金额测算

英文入口为 [/#providers](https://tgtranslate.app/#providers)，其他语言在各自网址后加同一锚点。官网和扩展共用 `src/options/starters.json` 的服务、模型、密钥入口和价格链接，不在网站收集或代填密钥。更新模型时同步复核 Messages 支持、服务商标价及限时优惠。官网和扩展统一按指定线路的优惠价举例，不显示截止时间，也不根据日期推断续期。调整示例费率时更新 `src/options/budget.ts`，折扣比例变化时同步 24 种语言的 `src/options/estimates.json`。

**2027-01-01 样本**　[AIHubMix 说明](https://aihubmix.com/blog/how-to-use-deepseek-v4-1-flash-1214-setup-keys-and-first-call)和[模型页](https://aihubmix.com/model/deepseek-v4.1-flash-1214)提供活动参考费率和线路详情。每百万输入 / 输出 token 的常规参考价为 0.1617 / 0.6468 美元，活动算例为 0.0485 / 0.194 美元。费率是当日参考，非全渠道保证。1 美元表示已用额度，不是最低充值额。

为复核字符数，分别将下列每一行原文传给 `src/worker/prompt.ts` 的 `buildTranslationPrompt`。使用 outgoing、private、en，单条消息为 `{who:'me',key:'draft',text}`，其余上下文、背景、术语、摘要和自定义指令留空。按 [DeepSeek 官方 V4 分词器](https://api-docs.deepseek.com/zh-cn/quick_start/token_usage/) 不加特殊 token 分别统计 system 和 user，以及带单个 `<t id="311">…</t>` 标签的人工拟译，不代表真实模型回复。

| 中文原文 | 英文样例 |
| --- | --- |
| 这批货预计周五从仓库发出，下周一能送达。 | We expect to ship from our warehouse on Friday and deliver next Monday. |
| 请您确认收货地址和联系电话是否仍然有效。 | Please confirm that your shipping address and phone number are still valid. |
| 如果需要更改地址，请在明天下午前告诉我。 | If you need to change the address, please let me know by tomorrow afternoon. |
| 本次订单共百件，分两箱寄出，每箱五十件。 | Your order of 100 items will ship in two boxes of 50 each. |
| 快递取件后我会把物流单号发给您，请查收。 | I'll send you the tracking number once the courier picks it up. Please keep an eye out for it. |

100 个中文字符（含标点）拆 5 条回复，共 1,146 输入、117 输出 token。每美元可处理字符数为 `100 × 1,000,000 / (1146 × 输入价 + 117 × 输出价)`。若每条都带 15 条同长度前文（循环上表 3 遍，先对方后自己交替），输入升至 2,661。按缓存未命中、不含服务端封装、推理、额外摘要和重试估算。收件与草稿的提示词不同，不能直接将本例套用到收件翻译。
