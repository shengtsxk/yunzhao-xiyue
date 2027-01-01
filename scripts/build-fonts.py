#!/usr/bin/env python3
"""Subset bundled fonts to the UI text (keeps package small and offline)."""
import os, re, sys, subprocess, tempfile, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RENDERER = os.path.join(ROOT, 'src', 'renderer')
OUT = os.path.join(RENDERER, 'assets', 'fonts')
os.makedirs(OUT, exist_ok=True)

texts = []
for name in ('index.html', 'app.js', 'bridge.js', 'styles.css'):
    p = os.path.join(RENDERER, name)
    if os.path.exists(p):
        texts.append(open(p, encoding='utf-8').read())
blob = '\n'.join(texts)
chars = set(blob)
# printable ASCII + common punctuation + CJK punctuation + a few symbols
for cp in range(0x20, 0x7f):
    chars.add(chr(cp))
for ch in '　、。·—…“”‘’《》〈〉「」『』【】（）？！：；，．％×÷±≥≤→←↑↓•○●◆◇～＋－＝':
    chars.add(ch)
# Additional common Chinese characters for dynamic names/statuses that may come from the system.
extra = '零一二三四五六七八九十百千万亿年月日周星期时分秒上午下午晚上早午安夜深了您你我他她它们这那哪谁什么怎么为因所以但是如果可以需要请先尚未已正将即将正在加载读取保存完成失败错误成功取消确认删除添加移除刷新搜索筛选全部原版快照远古版本正式测试稳定最新历史旧新大小多少高低前后左右上下中间以外内详简繁体字数字号款名称路径目录文件夹游戏启动运行退出结束安装下载上传导入导出打开关闭复制粘贴链接官网帮助说明提示警告注意信息关于设置选项高级基础默认自动手动选择切换返回前往查看进入离开中英文语言材质光影模组存档世界服务器联机中文简体在线离线账户登录注册昵称密码令牌验证码授权等待超时重试继续暂停开始停止进度文件数量大小质量速度时间日期年份月份星期几今天明天昨天现在当前之前之后'
for ch in extra:
    chars.add(ch)
text = ''.join(sorted(chars))
with tempfile.NamedTemporaryFile('w', encoding='utf-8', delete=False) as f:
    f.write(text)
    text_file = f.name

SRC_DIR = '/tmp/fonts'
jobs = [
    ('MaShanZheng-Regular.ttf', 'mashanzheng.woff2', True),
    ('LXGWWenKai-Regular.ttf', 'lxgwwenkai-regular.woff2', True),
    ('LXGWWenKai-Medium.ttf', 'lxgwwenkai-medium.woff2', True),
    ('CormorantGaramond.ttf', 'cormorant.woff2', False),
]
for src, dst, use_text in jobs:
    srcp = os.path.join(SRC_DIR, src)
    if not os.path.exists(srcp):
        print('missing source font', srcp, file=sys.stderr)
        sys.exit(1)
    out = os.path.join(OUT, dst)
    cmd = [sys.executable, '-m', 'fontTools.subset', srcp, f'--output-file={out}', '--flavor=woff2', '--layout-features=*', '--no-hinting', '--desubroutinize', '--name-IDs=*', '--name-legacy', '--name-languages=*']
    if use_text:
        cmd.append(f'--text-file={text_file}')
    else:
        cmd += ['--unicodes=U+0020-007E,U+00A0-00FF,U+2013,U+2014,U+2018-201D,U+2026,U+00D7']
    subprocess.run(cmd, check=True)
    print(f'{dst}: {os.path.getsize(out)/1024:.1f} KB')
os.unlink(text_file)
print('unique chars:', len(chars))
