# 墨龙 · 短片版

短片生成、配乐及合成源码。

[查看入口文件](run.py) · [返回项目目录](../../README.md)



## 原项目说明

以下记录来自开发阶段。安装包、历史输出和本机专用文件未全部随附。

墨龙

20 秒 · 3840 × 2160 · 60 fps · 48 kHz 立体声

在 Windows、Python 3.12、OpenGL 4.3 及 NVIDIA NVENC 环境制作。需要本机华文行楷 STXINGKA.TTF，字体不随源码分发。先在解压后的目录中安装依赖，再运行以下命令。运行会覆盖同目录中的同名渲染文件。

```
python -m pip install numpy scipy pillow imageio-ffmpeg skia-python==144.1 moderngl==5.13.0
python run.py
python music.py
python finish.py
```

输出为当前目录下的 墨龙.mp4。可用 python run.py 1 4 6.3 11.5 15 18.5 按升序采样预览。流体模拟有时间依赖，预览请按时间递增排列。

- film.py 绘制龙首、龙角、金瞳、鬃毛与须。
- body.py 驱动龙脊曲线和鳞片、飞鹤、墨滴及片尾书写遮罩。
- run.py 执行二维速度场平流、压力迭代、粒子绘制和视频编码。
- ink.frag 合成纸张、松烟墨色、群山、流雾、日轮、墨环与转场。
- music.py 以泛音、调频、共振滤波及混响合成乐器与环境音。
- finish.py 混流并生成抽帧浏览图。

画面采用二维绘画和分层视差模拟纵深，龙身沿参数曲线运动，须发使用相位延迟。书法采用系统字体轮廓配合分段路径遮罩和飞白纹理。最后 90 帧使用相同的画面输入，声音保留琴音衰减。
