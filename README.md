# 项目作品集

共 48 个项目与独立模块，按应用场景分为 6 类。点击名称查看说明、入口文件和源码。

| 独立仓库 | 内容 |
| --- | --- |
| [IVA 工业可视化平台](https://github.com/cyr0304/Industrial-Visual-AI) | 三维展厅、STEP 转换与工作台 |
| [IVA Showcase](https://github.com/cyr0304/IVA-Showcase) | 球阀结构展示和影片 |
| [Wisland](https://github.com/cyr0304/Wisland) | 桌面交互项目 |
| [西瓜切水果 iOS](https://github.com/cyr0304/suika-fruit-slice-ios) | Swift 与 WKWebView 离线游戏 |

## 从这里开始

- **网页演示** · 下载后用浏览器打开[暮河村](creative/dusk-village/暮河村.html)、[鹈鹕骑行](creative/pelican/pelican-ride.html)或[像素伙伴](desktop/pixel-buddies/打开这里.html)。
- **本地游戏** · 在 [切水果](games/fruit-slice) 或 [律师跑酷](games/manhattan-run) 目录中运行 npm test 测试，再用 npm start 启动服务。
- **三维制作** · 查看[汴水春晓](creative/bianhe)的场景分层和[墨龙](creative/ink-dragon)的着色器。

| 汴水春晓 | 墨龙 |
| --- | --- |
| ![河岸建筑](creative/bianhe/review/0564-clean.png) | ![水墨巨龙](creative/ink-dragon/out/molong_poster.png) |

## 游戏与交互（7）

| 项目 | 公开内容 |
| --- | --- |
| [西瓜切水果](games/fruit-slice) | Web、桌面和 Android 工程。使用 Node.js 在目录中运行 node server.mjs。iOS 版见独立仓库。 |
| [曼哈顿律师跑酷](games/manhattan-run) | 城市追逐、换道和本地记录。运行 node server.mjs 启动。 |
| [Counsel Rush](games/counsel-rush) | 早期跑酷原型。使用 index.html 与预构建脚本，src 目录保留开发源码。 |
| [雪岭远征](games/northfall) | Godot 滑雪游戏。用 Godot 4.7 打开 game/project.godot。保留字体、材质及引擎许可。 |
| [双人行星防御](games/orbit-defense) | 两套玩法和共享舰队系统。用原创几何图案替代个人照片，进入 game 或 game-panda 安装依赖再运行 npm run build。 |
| [太阳系防御初版](games/solar-panel) | 最早的面板版本和联机计分原型。 |
| [团队竞技逻辑](games/arena-engine) | 两份竞技游戏的移动、战斗和 AI 代码片段。第三方角色、美术和数据未打包。 |

## 三维、动画与视觉（9）

| 项目 | 公开内容 |
| --- | --- |
| [墨龙 · 程序化水墨](creative/ink-dragon) | GLSL、运镜、音效和渲染工具。字体和视频成品未打包。 |
| [墨龙 · 短片版](creative/ink-dragon-short) | 短片生成、配乐及合成源码。 |
| [汴水春晓](creative/bianhe) | Blender 河岸建筑、船只、桥梁、摄影机及渲染脚本。 |
| [栖岚山间别墅](creative/mountain-villa) | 用 Blender Python 分模块生成山地、别墅、泳池与植被。 |
| [暮河村](creative/dusk-village) | 独立 HTML 场景，浏览器打开。 |
| [鹈鹕骑行](creative/pelican) | 独立网页动效，浏览器打开 pelican-ride.html。 |
| [Wisland 动效试验](creative/wisland-motion) | 桌面岛动效网页预览。 |
| [图文卡片生成器](creative/card-layout) | 用 Pillow 在本地绘制竖版封面和内容卡片。 |
| [鲸鱼动图抠像](creative/whale-matte) | 透明边缘与图集处理脚本。原图及第三方模型不在公开包中。 |

## 桌面工具与交互组件（9）

| 项目 | 公开内容 |
| --- | --- |
| [Prism Lite 与像素伙伴](desktop/pixel-buddies) | 包含独立试玩页、像素数据和修改后的原工程。保留 GPL 与上游声明。 |
| [冬装互动光标](desktop/winter-cursors) | 鼠标点击、打字互动与光标生成器。部分脚本依赖本地设计源图。 |
| [Dot 光标设计](desktop/dot-cursors) | 光标尺寸与配色的迭代脚本。未附本机光标设置。 |
| [桃焰桌面宠物](desktop/taoyan) | C# 桌宠程序与构建脚本，资源需自行配置。 |
| [鲸鱼桌面容器](desktop/whale-host) | Electron 透明窗和桌面组件宿主。需另备对应插件。 |
| [Codex Token Meter](desktop/token-meter) | 本地用量汇总、价格估算和桌面仪表盘源码。没有附带任何使用日志。 |
| [Codex 截图助手](desktop/window-capture) | Windows 截图和快捷键工具的 C# 源码。 |
| [Windows 分享接收器](desktop/share-receiver) | Windows 分享目标及 WPF 源码。需要自行配置打包身份和图标。 |
| [柔光光标](desktop/soft-pointer) | Windows 自定义光标安装与恢复脚本。未附个人系统设置或授权不明的图案。 |

## 业务与效率工具（5）

| 项目 | 公开内容 |
| --- | --- |
| [汽车客户运营工作台](productivity/auto-detailing) | 本地导入、匹配、回访计划、人工审核和网页界面。仅提供代码与示例配置，需另备业务规则与授权数据。 |
| [汽车保养周期提醒](productivity/car-reminder) | 消费明细、服务周期、报表和本地提醒。需另配规则和字段映射。 |
| [回访报表工具](productivity/followup) | 离线报表与客户分组脚本。没有采集、登录或消息推送配置。 |
| [邮件附件转发助手](productivity/attachment-forwarder) | 仅含 Windows 程序源码，未附用户配置、授权码或历史邮件。 |
| [行情时光机](productivity/replay) | 时间轴、交互界面与数据整理脚本。需自行准备获授权行情数据和字体。 |

## 学习工具与课程研究（7）

| 项目 | 公开内容 |
| --- | --- |
| [六级自习室](study/cet6) | 本地学习计划、练习入口及进度管理。需自行提供有权使用的试卷和音频。 |
| [口算、字帖与词汇练习生成器](study/worksheet-studio) | 生成 PDF 和文档的脚本，附口算自检程序。仅保留内容制作模块。 |
| [地图平台与电子商务](study/map-commerce) | 课程研究的文字摘编。省略封面、姓名、学号和图片，保留原作的分析框架。 |
| [国际贸易术语比较](study/trade-terms) | 课程研究的文字摘编。省略封面、姓名、学号和图片，保留原作的分析框架。 |
| [汽车供应商调查](study/supplier-review) | 课程研究的文字摘编。省略封面、姓名、学号和图片，保留原作的分析框架。 |
| [咖啡品牌触点观察](study/brand-touchpoints) | 课程研究的文字摘编。省略封面、姓名、学号和图片，保留原作的分析框架。 |
| [水铁联运研究](study/intermodal) | 课程研究的文字摘编。省略封面、姓名、学号和图片，保留原作的分析框架。 |

## 开发工具与插件（11）

| 项目 | 公开内容 |
| --- | --- |
| [知识库迁移](tools/obsidian-import) | 聊天导出转 Markdown 的本地工具，不附带对话。 |
| [DSH 全局条件](tools/dsh-conditions) | 条件判断插件与测试。 |
| [DSH 功能组件](tools/dsh-functions) | 桌面插件的前端、入口及模块配置。 |
| [DSH 扩展功能](tools/dsh-functions-extra) | 桌面插件的前端、入口及模块配置。 |
| [DSH 重载快捷键](tools/dsh-reload-shortcut) | 桌面插件的前端、入口及模块配置。 |
| [ArkClash 恢复试验](tools/arkclash-route-guard) | 基于 VOD-Studio/ArkClash 0.7.2 的实验补丁。未证明可以稳定恢复连接，未包含签名、证书和节点。 |
| [MCP 配置切换](tools/mcp-toggle) | 通过项目名更新本地 Codex 的 MCP 开关。会写入本机配置并创建备份，使用前请先阅读源码。 |
| [新闻简报调度](tools/news-trigger) | 按日期与时间窗触发的本地简报调度原型，需自行提供自动化标识和工作区。 |
| [消息桥接组件](tools/chat-bridge) | 保留消息分段、状态管理、协议、指令解析和界面代码。未附账号、登录状态、聊天记录或远程操作入口。 |
| [本地任务调度工具](tools/cli-pipeline) | 命令行进程、输出编码与任务执行脚本，未打包本机规则、日志或任务内容。 |
| [文档预览](tools/document-preview) | 将文档转换结果渲染为图片并测量版面占用。原始简历和照片未包含。 |

## 使用说明

各目录独立使用。部分项目为早期原型、脚本或课程摘编，需要自备依赖、素材或示例数据。个人照片、业务台账、账号配置、聊天记录、签名材料与生产环境未随仓库发布。涉及配置、邮件、计划任务或系统设置的脚本，请阅读实现后在隔离环境验证。

本次公开版复验了切水果的 13 项测试、曼哈顿律师跑酷的 25 项测试，以及行星防御两套界面的构建和模拟测试。未对全部程序逐一安装、运行或进行设备验收。

各目录保留原作者声明和随附许可证。上游组件与第三方素材按各自许可使用。未为整个合集另行授予统一许可。
