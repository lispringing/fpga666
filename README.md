# RVBench · RISC-V CPU 自动评测台（网站层）

集创赛 RV32I 跑分器的**分发 + 解析 + 归档**站点。真正的仿真在装有 Vivado 的本机跑，
这个站点是纯静态文件，直接部署到 Vercel 即可。

## 页面

| 路径 | 内容 |
| --- | --- |
| `/` | 总览：定位（为什么不能在线仿真）、四步流程、发行包下载、实测基线 |
| `/docs` | 手册：前置条件、目录结构、三步跑分、命令行参数、输出解读、FAQ、部署说明 |
| `/analyze` | 日志解析器：拖入 `run_*.log` / `summary.csv` 或粘贴控制台输出，本地解析 |
| `/board` | 实测记录：25 次运行的归档，可按状态筛选、按毫秒排名 |

## 部署

### CLI

```powershell
npm i -g vercel
cd web
vercel          # 预览
vercel --prod   # 生产
```

### Git 导入

Push 本目录到 GitHub → Vercel Add New Project → 选仓库：

- Framework Preset：`Other`
- Build Command：留空
- Output Directory：留空
- Root Directory：`web`（若仓库根目录即本目录则留空）

没有构建步骤，也没有环境变量和依赖。

## 目录

```
web\
├─ index.html          总览
├─ docs.html           手册
├─ analyze.html        解析器
├─ board.html          实测记录
├─ vercel.json         cleanUrls + 缓存与安全响应头
└─ assets\
   ├─ style.css        全站样式（无外部字体/CDN，断网也能渲染）
   ├─ parser.js        日志解析核心（浏览器 + Node 双用，可单测）
   ├─ analyze.js       解析页交互
   ├─ data.js          实测记录数据（由 results\summary.csv 生成）
   ├─ icon.svg         favicon
   └─ rvbench-tool-v1.0.0.zip   跑分器发行包（21 KB）
```

## 维护

**更新发行包**：重新打包，文件名带新版本号（如 `rvbench-tool-v1.0.1.zip`），
然后同步修改三个 HTML 里的下载链接、`index.html` 的大小与 SHA-256。
`assets/*` 是 `immutable` 长缓存，同名覆盖会导致用户拿到旧包。

**更新实测记录**：把新的 `results\summary.csv` 转成 `assets/data.js`（字段见文件头注释），
并在 `board.html` 顶部的统计数字里同步总数。

**改解析逻辑**：只动 `assets/parser.js`，页面不依赖具体实现；
Node 下可直接 `require` 后跑回归，例如：

```powershell
node -e "const R=require('./assets/parser.js'); const fs=require('fs'); console.log(R.parseText(fs.readFileSync('../results/summary.csv','utf8'),'summary.csv').length)"
```

## 已知边界

- 站点只解析、不仿真：Vercel 上跑不了 `xelab`（license + 时长 + 只读文件系统）。
- 解析结果是展示口径，权威成绩以跑分器写入的 `results\summary.csv` 为准。
- 榜单是静态数据，没有提交入口；要做在线榜单需接 Supabase 或 Vercel KV。