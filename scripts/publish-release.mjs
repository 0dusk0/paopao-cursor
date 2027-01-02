import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const pattern = /^(windows-)?v(\d+)\.(\d+)\.(\d+)$/;
const windows = r => r.tag_name.startsWith('windows-');
const version = r => r.tag_name.replace(/^windows-/, '');
const title = r => '龙泡泡指针 ' + version(r) + (windows(r) ? ' · Windows x64' : ' · 全平台下载');
const compare = (a,b) => version(b).localeCompare(version(a), 'en', { numeric: true });
const asset = (r, suffix) => r?.assets.find(a => a.name.endsWith(suffix));
const link = (r, suffix, label) => {
  const file = asset(r, suffix);
  return file ? '[' + label + '](' + file.browser_download_url + ')' : '';
};
const join = (...parts) => parts.filter(Boolean).join(' · ');
const exe = r => link(r, 'PaopaoCursor-windows-x64.exe', '下载 Windows x64 便携版 · EXE');
const gifs = r => r && link(r, '-gifs.zip', version(r).startsWith('v1.') ? '五角色 GIF 合集' : '七角色 GIF 合集');
const checksum = r => link(r, 'SHA256SUMS.txt', 'SHA-256 校验文件');
const archive = '展开原始发布说明';

export function current(releases) {
  const stable = releases.filter(r => !r.draft && !r.prerelease && pattern.test(r.tag_name)).sort(compare);
  return [stable.find(r => !windows(r)), stable.find(windows)];
}

function winRow(main, win, base) {
  const source = exe(win) && (!exe(main) || compare(win, main) < 0) ? win : main;
  const files = join(exe(source), link(source, '-setup.exe', '安装版 EXE'), link(source, '.msi', 'MSI'),
    source === win && win && '[版本说明](' + win.html_url + ')');
  return '| Windows x64 | ' + (files || '[Windows 使用说明](' + base + '/tree/windows)') + ' |';
}

function navigation(main, base) {
  return join('[Windows 使用说明](' + base + '/tree/windows)',
    main && '[各平台下载](' + main.html_url + ')', gifs(main));
}

