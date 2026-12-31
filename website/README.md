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
