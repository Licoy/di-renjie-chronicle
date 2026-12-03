# 狄仁杰的一生 · Di Renjie Chronicle (630–700)

> 盛唐墨金长卷 —— 梁国公狄仁杰（630—700）生平交互式三维人物传记。  
> An interactive Three.js biography of **Di Renjie (630–700)**, Tang dynasty statesman, jurist, and Duke of Liang.

- **在线访问 / Live Site**: https://licoy.github.io/di-renjie-chronicle/
- **源码仓库 / Repository**: https://github.com/Licoy/di-renjie-chronicle

## 概览 / Overview

本项目以纯静态前端架构（HTML + CSS + 原生 JavaScript + Three.js）呈现狄仁杰自贞观四年（630 年）生于并州太原至久视元年（700 年）薨逝的七十载生平，无需构建步骤即可直接打开或部署。

Built with zero build tooling (vanilla HTML, CSS, JavaScript, and Three.js), this static web chronicle presents Di Renjie's life and career across the High Tang and Wu Zhou eras. It runs both over HTTP(S) and directly from `file://`.

## 核心板块与特性 / Features

- **盛唐墨金三维山水背景 / Ambient 3D Ink-and-Gold Landscape**: 全屏 Three.js 场景随阅读进度在六幕之间平滑切换光影、山岚与灯火；内建多 CDN 回退加载与离线 Canvas 2D 自动降级，并支持 `prefers-reduced-motion` 及手动动效开关。
- **生平六幕 / Six-Act Timeline (`#timeline`)**: 覆盖太原明经入仕、大理断狱谏君、巡抚江南州郡、初入相府遭陷、再入中枢匡唐、朝堂空也六幕生平，配有右侧章节导航与正史典出引文。
- **仕途舆图 / Career Map (`#map`)**: 基于矢量山川水系（黄河、渭水、长江）的九站行迹交互图，串联狄仁杰毕生履历。
- **断狱风骨 / Case Dossiers (`#cases`)**: 依据《旧唐书》《新唐书》《资治通鉴》整理的六桩代表性史实案例与断案判词。
- **大唐器物三维赏鉴 / 3D Tang Artifacts (`#artifacts`)**: 可交互旋转审视象牙朝笏、大理寺判牍卷轴、梁国公朱砂玉印与盛唐八角宫灯四件三维器物模型。
- **庙堂人物与千秋评说 / Court Figures & Appraisals (`#figures`, `#appraisals`)**: 呈现武则天、唐高宗李治、娄师德、张柬之、姚崇、来俊臣等七位关键历史人物关系谱及四则历代史家评赞。

## 目录结构 / Project Structure

```text
.
├── index.html                           # 页面主结构与 Three.js 多源回退加载器
├── css/style.css                        # 盛唐墨金视觉体系、排版与响应式样式
├── js/data.js                           # 生平六幕、舆图、案例、器物与人物史料数据
├── js/scene3d.js                        # Three.js 山水与器物三维渲染及 Canvas 2D 降级
├── js/app.js                            # 视图渲染、滚动联动与交互状态管理
└── .github/workflows/deploy-pages.yml   # GitHub Actions 校验与 Pages 自动部署流水线
```

## 本地预览 / Local Preview

无需安装依赖或执行构建命令：

- **直接打开 / Direct Open**: 在浏览器中直接打开 `index.html`（已兼容 `file://` 协议）。
- **本地静态服务 / Local HTTP Server**:

```bash
python3 -m http.server 8000
```

随后访问 `http://localhost:8000/`。

## GitHub Pages 自动部署 / CI & Deployment

仓库配置了 [.github/workflows/deploy-pages.yml](.github/workflows/deploy-pages.yml)，每次推送至 `main` 分支（或手动触发 `workflow_dispatch`）时自动执行：

1. **静态校验 / Static Checks**: 校验 `index.html`、`css/style.css` 及全部 `js/*.js` 文件存在，并对 `js/data.js`、`js/scene3d.js`、`js/app.js` 逐一执行 `node --check` 语法检查。
2. **产物打包 / Staging**: 将站点资源（`index.html`、`css/`、`js/` 及 `.nojekyll`）打包至 `_site/` 并上传为 Pages Artifact。
3. **自动发布 / Deployment**: 通过 `actions/deploy-pages@v4` 发布至 `github-pages` 环境。

> **首次部署提示 / First-time Setup Note**: 请在 GitHub 仓库的 **Settings → Pages → Build and deployment → Source** 中将发布源设置为 **GitHub Actions**，以确保流水线部署生效。

## 许可协议 / License

本项目采用 [MIT License](LICENSE) 开源许可。

