# Third-party notices

The project license covers original TG Translate code. Third-party components retain their respective licenses.

## Shipped with the extension

- [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript) 1.25.0 is bundled into the background worker with esbuild. Its Apache 2.0 license and historical MIT notice are copied from the pinned npm package into each distribution as `Anthropic-LICENSE.txt` and `Anthropic-LICENSE-MIT.txt`.
- Telegram is a trademark of its respective owner. TG Translate is independent and is not affiliated with or endorsed by Telegram. The extension does not redistribute either Telegram client.

## Tests and screenshots

- Browser tests use [Telegram Web K](https://github.com/morethanwords/tweb/tree/d738cc3564703c9073ecb2dbba82802530e76e35) and [Telegram Web A](https://github.com/Ajaxy/telegram-tt/tree/205684bc643666f9b8897a705d88a4b00aa69532), both under GPLv3. The Web K patch in `e2e/telegram-k/web-k.patch` and the Web A initial-state fixture in `e2e/fixtures/web-a-base.json` are supplied under [GPLv3](e2e/COPYING) to the extent they derive from those clients. The patch routes the test client to synthetic data. Neither file is shipped in the extension.
- The screenshots under `store/` show the extension inside Telegram Web with fictional conversations. Rights in the underlying interface remain with the respective owners.
