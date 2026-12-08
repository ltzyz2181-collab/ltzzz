

## 2026-12-08 10:12 PST｜无人值守每日运行：blocked_no_eligible_unique_video

仓库 HEAD `676342c2b54f87ddbeb1a15d04e7fd8399924c90`。`latest.json` 指向 12/07 候选，SHA `05ddfaa26b9eda2343d27fab474bab7188c2b3b150df87572fb42ba62ef14720`；来源提交 `ef9190e595b2fb945156990a979b0a9676c2c545` 中的 source SHA 校验通过。全片下载 1,116,465 bytes，SHA 与 manifest 一致；规格 30 秒、720×1280（9:16）、H.264/AAC、单声道 22.05 kHz，平均音量 −22.8 dB、峰值 −1.0 dB，全片解码通过。

抽查 2、8、16、25 秒，文字可读；固定页脚距底边约 90–115 px，落入 Instagram 下方 UI 保留区。Caption 与 12/03–12/07 相同。以 mono 16 kHz s16le 规范化后，12/03–12/07 音轨 SHA 都是 `a2d4366bd21dc17fb277852f8bf6f9f257f8001fe1c30f00acce7286887d8fb9`。对 40 支有 manifest 的 MP4 做音轨与 caption 比对，12/07 至 11/19 都属于同一重复内容系列。此前公开记录指向 Instagram Reel `18166995589478101`（<https://www.instagram.com/reel/DegfCDxiIEr/>）和 YouTube `YzwjWpdlirc`（<https://www.youtube.com/watch?v=YzwjWpdlirc>）。最新不同内容候选是 11/17，前序审计已因页脚落入下方 UI 保留区排除。

扫描 239 份 `results/publishing/` JSON 和 51 份 Instagram manifest。当前精确 SHA 只命中 `results/publishing/manus-dispatch/2026-12-07.json`，状态 `blocked_manus_api_not_configured`，未创建远程任务；没有该 SHA 的公开或排队记录。Instagram MCP `auth.status` 返回需要登录，账号帖子与当日限额无法读取。本次未发起登录流程、未换账号；未调用发布工具、未上传、未重试、未发布。既有每日 10:00（US/Pacific）计划未修改，无 permalink、media_id、发布时间或截图。

回执（任务ID|文件路径|验证方法|未完成项）：

- `ro8cDRW4zoF56gRKpYx6bX|results/publishing/instagram-2026-12-08.json；ops/dispatch/接单回执-MANUS-INSTAGRAM-DAILY.md|latest/manifest/caption 与来源提交 SHA 校验；完整 MP4 下载 SHA、ffprobe、音量及全片解码；2/8/16/25 秒抽帧；40 支 MP4 音轨/caption 比对；239 份发布 JSON 扫描；Instagram auth.status|无合格唯一素材；Instagram 连接器需登录；未发布、未重试，无 permalink/media_id/截图。`
