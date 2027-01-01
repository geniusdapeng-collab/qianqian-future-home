# 素材与许可

本项目原创程序及文档采用根目录 LICENSE 中的 MIT 许可。导出的单文件演示保留本说明和相应软件许可。

## 语音版与字幕版

默认语音版沿用同一项目方「千千智能家」qianqian-home 已授权随演示发布的合成旁白。原始音色为微软 zh-CN-XiaoxiaoNeural。本项目节选开场和设备短句，重新编排、剪辑并建立时间索引。演示无需访问语音服务。代码许可不另授第三方音色模型、独立音源库或商标权。超出原演示用途前请核对相应授权，自行替换时请使用具有相应用途授权的录音。

字幕版保留场景文字、时长和三维联动，工作台及其导出的客户网页均不内嵌上述录音。运行 `node build.mjs --voice-free` 可在 `voice-free/dist/` 和 `voice-free/example/` 单独生成该版本。分发字幕版时请勿混入源码中的音频、默认构建目录或旧版客户网页。语音版的静音按钮只影响播放，文件中仍含录音。

## 空间材质

以下 Poly Haven 素材使用 [CC0](https://polyhaven.com/license)。工作台使用本地 JPEG，部分已裁切、调整尺寸或色调。室内家具和装饰几何由程序生成。

- [American Walnut Veneer](https://polyhaven.com/a/american_walnut_veneer)
- [Marble Tiles 02](https://polyhaven.com/a/marble_tiles_02)
- [Herringbone Parquet](https://polyhaven.com/a/herringbone_parquet)
- [Garden Nook](https://polyhaven.com/a/garden_nook)

## 运行时依赖

Three.js、Lucide、fflate、PDF.js 的许可正文由构建程序收集至 dist/licenses.txt，PDF.js 字符映射随附的 Adobe 声明保存在 dist/cmaps/LICENSE。离线客户页内含 Three.js 与 Lucide 的许可正文。示例住宅、客户资料、设备型号及价格用于模拟，不代表真实住址、订单或产品承诺。
