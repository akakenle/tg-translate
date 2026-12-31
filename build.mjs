/**
 * 打包到 dist/。加 --test 则打包两份测试版，都允许访问本机的假接口（自动化测试点不了浏览器的授权弹窗）：
 * dist-test/ 的影子 DOM 是开放的，测试才看得到里面；dist-test-closed/ 和正式版一样是封闭的。
 */
import {cp, mkdir, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const root = fileURLToPath(new URL('.', import.meta.url));

// Chrome localizes installation details separately from the settings page's language override.
async function packMetadata(out) {
  const folder = root + 'src/options/locales/';
  const chromeTags = {'zh-hans': ['zh_CN'], 'zh-hant': ['zh_TW'], pt: ['pt_BR', 'pt_PT']};
  for(const file of await readdir(folder)) {
    if(!file.endsWith('.json')) continue;
    const tag = file.slice(0, -5);
    const {extensionName, description, settings} = JSON.parse(await readFile(folder + file, 'utf8'));
    const messages = {
      extensionName: {message: extensionName},
      description: {message: description},
      settingsTitle: {message: 'TG Translate · ' + settings}
    };
    for(const code of chromeTags[tag] ?? [tag]) {
      const dest = out + '_locales/' + code;
      await mkdir(dest, {recursive: true});
      await writeFile(dest + '/messages.json', JSON.stringify(messages));
    }
  }
}

async function pack(folder, {test = false, open = false} = {}) {
  const out = root + folder + '/';
  await rm(out, {recursive: true, force: true});
  await mkdir(out, {recursive: true});
  await cp(root + 'static', out, {recursive: true});
  await packMetadata(out);
  await cp(root + 'src/options/options.html', out + 'options.html');
  await cp(root + 'src/options/options.css', out + 'options.css');

  // 发布包随附项目及运行时依赖的许可文本。
  await cp(root + 'LICENSE', out + 'LICENSE.txt');
  for(const file of ['LICENSE', 'LICENSE-MIT']) {
    await cp(root + 'node_modules/@anthropic-ai/sdk/' + file, out + 'Anthropic-' + file + '.txt');
  }

  const common = {
    absWorkingDir: root,
    bundle: true,
    loader: {'.svg': 'dataurl'},
    outdir: out,
    target: 'chrome144',
    charset: 'utf8',
    define: {OPEN_SHADOW: String(open)},
    legalComments: 'none',
    logLevel: 'warning'
  };
  await Promise.all([
    // SDK 很大，后台又经常被浏览器重新启动，压缩一下加载更快
    build({...common, format: 'esm', minify: true, entryPoints: {worker: 'src/worker/index.ts'}}),
    build({...common, format: 'esm', entryPoints: {options: 'src/options/options.ts'}}),
    // 内容脚本不能是模块，包一层函数，变量也不会漏到页面上
    build({...common, format: 'iife', entryPoints: {content: 'src/content/index.ts'}})
  ]);

  if(folder === 'dist-store') {
    const path = out + 'manifest.json';
    const manifest = JSON.parse(await readFile(path, 'utf8'));
    // 商店会分配自己的 ID，本地解压版才需要固定的公钥。
    delete manifest.key;
    await writeFile(path, JSON.stringify(manifest, null, 2));
  }

  if(test) {
    const path = out + 'manifest.json';
    const manifest = JSON.parse(await readFile(path, 'utf8'));
    manifest.optional_host_permissions = manifest.optional_host_permissions.filter((host) => host !== 'http://127.0.0.1/*');
    manifest.host_permissions.push('http://127.0.0.1/*');
    await writeFile(path, JSON.stringify(manifest, null, 2));
  }
}

if(process.argv.includes('--test')) {
  await Promise.all([pack('dist-test', {test: true, open: true}), pack('dist-test-closed', {test: true})]);
} else {
  await pack(process.argv.includes('--store') ? 'dist-store' : 'dist');
}
