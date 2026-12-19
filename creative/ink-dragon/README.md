# 墨龙 · 程序化水墨

GLSL、运镜、音效和渲染工具。字体和视频成品未打包。

[查看入口文件](render.py) · [返回项目目录](../../README.md)



![水墨动画海报](out/molong_poster.png)

## 原项目说明

以下记录来自开发阶段。安装包、历史输出和本机专用文件未全部随附。

《墨龙》 MOLONG — 程序化水墨巨龙动画

20 秒 · 16:9 横屏 · 3840×2160 · 60 FPS · H.264 High@5.2 / AAC 48 kHz 立体声 · MP4

成片：`out/molong_4k60.mp4`（工作区根目录另附副本 `墨龙_4K60.mp4`），另提供 1080p 便捷版 `out/molong_1080p.mp4`（根目录 `墨龙_1080p.mp4`）与 4K 静帧海报 `out/molong_poster.png`（根目录 `墨龙_海报.png`）。

视频：3840×2160、H.264 High@5.2、yuv420p、BT.709、60.000 FPS、1200 帧、平均约 62 Mbps；音频：AAC-LC 48 kHz 双声道约 320 kbps；总时长 20.000 秒；文件约 156 MB。已通过全片解码校验（ffmpeg 无错误）、1200 帧/20.000s 校验与定格帧检查。

## 九幕时间线

| 时间 | 幕 | 画面 | 音乐 / 音效 |
|---|---|---|---|
| 00:00–01.20 | 墨落无声 | 宣纸留白、墨滴坠落、入水、皇冠状水花与同心涟漪 | 古琴泛音、水滴、水波 |
| 01.20–03.00 | 墨化天地 | 墨丝流体旋涡、镜头拉远、数十万墨尘聚散、水墨向山河晕开 | 古琴低音、墨流与水声 |
| 03.00–04.80 | 山河初现 | 五层水墨群山、流雾、朱砂红日、仙鹤右→左飞过、缓推 | 箫、古琴、鹤鸣、山谷混响 |
| 04.80–07.70 | 墨龙腾空 | 墨龙自云雾中昂首腾起，低角度转侧面跟随，龙鳞自头向尾逐片浮现 | 中国大鼓、低音号、弦乐渐强 |
| 07.70–09.20 | 穿云入雾 | 云雾迎面涌入、白幕转场、云中两点金瞳与龙影渐显 | 音乐收束、风声、云中低频与箫音微光 |
| 09.20–12.30 | 神龙迎面 | 正面 3/4 推近、金瞳点亮、张口露齿、龙吟与径向冲击，11.5s 高潮 | 战鼓滚奏加速、弦乐与号角、神龙吟啸、冲击 |
| 12.30–13.80 | 贴身穿行 | 镜头侧闪贴过龙眼龙角，沿龙颈龙身高速穿行，近距金鳞与飞白墨扫转场 | 高速气流、低频冲击、金属鳞片颗粒、墨扫 |
| 13.80–16.90 | 游龙成圆 | 巨龙盘成圆环顺时针游动，墨环在龙身之下逐段写出，龙身化尘、笔环收锋 | 管弦主题展开、鼓、二胡、圆号，随后收束 |
| 16.90–20.00 | 墨龙落印 | 山水褪为淡影，竖排行草“墨龙”逐笔浮现，朱砂印章落下，最后约 1.5 秒定格 | 毛笔摩擦宣纸、印章落纸、古琴余音 |

结尾静止段：18.50s–20.00s（1.5 秒画面完全定格）。

## 技术实现（全部程序化）

