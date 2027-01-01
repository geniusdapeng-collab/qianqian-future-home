# 参与开发

在本地完成 [README 中的构建](README.md#从源码运行)，再创建一个只解决一个问题的分支。请保留原有依赖锁文件和本机离线演示能力。生成的工作台、客户网页、真实图纸、报价和凭据都留在仓库之外。

## 修改入口

| 领域 | 文件 | 需要同时检查 |
| --- | --- | --- |
| 资料导入与校准 | [intake.js](src/intake.js)、[recognition.js](src/recognition.js) | 多层切换、报告格式、否定需求、尺寸和重新编辑 |
| 设备与规则 | [model.js](src/model.js) | 同一实例的三维交互、点位、价格和场景目标 |
| 空间与软装 | [viewport.js](src/viewport.js)、[architecture.js](src/architecture.js)、[furnish.js](src/furnish.js)、[decor.js](src/decor.js) | 室内、俯视、抬头看灯、跨层、导出和资源释放 |
| 场景讲解 | [story.js](src/story.js)、[playback.js](src/playback.js)、[tour.js](src/tour.js)、[route.js](src/route.js) | 有声与无声、回退、重复播放、出口隐私 |
| 方案放映 | [presentation.js](src/presentation.js)、[screen.js](src/screen.js)、[journey.js](src/journey.js)、[device-route.js](src/device-route.js) | 逐层通路、显影两侧、设备复位、[照片对比](src/lightbox.js)、[照片读写](src/photos.js)、[静音录制](src/recording.js)和离线客户页 |
| 联动试演 | [scenario.js](src/scenario.js)、[rehearsal.js](src/rehearsal.js) | 换场与倒放、无动作与跨层、设备点号、已计价部分、录制字幕白名单、退出后原方案与客户版隐私 |
| 家庭方案 | [decisions.js](src/decisions.js)、[family.js](src/family.js)、[tuning.js](src/tuning.js)、[compare.js](src/compare.js) | 同户型及共有设备起点、切换视角、同室作息、另存隔离、预设覆盖、缺价与客户导出 |
| 安装验收 | [commission.js](src/commission.js)、[read-states.mjs](read-states.mjs) | 点位和目标变动、协议数值、凭据隔离、人工结论、模板兼容、CSV 及[操作说明](COMMISSIONING.md) |
| 生成与存储 | [main.js](src/main.js)、[engine.js](src/engine.js)、[archive.js](src/archive.js) | 失败保留草稿、首帧、版本冲突和重复提交 |
| 交付 | [outputs.js](src/outputs.js)、[pricing.js](src/pricing.js)、[pack.js](src/pack.js)、[build.mjs](build.mjs) | 单据金额、点位编号、客户字段白名单、断网打开 |

## 提交前验证

```sh
pnpm run build
pnpm test
pnpm run acceptance
```

[单元测试](https://nodejs.org/api/test.html)和浏览器检查各有独立入口。单独定位某个界面问题时，可在本机服务运行期间执行对应的测试文件，例如 `node tests/playback.browser.mjs`。完整浏览器检查会自行启动临时服务，使用隔离的浏览器资料，不复用真实客户方案。

[家庭方案回归](tests/decisions.browser.mjs)使用样板和模拟回执，检查画布、手机布局、浏览器存储和客户网页。[协议测试](tests/commission.test.mjs)在独立子进程中模拟响应，无需提供设备或凭据。请勿在测试中连接真实网关。发布包需保留独立读取脚本和现场说明，不要把脚本打进浏览器程序。

报告问题或提交变更时请描述使用场景、复现步骤、预期、实际现象与测试环境。界面改动附桌面和手机截图。同一问题要有能失败、能验证修复的测试。语音、纹理或字体变更请说明来源与授权范围，补充 [NOTICE.md](NOTICE.md)。请先用虚构资料重现，切勿附带客户档案、家庭成员信息、门锁编号、原始图纸、映射、回执或验收单。
