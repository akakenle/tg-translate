# TG Translate · Two-way translation for Telegram Web

[Try the demo](https://tgtranslate.app/) · [Add to Chrome](https://chromewebstore.google.com/detail/hgcijmahkmnohdcfaobkdkfacilbjgcg?utm_source=github&utm_medium=referral&utm_campaign=readme) · [Español](https://tgtranslate.app/es/#setup) · [Português](https://tgtranslate.app/pt/#setup) · [Русский](https://tgtranslate.app/ru/#setup) · [简体中文](#中文说明)

Read the translation under each message in Telegram Web K or A. Write in your language and press **Enter in the upper translation box**. The reply appears in Telegram’s editable draft. Check the names, numbers and dates before you send.

> **“¿Llega el viernes?”** means “Will it arrive on Friday?” If Friday is the shipping date, you can write “It ships Friday and should arrive Monday.” Check the Spanish draft before sending it.

The extension is free and [MIT-licensed](LICENSE). Bring an Anthropic Messages-compatible endpoint or run a model locally with [LM Studio](https://lmstudio.ai/docs/developer/anthropic-compat) or Ollama. Hosted providers may charge for API calls. The [interactive demo](https://tgtranslate.app/) uses sample messages and needs no account or API key.

[Watch a 15-second example](https://tgtranslate.app/assets/draft-en.mp4) · [Try one unsent reply and tell us where you got stuck](https://github.com/akakenle/tg-translate/issues/1)

## Choose a service

| Plan | Create a personal key | Exact model ID |
| --- | --- | --- |
| Free, subject to [rate limits](https://openrouter.ai/pricing) | [OpenRouter](https://openrouter.ai/settings/keys) | `openrouter/free` |
| Pay per token, [check prices](https://aihubmix.com/model/deepseek-v4.1-flash-1214) | [AIHubMix](https://console.aihubmix.com/workspaces/default/keys) | `deepseek-v4.1-flash-1214` |

Version 1.3.1 adds shortcuts for these two choices. On older versions, select the provider and **replace the prefilled model ID** before testing. [See the setup guide and US$1 estimate](https://tgtranslate.app/#providers). OpenRouter can route requests to different free models. Your selected service and its upstream providers may process the submitted text. Only paste keys in the extension.

## Try it in one chat

1. Install from the [Chrome Web Store](https://chromewebstore.google.com/detail/hgcijmahkmnohdcfaobkdkfacilbjgcg?utm_source=github&utm_medium=referral&utm_campaign=readme) on desktop Chrome 144+. Version 1.3 and later offer **24 settings languages**. The menu at the top follows Chrome by default and falls back to English. Choose a language without changing the translation target or your saved connections. If the store still offers an older build, see the [older settings guide](https://tgtranslate.app/#settings) or [GitHub release](https://github.com/akakenle/tg-translate/releases/latest).
2. **Choose what to share before connecting.** Under **Translate automatically**, uncheck **Private chats** and **Groups**. Both are on by default. Leave channels off. Set **Previous messages** to 0 and turn off **Summarize each chat automatically** to limit context.
3. Under **Translate into**, choose English. Under **Skip languages I understand**, uncheck any language you want translated. English and Chinese are skipped by default.
4. In **Connections**, choose a **Provider**. Check the **Base URL**, **API key** and **Model**. For a local example, load a model, start the LM Studio server and select **LM Studio · Local**. If authentication is off, enter `local` in the key field. Review the data notice, consent if you agree and select **Save and test**.
5. Reload [Web K](https://web.telegram.org/k/) or [Web A](https://web.telegram.org/a/). In a test chat, click 译 or the two arrows at the top and enable **翻译这个对话**. Try a reply with an empty Telegram draft. Use **Shift + Enter** for a line break. Only use Telegram’s send shortcut when you’re ready.

**International providers.** The built-in cloud providers are Anthropic, OpenRouter, AIHubMix, DeepSeek, Z.ai, Kimi and MiniMax. Local models and custom connections are also available. Previous regional connections remain at their original addresses as custom entries. Switching to a different provider requires its own credentials.

**Privacy.** Your browser sends text for translation, submitted replies and selected context directly to the configured model service. By default this can include 15 previous messages and a separate summary request with up to 40 messages and translations. Telegram may sync drafts across devices. Only use chats you have permission to share. [Privacy details](PRIVACY.md#english)

## Build and contribute

Use Node.js 24 and npm. Run `npm ci`, `npm run typecheck`, `npm test` and `npm run build`. Load the resulting `dist/` folder as an unpacked extension in Chrome’s developer mode. Disable any other copy first to avoid duplicate requests. The [browser tests](e2e/README.md) need a separate setup.

[Report an issue](https://github.com/akakenle/tg-translate/issues) with your Web K/A version and a fictional example. Leave out real messages, identifiers and API keys. This independent project is unaffiliated with Telegram.

---

## 中文说明

在 Telegram Web K 和 Web A 里对照阅读原文与译文。你用自己的语言写回复，按一次回车翻译到 Telegram 草稿，确认后再按一次发送。

[Chrome 网上应用店](https://chromewebstore.google.com/detail/hgcijmahkmnohdcfaobkdkfacilbjgcg?utm_source=github&utm_medium=referral&utm_campaign=readme) · [官网](https://tgtranslate.app/zh-hans/) · [English](https://tgtranslate.app/) · [下载解压版](https://github.com/akakenle/tg-translate/releases/latest) · [隐私政策](PRIVACY.md) · [反馈问题](https://github.com/akakenle/tg-translate/issues)

从 1.3 版开始，设置页支持 24 种界面语言。右上角可选「跟随浏览器」或指定语言，不影响翻译目标。在线服务预设只提供国际接口。旧版国内连接会保留为自定义地址，不自动迁移密钥。

这是独立开源的 Chrome 扩展，与 Telegram 官方无隶属或授权关系。

扩展通过 Anthropic TypeScript SDK 请求你指定的接口。服务需要支持 Messages 协议（`POST …/v1/messages`），无需在电脑上运行 Claude Code。Claude 订阅不能代替 API key。

**使用前先选好数据范围。** 默认会把需要翻译的私聊和群消息及上下文发给你选定的模型服务，可能产生费用。如果只想翻译几个对话，在保存接口之前，先取消勾选「私聊」和「群」，然后在需要的对话里点双向箭头按钮单独开启。远程接口和局域网接口需要 HTTPS，只有本机回环地址允许 HTTP。

![模拟聊天中的双向翻译](store/01-chat.png)

[试一条不发送的回复，反馈卡住的步骤](https://github.com/akakenle/tg-translate/issues/1) · 请勿公开聊天、截图或密钥。

## 选一种翻译服务

- **免费试用**　[创建 OpenRouter 密钥](https://openrouter.ai/settings/keys)，在扩展选择 OpenRouter，模型填写 `openrouter/free`。每次请求会选择可用的免费模型，服务商和翻译质量可能变化，受[请求额度](https://openrouter.ai/pricing)限制。
- **按量付费**　[创建 AIHubMix 密钥](https://console.aihubmix.com/workspaces/default/keys)，选择 AIHubMix，模型填写 `deepseek-v4.1-flash-1214`。[查看 1 美元翻译量估算](https://tgtranslate.app/zh-hans/#providers)和[实时价格](https://aihubmix.com/model/deepseek-v4.1-flash-1214)。

1.3.1 版新增两个快捷入口。旧版会预填其他模型，可能收费，请先替换并核对模型 ID。密钥只粘贴到扩展设置页。第一次添加接口时可勾选「先试一个对话」，保存时会关闭全局自动翻译、前文和摘要，已有对话的单独开关及背景仍需自行检查。

## 安装

推荐从 [Chrome 网上应用店](https://chromewebstore.google.com/detail/hgcijmahkmnohdcfaobkdkfacilbjgcg?utm_source=github&utm_medium=referral&utm_campaign=readme)安装，确认权限后按下文第 3 步配置。要手动安装 GitHub 解压版，请从第 1 步开始。

1. 在 [Releases](https://github.com/akakenle/tg-translate/releases/latest) 下载以 `-unpacked.zip` 结尾的安装包，解压到固定文件夹，之后不要删。
2. Chrome 打开 `chrome://extensions`，打开右上角的「开发者模式」（以后也要一直开着，关掉的话扩展会被停用），点「加载未打包的扩展程序」，选这个文件夹（里面能直接看到 `manifest.json`）。
3. 设置页会自动打开。选一家服务或「自定义」，填接口地址、key、模型，阅读并确认数据发送范围，点「保存并测试」，浏览器问是否允许访问这个地址时选「允许」。看到「可以用」和一句译文就好了。
4. 打开 <https://web.telegram.org/k/>（或 <https://web.telegram.org/a/>，两个版本都支持）。之前已经开着的话，刷新一次。

需要 Chrome 144 或更新的版本。Edge 等同样内核的浏览器应该也能装，但没有测过。

**更新解压版**时，请把新版文件解压至原文件夹，在 `chrome://extensions` 重新加载，再刷新 Telegram。商店版与解压版的扩展 ID 和本地数据独立。切换安装方式前先停用旧版，避免重复请求。

## 输入翻译

在开启翻译的对话里，Telegram 输入框上方有一个翻译框。

1. 在上方输入文字，按 **Enter** 翻译。用 **Shift + Enter** 换行。
2. 等译文填入下方的 Telegram 草稿，光标会移到译文末尾。可以直接修改。
3. 确认后再按一次 **Enter** 发送。若你在 Telegram 改过发送快捷键，按它设置的快捷键即可。第一次按键不会发送，长按也不会连发。

右侧菜单默认显示「自动 · 语言」。扩展参考当前对话中对方最近的外语原文，例如收到英语、译成中文时，回复自动译成英语。遇到表情或短句时，会参考前面的消息。没有可判断的外语原文时，暂用英语（收件译成英语时暂用简体中文）。

手动选定的回复语言只对当前对话生效。之前已经手选过语言的对话，选回「自动」就能随对方的原文调整。

- 下方已有草稿时不会覆盖。翻译过程中改了输入、切换对话或更改目标语言，旧结果不会写入。
- 按回车之前，扩展不会把正在输入的文字提交给翻译服务。提交后会附上按设置选取的上下文、背景和术语。未提交的文字只在本标签页暂存，刷新页面会清空。
- 填入 Telegram 后，译文作为普通草稿，可能由 Telegram 同步到其他设备。单次输入和译文各限 4096 个字符，较长内容请分段处理。

## 收到的消息

- 屏幕上的外语消息会自动翻译，译文出现前先显示三个点。
- 点对话顶栏上的双向箭头按钮，可以单独设置这个对话：开关、译成什么语言、背景说明。在这里也能换模型，换了对所有对话生效。
- 「背景说明」写对方是谁、在聊什么、人名和术语怎么译，代词、称呼和语气会更准。
- 每多出 12 条新译文，扩展会用同一个模型整理一次「自动整理的背景」，后面的翻译都会参考它。可以改，也可以在设置里关掉。
- 复制译文：选中后按 Ctrl / ⌘ + C，或者按右键用浏览器的菜单。Telegram 自己菜单里的「复制」只复制原文。Web K 跨多条消息拖选时可能连译文一起复制，粘贴发送前请确认。
- 设置页的「试译」可以贴一段真实对话，让几个模型同时翻，对比质量、速度和 token 用量。
- 编辑接口时，改选另一家服务会清空原来的 key、附加请求头和请求体。手动修改地址时会保留这些字段，跨域名、协议或端口沿用时会先询问。

默认译成英语，中文和英语消息不翻译；私聊和群自动翻译，频道不翻译。这些都能在设置里改：点浏览器工具栏上的扩展图标，或者面板里的「设置」。

**不自动翻译的内容**：你自己发的消息、图片里的字、语音、投票、链接预览、左侧对话列表的预览、系统通知、Web K「画中画」小窗里的内容（关掉小窗就恢复），以及点 #话题标签 后从所有对话里搜出来的列表。

## 数据去向

- 翻译时，要翻译的消息、它回复的原文、前面的 15 条消息和夹在中间的消息（都包括你发的）、背景说明、翻译要求和用得到的固定译法，会发到你填的接口。条数可以改，改成 0 就不带前文，也不带回复的原文。整理背景时另外会发最近的 40 条消息和译文，可以在设置里关掉。
- 只发到你填的那个地址。它如果要跳转到别的网址，扩展不会跟过去，会报错请你核对。
- 关掉对话的翻译后，该对话排队中的翻译和整理背景请求都会取消。已经发给接口的数据无法撤回。把前文条数设为 0 仍可单独整理背景，如有需要请同时取消勾选「自动整理每个对话的背景」。
- 扩展把 key、设置、译文和背景保存在本机浏览器里，不做云同步。Telegram 页面里的脚本读不到 key。接口服务商如何保存请求内容，取决于该服务商。
- 扩展跳过能识别的 Telegram 官方通知和「Verification Codes」对话。别的机器人、银行发来的验证码和普通消息一样会翻译，不想发出去，就在那个对话里点双向箭头按钮关掉。
- 安装、更新及浏览器启动时清理译文缓存，保留最近 120 天内最多 3 万条。

## 常见问题

| 现象 | 怎么办 |
| --- | --- |
| 没有译文，顶栏也没有双向箭头按钮 | 刷新 Telegram 页面。扩展安装或更新后，已经打开的页面要刷新才生效。还是没有，就到 `chrome://extensions` 看「开发者模式」是不是关了：打开它，扩展会自己恢复，设置都还在 |
| 有双向箭头按钮但没有译文 | 点开看「翻译这个对话」是否打开，有没有红字报错 |
| 提示 key 不对，但 key 是对的 | 有的服务每种协议的地址不同，核对接口地址；也可能是这个 key 没有开通这个模型 |
| 提示 key 只许在指定的客户端里用 | 有的中转服务只让 Claude Code 使用。换一个普通的 API key |
| 提示浏览器要过一会才肯再发请求 | 接口连着报 500 或 503 之后，Chrome 会让扩展停一阵子，最长 15 分钟，之后自动恢复。先解决接口报的那个错（鼠标停在红字上能看到原话）；等不及就重启 Chrome |
| 某条消息提示「拒绝翻译」 | 模型或服务商的内容审核没有放行这一条，不影响其他消息。换一家服务通常能翻。如果每条都这样，就是接口本身有问题，把鼠标停在红字上看接口的原话 |
| Web A 点引用跳到旧消息，紧接着收到新消息，画面又回到底部 | 关闭翻译也能遇到。等新消息停下来，再点一次引用。Web A 一次加载很多旧消息、又裁掉一部分时，也可能丢失阅读位置。 |
| 群里消息太多，费用高 | 在设置里关掉「群」，只在需要的群里点双向箭头按钮打开 |
| Ollama 拒绝请求 | 设置环境变量 `OLLAMA_ORIGINS=chrome-extension://*`，再重启 Ollama |
| 译文不准 | 在「背景说明」里写清楚关系和术语，再点「重新翻译屏幕上的消息」；还不行就换个模型 |

Telegram 改版后可能暂时认不出消息，要改的选择器都在源码包的 `src/content/adapters/`。

## 改代码

使用 Node.js 24、npm 和 Python 3。浏览器测试另需准备两个测试客户端，见 [测试说明](e2e/README.md)。

```bash
npm ci
npm run build        # 生成 dist/，加载的就是这个文件夹
npm run typecheck
npm test             # 单元测试
npm run e2e          # 浏览器测试，准备工作见 e2e/README.md
npm run package      # 输出本地解压版和 Chrome 网上应用店版到 release/
```

| 位置 | 内容 |
| --- | --- |
| `src/worker/` | 后台：保管 key、请求接口、提示词、解析、缓存 |
| `src/content/` | 页面：找消息、放译文、对话面板。Web K 和 Web A 的差别都在 `adapters/` |
| `src/options/` | 设置页和各家服务的预设地址 |
| `src/shared/` | 设置的读写、语言判断、消息格式 |


## 官网

官网提供多语言介绍、交互示例和安装指南。构建、测试和部署见 [website/README.md](website/README.md)。

## 许可与反馈

原始扩展代码采用 [MIT](LICENSE) 许可。依赖与测试材料见[第三方声明](THIRD_PARTY.md)。提交问题时请使用虚构对话，移除密钥、聊天记录和其他个人信息。
