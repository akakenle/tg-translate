# Chrome 网上应用店资料

## TG Translate — Two-way translation for Telegram Web

Read a translation under each original message in Telegram Web K or A. Type a reply in your language, press Enter in the upper box and review the translated draft before sending.

- Use desktop Chrome 144 or later. Settings support 24 interface languages. Choose your display language separately from the languages you translate.
- Connect a local model or your own Anthropic Messages-compatible service. The extension is free and open source. API usage may cost extra.
- Private chats and groups are enabled by default. Choose the scope before saving your connection. The provider you choose receives messages, submitted replies and selected context, which may include your messages. Disable automatic summaries separately to limit shared data.
- Set a target language, add context per chat and compare models with sample messages. The in-chat controls are currently in Chinese.

This independent extension is not affiliated with Telegram.

## TG Translate — Telegram 双向翻译

在 Telegram Web 上和海外同事、客户或朋友聊天，原文下方直接显示译文。回复时用你习惯的语言写，TG Translate 会参考对方最近使用的语言，把译文填入 Telegram 的草稿框。确认后再按一次回车发送。

- 在同一个聊天窗口对照原文与译文，支持 Telegram Web K 与 Web A。
- 在上方翻译框按 Enter 翻译，Shift + Enter 换行。翻译完成后光标移到草稿末尾，可继续修改。发送快捷键遵循 Telegram 的设置。已有草稿会保留。
- 给不同对话设置目标语言、人物关系和术语。可选用聊天上下文和自动背景摘要。
- 使用自己的 Anthropic Messages 兼容接口或本机模型，支持试译对比。在线模型可能需要单独付费。

设置页支持 24 种语言，默认跟随浏览器，也可手动选择。在线预设仅提供国际接口。首次使用需要在设置中配置模型地址、API 密钥与模型名称。默认翻译私聊和群消息，跳过中文和英文。若要把英语译成中文，请把目标语言设为简体中文，并在「我看得懂」中取消勾选英语。

数据由浏览器直接发送给你配置的模型服务，可能包含消息、引用、你发过的文字、你提交的回复和对话背景。你可以关闭不需要的对话类型、将前文条数设为 0 并关闭自动整理。请仅在有权分享的对话中使用。TG Translate 是独立的开源工具，与 Telegram 官方无隶属关系。

## 链接与素材

- [项目主页](https://github.com/akakenle/tg-translate)
- [支持与反馈](https://github.com/akakenle/tg-translate/issues)
- [隐私政策](https://github.com/akakenle/tg-translate/blob/main/PRIVACY.md)
- [图标](../static/icons/128.png) · [宣传图](promo-440x280.png)
- [阅读和输入](01-chat.png) · [译文进入草稿](02-reply.png) · [对话设置](03-panel.png)
- 商店包由 `npm run package` 生成，使用 `release/` 中以 `-store.zip` 结尾的文件。

## 权限及数据处理

唯一用途是翻译 Telegram 网页版中的聊天消息和用户提交的回复。

- `storage` 用于在本机保存模型连接、密钥、偏好和对话背景。译文缓存在浏览器 IndexedDB 中。
- `https://web.telegram.org/*` 用于在聊天页读取消息、显示译文、保存阅读位置并把回复填入原生编辑器。
- 可选 HTTPS 站点权限用于用户指定的兼容模型地址。只有添加、编辑或授权接口时才请求相应来源。可选 HTTP 权限仅限本机回环地址，供本机模型使用。
- 扩展不执行远程代码。模型返回的内容作为文本处理。项目不运营翻译中转服务。
- 处理的信息包括个人通信、网站内容、用户输入、身份验证信息和用于区分对话及消息的标识。用户指定的服务商可以看到请求及来自用户网络连接的 IP 地址。详细情况见隐私政策。

## 复核步骤

1. 安装后，在自动打开的设置页选择服务或自定义接口。使用测试用的 Messages 兼容服务和凭据，阅读数据说明，确认后按「保存并测试」。
2. 先在「试译」运行示例对话。此步骤不需要登录 Telegram。
3. 在 Telegram Web 中使用测试账号和非敏感测试对话。例如收到韩语「금요일에 봬요!」，在默认设置下应显示英文译文。
4. 在新增输入框输入「周五见！」，按一次回车。检查下方出现韩语草稿且没有自动发送。清空草稿即可结束测试。
5. 在顶栏点双向箭头按钮关闭本对话翻译。译文与扩展输入框应消失。

仓库另提供离线浏览器测试，参见 [e2e/README.md](../e2e/README.md)。测试数据为虚构内容，未在公开资料中放入真实账号或密钥。
