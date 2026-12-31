# TG Translate 隐私政策

[English](#english)

生效日期为 2026 年 12 月 30 日，适用于 TG Translate 浏览器扩展 1.2.1、1.2.2 和 1.3.0。

TG Translate 是独立开发的 Telegram 网页版翻译工具。扩展在浏览器里运行，直接连接你配置的模型服务。项目没有接收聊天记录或 API 密钥的自营中转服务器，不使用广告、分析 SDK 或追踪像素。

## 扩展在浏览器里处理什么

扩展在 web.telegram.org 读取当前页面加载的消息文字、引用、发言方向、对话类型以及区分对话、话题、发言人和消息所需的标识。它利用这些数据判断语言、定位原文、保持阅读位置并选择回复语言。页面尚未启用翻译时，也可能进行本地页面识别。扩展不要求提供 Telegram 登录凭据。

扩展使用 Chrome 的本地存储权限保存接口配置、API 密钥、自定义请求头、语言设置、术语、对话偏好和背景。译文缓存保存在本机 IndexedDB，缓存键包含对话和消息标识、原文散列及目标语言。这些数据不经扩展进行浏览器云同步。密钥保存在本机浏览器配置内，没有单独加密。请保护好设备和浏览器账号。

## 什么信息会离开设备

- **连接服务。** 你选择服务地址，授予相应网站访问许可，并确认数据发送范围。读取模型列表、保存并测试接口时，会向所选地址发送认证信息。试译内容会发给你勾选的每个服务。服务商也会收到连接所需的网络信息，例如 IP 地址。
- **翻译收件。** 默认对私聊和群启用自动翻译，频道默认关闭。扩展会根据当前可见区域及附近的待译消息分批请求。请求可能包含待译原文、引用、默认 15 条前文、批内夹在待译消息间的内容、发言人代号、对话类型、目标语言、人工及自动背景、翻译要求和相关术语。前文可能包含你自己发的文字。设置前文条数为 0 可排除前文、夹在中间的非待译消息及引用。对话背景和翻译要求仍可能发送。
- **翻译回复。** 只有在扩展输入框中按回车或点翻译时，才提交正在写的内容和按设置选取的上下文。扩展把结果填入 Telegram 草稿，供你核对。Telegram 可按其自身规则同步草稿。再次按 Telegram 的发送快捷键才会发给对方。未提交的输入仅在当前标签页内暂存，刷新后清空。
- **整理背景。** 默认开启。每累计 12 条新译文，扩展可将该对话最近最多 40 条原文、已有译文及旧摘要发给同一个服务，帮助后续翻译。此功能与前文条数分开控制，设为 0 后仍需单独关闭自动整理。
- **敏感信息。** 扩展会跳过已识别的 Telegram 官方通知和 Verification Codes 对话。普通消息、转发、引用、其他机器人发来的信息仍可能包含姓名、验证码、财务资料或其他敏感内容。请仅在有权分享的对话中使用。第三方模型可能产生错误译文，请在发送前检查。

扩展仅为这些用户选择的功能处理信息。项目不出售用户数据，不将其用于广告、信用评估或训练模型。扩展不能控制你选定的第三方如何记录、保留或使用请求。请在使用前查看该服务的隐私政策、数据处理条款和费用。远程服务使用 HTTPS，HTTP 仅允许本机回环地址。扩展不会跟随接口重定向。

## 保留、撤销和删除

- 在设置中关闭私聊、群或频道自动翻译，或在对话顶栏点双向箭头按钮单独关闭。可在配置接口前先调整默认范围。关闭某个对话的翻译会取消排队中的任务。已发出的数据无法撤回。
- 可在设置中清空译文缓存、清空所有对话偏好与背景、停用自动整理或删除接口及密钥。在 Chrome 扩展管理页面可以撤销网站访问许可。刷新已打开的 Telegram 标签页可清空本页临时状态。
- 缓存在安装、更新及浏览器启动时清理，删除超过 120 天的条目，并限制到最近 30,000 条。两次清理之间可能暂时超出。配置和背景保留到用户修改、删除或卸载扩展。卸载不会删除由 Telegram 或模型服务保存的内容。对这部分数据的删除请求请联系相应服务商。

## 联系

政策更新会在此页发布。可通过 [GitHub Issues](https://github.com/akakenle/tg-translate/issues) 联系维护者。Issues 公开可见，请勿上传真实聊天、密钥、验证码或个人身份信息。

## English

### TG Translate privacy policy

Effective December 30, 2026, for extension versions 1.2.1, 1.2.2 and 1.3.0.

TG Translate is an independent extension for Telegram Web. It connects directly to the model service you configure. The project runs no relay server for chats or API keys and uses no ads, analytics SDKs or tracking pixels in the extension.

### What the extension handles locally

On web.telegram.org, the extension reads loaded messages, quotes, message direction, chat type and identifiers needed to distinguish chats, topics, speakers and messages. It may identify elements on the page even when translation is disabled. It does not ask for your Telegram login credentials.

The extension uses Chrome’s local storage to save connection details, API keys, custom request headers, language settings, terminology, chat preferences and background notes. The local IndexedDB translation cache uses keys containing chat and message identifiers, a hash of the source text and the target language. The extension does not sync these data through the browser. Keys have no separate layer of encryption. Protect access to your device and browser profile.

### What goes to the service you choose

- **Connections.** You choose an endpoint, grant site access and confirm the scope of data sharing. Listing models and testing the connection send authentication details to that endpoint. Trial translations go to each selected service. Services also receive network information such as your IP address.
- **Incoming messages.** Automatic translation starts enabled for private chats and groups, with channels off. Requests batch messages in and near the visible area. They may include the text to translate, quoted text, previous messages (15 by default), intervening messages, speaker labels, chat type, target language, background notes, summaries, instructions and relevant terminology. Context can include your own messages. Setting previous messages to zero excludes prior, intervening and quoted messages. Background notes and instructions may still be included.
- **Replies.** The extension submits your text with the configured context only when you press Enter in its translation box or click Translate. The translated text goes into a Telegram draft. Telegram may sync drafts across devices. Use Telegram’s send shortcut or button to send the message. Unsubmitted input stays in the current tab until it is refreshed.
- **Automatic summaries.** By default, after every 12 new translations the same model may receive up to 40 recent messages and translations plus the previous summary. Turn this off separately, even if the previous-message count is zero.
- **Sensitive information.** The extension skips recognized official Telegram notifications and Verification Codes chats. Other messages, bots and forwards can contain names, verification codes, financial information or other sensitive details. Translate only what you have permission to share. Check translations before sending.

The extension uses these data for user-selected features. The project does not sell user data or use them for advertising, credit assessments or model training. Review your provider’s terms, privacy practices and fees. The project cannot control third-party logging or retention. Remote connections require HTTPS. Only loopback addresses can use HTTP. The extension does not follow endpoint redirects.

### Retention and deletion

- Adjust automatic translation for private chats, groups and channels before configuring a model. Use the two-arrow button in a chat to switch translation off. This cancels queued work for that chat. It cannot recall data already sent.
- Settings let you clear translations, remove chat preferences and background notes, turn off automatic summaries or delete connections and keys. Revoke site access through Chrome’s extension manager. Refresh open Telegram tabs to clear temporary page state.
- On installation, update and browser startup, cleanup removes cached entries older than 120 days and keeps at most 30,000 recent entries. Limits may be exceeded between cleanups. Settings and notes remain until changed, deleted or uninstalled. Uninstalling does not remove content held by Telegram or a model provider. Contact the relevant provider for deletion requests.

Updates appear on this page. Contact the maintainer through [GitHub Issues](https://github.com/akakenle/tg-translate/issues). Issues are public. Do not include private chats, keys, verification codes or personal information.
