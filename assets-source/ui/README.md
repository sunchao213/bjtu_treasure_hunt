# 开始探索过场动画

用户提供的原始视频（HEVC/H.265 + AAC）按字节保存为 `explore-loading-hevc.mp4`，710272 字节，SHA-256：`acd2379e5015dbab62e5b47a19136a73437d3153121f3438d482d9fe81a42df5`。

2026-11-26 为修复开场黑屏，将发布文件 `public/assets/ui/explore-loading.mp4` 转为 H.264、yuv420p，保留原 1280×544、24fps、约 10.04 秒画面。原播放入口一直静音，因此发布文件去除音轨，原声音仍保存在本目录源文件中。运行时仍按 2 倍速播放。

使用 FFmpeg 重新生成（在项目根目录执行）：

```powershell
ffmpeg -hide_banner -i assets-source/ui/explore-loading-hevc.mp4 -map 0:v:0 -an -c:v libx264 -preset medium -crf 23 -pix_fmt yuv420p -movflags +faststart -y public/assets/ui/explore-loading.mp4
```

`+faststart` 将元数据移到媒体数据前，便于尽早开始解码；发布文件约 1.48 MB。加载器在等待、播放失败或持续缓冲时显示 CSS 进度提示。