- **渲染**：Python + moderngl，RTX 4070 OpenGL 3.3 离线渲染；3840×2160 HDR RGBA16F 流水线；四分之一分辨率 Bloom；径向速度模糊 + 多子帧时域运动模糊（12.3–13.8s 4–6 子帧，其它高速段 2–3 子帧）。
- **水墨山水**（`shaders/landscape.glsl`）：程序化宣纸纤维、五层视差山体（手绘式山峰组合 + 脊线噪声 + 皴擦干湿墨 + 山体受光）、动态流雾、朱砂红日（边缘渗化）、SDF 仙鹤群与扇翅动画。
- **墨滴与墨流**（`shaders/water.glsl`）：程序化墨流模拟——域扭曲 fbm + 旋涡卷吸 + 径向扩散 + 细丝/墨点/枯笔留白；皇冠水花颗粒、抛物飞溅墨滴、同心涟漪、显微慢动作下落墨滴高光/金色反光。
- **程序化三维墨龙**（`shaders/dragon.glsl`）：全 SDF 场景——鹿角龙角、金色眉刃与面部纹饰、张口下颌、獠牙、舌、喉腔、长须、鬃毛、颌须、四爪、背鳍；30 段变半径胶囊链构成 S 形龙身；鳞片采用叠瓦式（seigaiha）算法，带金色自由边、逐片浮现闪光与流动高光；身体运动为头部引导的多频 S 波，鬃须带延迟惯性摆动。
- **圆环与书法**：3D 龙身在 `uCircle` 模式下沿 30/(2π) 半径的正圆轨道盘绕（见 `film.py` 中 `bodyCenter` 与 `uModelPivot/RotZ` 变换）；2D 毛笔圆环（`shaders/ring.glsl`）按顺时针方向在龙身下方写出，含干湿、飞白、崩边、墨点与收锋；龙身淡出后墨环显现。
- **片名与印章**：`make_title_assets.py` 使用开源行书字体 Ma Shan Zheng，在 4K 画布上生成墨迹纹理、飞白、枯笔、渗化边缘，并按字形连通笔画排序生成逐笔显示场；朱砂印章由程序化印泥肌理、刻缺、边框与朱底白文“墨龙”组成。纹理位置/竖排/印章落位全部在 `shaders/overlay2d.glsl` 中完成。
- **云雾**（`shaders/clouds.glsl`）：体积感 fbm 云团、域扭曲、风切变条纹、低雾包络、龙吟径向破云。
- **粒子**（`shaders/particles.vert/.frag`）：15 万墨尘 + 10 万金尘 + 7 万浮尘，共 32 万粒子的解析轨迹系统；用于墨尘爆散、龙侧飞尘、龙吟冲击、贴身穿行火花、龙身化尘、环周/片名浮尘。
- **片头片尾调色**：线性空间合成 → Bloom → 色彩分级（暖高光/冷暗部、轻微饱和、暗角、动态胶片颗粒）→ sRGB；`shaders/blend.glsl` 负责水墨场景的湿边径向溶接；`shaders/brushwipe.glsl` 负责 13.6s 的飞白墨扫转场。
- **配乐与音效**（`audio.py`，纯 Python 信号合成，未使用采样素材或 AI 音频）：加法/减法合成古琴（含泛音、滑音、吟猱）、箫（气噪与颤音）、二胡（共振峰、滑音、颤音）、弦乐群、圆号、大鼓/堂鼓、锣/镲、仙鹤鸣叫；三条并联共振峰 + 次谐波 + 噪声的合成龙吟；水滴、水波、风、云、高速气流、金属鳞片颗粒、毛笔、印章落纸。所有声音经合成脉冲响应混响、总线 EQ/软限幅与峰值归一化，48 kHz 立体声 20.000s。综合响度约 -14.4 LUFS，真峰值 -0.7 dBFS。

## 目录结构

```
inkdragon/
  film.py             主时间线、各幕镜头、合成与后处理
  render.py           逐帧渲染 → ffmpeg NVENC 编码 MP4（含时域运动模糊）
  engine.py           moderngl 封装（全屏 pass、FBO、粒子 VAO）
  audio.py            原创配乐与音效合成，输出 out/molong_audio.wav
  make_title_assets.py 片名书法纹理、逐笔显示场与朱砂印章
  shaders/            GLSL：landscape / water / dragon / clouds / ring / glints /
                      composite / blend / brushwipe / overlay2d / particles /
                      bright / blur / radial_blur / final
  assets/             title_ink.png, title_reveal.png, seal.png（程序生成）
  fonts/              MaShanZheng-Regular.ttf（SIL OFL）等
  preview/            质检用静帧与拼图
  out/                molong_4k60.mp4, molong_audio.wav, render_4k.log
```

## 复现

环境：Windows + NVIDIA GPU + Python 3.12（moderngl、numpy、scipy、Pillow、soundfile）+ ffmpeg（含 h264_nvenc）。

```powershell
$py = "python"
& $py make_title_assets.py         # 重建片名书法纹理、逐笔显示场与朱砂印章（约 30 s）
& $py audio.py                     # 合成 out/molong_audio.wav
& $py render.py --width 3840 --height 2160 --fps 60 --bitrate 65M `
    --out out/molong_4k60.mp4 --log out/render_4k.log
```

低分辨率快速预览：

```powershell
& $py render.py --width 960 --height 540 --bitrate 12M --out out/preview_540.mp4
```

## 约束与合规

- 所有画面元素均由自写 GLSL 着色器、数学函数、程序化网格/SDF、粒子系统与 Python 生成的纹理组成；没有调用任何 AI 图片/视频/音频生成服务，也没有使用外部图片、视频或音乐素材。
- 唯一的外部素材为开源中文字体 Ma Shan Zheng（SIL Open Font License）及运行库；片名文字轮廓由该字体渲染后再经程序化飞白/枯笔/渗化处理。
- 画面中除结尾的“墨龙”书法与朱砂印章外，没有字幕、水印、Logo 或其它文字。
- 成片规格：3840×2160、16:9、60.000 FPS、1200 帧、20.000 秒、H.264 High@5.2、yuv420p 8bit、BT.709、AAC 48 kHz 双声道；moov 前置（faststart）。