export function render(r, other, base, updates) {
  if (windows(r)) {
    if (!exe(r)) throw Error('Missing Windows executable');
    return [
      join('**' + exe(r) + '**', checksum(r)),
      '适用于 Windows x64，需要 Microsoft Edge WebView2 Runtime。升级时请先从托盘菜单退出旧版，再双击 `PaopaoCursor-windows-x64.exe`。',
      '## 本次更新', updates,
      '按 `Alt + Shift + D` 暂停或恢复。关闭面板后泡泡会继续运行，左键点击托盘图标可重新打开面板。',
      navigation(other, base)
    ].join('\n\n');
  }
  const row = (os, ...files) => join(...files) && '| ' + os + ' | ' + join(...files) + ' |';
  const mac = (arch, label) => link(r, arch + '.dmg', label + ' · DMG') ||
    link(r, arch + '.app.tar.gz', label + ' · TAR.GZ');
  const table = [
    '| 系统 | 选择适合你的文件 |', '| --- | --- |', winRow(r, other, base),
    row('macOS', mac('macos-aarch64','Apple Silicon'), mac('macos-x64','Intel')),
    row('Ubuntu / Debian x64', link(r,'.deb','DEB 安装包')),
    row('Fedora / openSUSE x64', link(r,'.rpm','RPM 安装包')),
    row('Arch Linux x64', link(r,'.pkg.tar.zst','pacman 安装包')),
    row('其他 Linux x64', link(r,'.AppImage','AppImage 单文件'),link(r,'portable.tar.gz','便携压缩包'))
  ].filter(Boolean).join('\n');
  const arch = asset(r,'.pkg.tar.zst');
  const credits = readFileSync('README.md','utf8').match(/^## 致谢与(?:声明|许可)[\s\S]*/m)?.[0].trim();
  return [
    '## 下载', table, join(checksum(r),gifs(r)), '页面底部的 Source code 是源码。',
    '## 本次更新', updates,
    arch && ['<details>','<summary>Arch Linux 安装与启动</summary>', '',
      '在安装包所在目录运行以下命令。', '', '```bash','sudo pacman -U ./' + arch.name,'```','',
      '在 Hyprland 会话中运行 `paopao-cursor`。全局按键和滚轮交互的配置见 [使用说明](' + base + '/tree/main)。',
      '', '</details>'].join('\n'),
    credits
  ].filter(Boolean).join('\n\n');
}

// Only update the cross-platform links in the other release. Keep manual edits.
export function refresh(r, other, base) {
  if (!windows(r)) return r.body.replace(/^\| Windows x64 \|.*$/m, winRow(r, other, base));
  return r.body.replace(/^\[Windows 使用说明\].*$/m, navigation(other, base));
}

export function historical(r, base) {
  if (r.body?.includes(archive)) return null;
  return '此版本已归档。[各平台下载](' + base + '/releases/latest) · [Windows 使用说明](' +
    base + '/tree/windows)\n\n<details>\n<summary>' + archive + '</summary>\n\n' +
    (r.body || '') + '\n\n</details>';
}

function run(cmd, args, input) {
  return execFileSync(cmd, args, { encoding:'utf8', input, maxBuffer: 32 * 1024 * 1024 }).trim();
}

function changes(r, previous, base) {
  const file = 'docs/releases/' + r.tag_name + '.md';
  if (existsSync(file)) return readFileSync(file,'utf8').trim();
  const range = previous ? previous.tag_name + '..' + r.tag_name : r.tag_name;
  const lines = run('git',['log','--no-merges','-n','8','--format=%s',range])
    .split('\n').filter(s => s && !/^Update README/i.test(s));
  const more = previous ? '/compare/' + previous.tag_name + '...' : '/commits/';
  return [...lines.map(s => '- ' + s.replace(/[<>]/g,'').replaceAll('@','＠')), '',
    '[完整变更记录](' + base + more + r.tag_name + ')'].join('\n').trim();
}

function publish() {
  const { GITHUB_REPOSITORY: repo, RELEASE_TAG: tag } = process.env;
  if (!repo || !pattern.test(tag)) throw Error('Expected vX.Y.Z or windows-vX.Y.Z');
  const base = 'https://github.com/' + repo;
  const api = 'repos/' + repo + '/releases';
  const list = () => JSON.parse(run('gh',['api','--paginate','--slurp',api+'?per_page=100'])).flat();
  const patch = (r, fields) => run('gh',['api','-X','PATCH',api+'/'+r.id,'--input','-'],JSON.stringify(fields));
  const before = list();
  const existing = before.find(r => r.tag_name === tag);
  if (existing?.draft || existing?.prerelease) throw Error('Refusing to overwrite draft or prerelease');
  const names = readdirSync('all-assets');
  const files = names.map(n => 'all-assets/' + n);
  const r = { tag_name:tag, assets:names.map(name => ({name,
    browser_download_url:base+'/releases/download/'+tag+'/'+encodeURIComponent(name)})) };
  const [main,win] = current(before);
  const previous = windows(r) ? win : main;
  if (existing) {
    if (previous?.id !== existing.id) throw Error('Cannot overwrite an archived release');
    run('gh',['release','upload',tag,'--clobber',...files]);
  } else {
    const body = render(r,windows(r) ? main : win,base,changes(r,previous,base));
    run('gh',['release','create',tag,'--verify-tag','--latest=false','--title',title(r),'--notes-file','-',...files],body);
  }
  const after = list();
  const [latest,desktop] = current(after);
  for (const item of [latest,desktop].filter(Boolean)) {
    const body = refresh(item,windows(item) ? latest : desktop,base);
    const fields = {};
    if (body !== item.body) fields.body = body;
    if (item === latest && !windows(r)) fields.make_latest = 'true';
    if (Object.keys(fields).length) patch(item, fields);
  }
  for (const item of after) {
    if (item.draft || item.prerelease || !pattern.test(item.tag_name) || item === latest || item === desktop) continue;
    const body = historical(item, base);
    if (body) patch(item, { name:title(item)+' · 历史版本', body, make_latest:'false' });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) publish();
