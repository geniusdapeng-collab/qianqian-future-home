# 安装验收与设备回读

适用于门店顾问和现场调试人员。使用工作台打开「家庭方案 → 安装验收」。请在原方案中记录结果。客户演示网页不含验收记录。

## 按点号记录现场结果

1. 从「安装点位」核对楼层、房间、型号及图上的点号。在「安装验收」选择预设或自定义场景。列表只包含参与该场景的设备，点号沿用全屋安装图。
2. 在现场按授权流程触发场景，检查实物。工作台切换场景只改变核验目标，不会向设备发送命令。
3. 逐台填写现场实测值，选择人工结论。亮度、开合和音量用 0–100 的整数百分比，空调填 16–30 的整数设定温度，关机填 0。开关和门锁用下拉框。感应器的「监测中」表示已启用，不能据此推定告警链路正常。
4. 实测与目标相符才可选「通过」。无法读取或现象异常时选「异常」并记录原因，最多 160 字。未核实的设备保留「待验」。进度计入通过和异常，完成核验的台数可能包含需要整改的设备。
5. 点击「保存验收」写入当前浏览器的本机方案库，之后可换场景或「导出验收 CSV」。CSV 包含所选场景的所有点位及位置，筛选只影响屏幕显示。异常复核后可更新原记录。每个场景每台设备保留最新一条，需留档时先导出。
6. 更改点号、位置、房间、楼层、品牌型号或场景目标时，受影响点位的旧结果会失效。移动实物、替换同型号设备或改接线路后，若方案数据未同步变化，请主动重验。现场安全与合规验收仍由有资格的人员完成。

## 可选的 Home Assistant 只读核对

**只使用获准访问的实例和实体。** 使用单独的最小权限账号及可信电脑。脚本只读指定实体，账号令牌本身可能还有其他权限。无需真实设备或没有 HTTPS 时，直接使用人工记录。

1. 在目标场景展开「Home Assistant · 只读回执」，点击「下载映射模板」。每一行给出点号、设备类型和允许的实体域。
2. 用本地文本编辑器打开 `mapping.json`。对照安装图和 Home Assistant 中的实体，逐行核实实物归属。将文件放在工作台目录，只填写 `entity`，例如把主灯一行的空字符串改成 `"light.living_main"`。不读取的点位保留空字符串，不增删、不改顺序。文件中不要放网址、密码或令牌。
3. 使用工作台所在目录的 [read-states.mjs](read-states.mjs)。由本机受信任的凭据管理工具仅向该子进程注入 `HA_URL` 和 `HA_TOKEN`。前者为可信 HTTPS 根地址，可带端口，不含用户信息、路径、查询或片段。后者为该实例已授权的访问令牌，不带 Bearer 前缀。不要写入命令行、项目、网页或共享配置。
4. 已注入子进程环境时，运行下列命令。第一个文件为映射，第二个为新回执。已有同名文件不会被覆盖。

```sh
node read-states.mjs mapping.json receipt.json
```

在使用 [zsh](https://zsh.sourceforge.io/Doc/Release/Shell-Builtin-Commands.html) 的 Mac 上也可从工作台目录运行下列一次性子进程，按提示分别输入根地址和令牌。令牌输入时不回显。不要将令牌直接替换进以下代码。

```zsh
(
  set +x
  read -r 'HA_URL?Home Assistant HTTPS 根地址 ' || exit 1
  read -rs 'HA_TOKEN?授权令牌 ' || exit 1
  print
  export HA_URL HA_TOKEN
  exec node read-states.mjs mapping.json receipt.json
)
```

5. 读完立即回到原项目、原场景「导入回执」，选择 `receipt.json`。确认点号和上报时间，筛选「协议差异」检查偏差。协议值不会替你填写实测或勾选通过。再次读取时，未映射的设备保留此前带时间戳的历史读数。点击「保存验收」才会落入方案库。

### 能对照的读数

| 设备 | 实体域 | 采用的状态 |
| --- | --- | --- |
| 主灯、筒灯、吊灯、灯带、夜灯 | [light](https://contributors.home-assistant.io/core/entities/light/) | off 记 0，on 要求 brightness 为 1–255，按 255 为满量程取整，最低记 1% |
| 窗帘 | [cover](https://contributors.home-assistant.io/core/entities/cover/) | 要求静止且有 current_position 整数，closed 为 0，open 为 1–100。100 表示全开 |
| 门锁 | [lock](https://contributors.home-assistant.io/core/entities/lock/) | 只接受 locked 或 unlocked |
| 电视、新风 | [switch](https://contributors.home-assistant.io/core/entities/switch/) | 仅适用于开关确实表示本机启停的场合，on 为开启，off 为关闭 |

其他设备用人工记录。协议读数反映 Home Assistant 的状态或设定值，无法证明实物效果、线路正确或传感器可靠性。特别要核实窗帘开合方向和开关含义。模板与回执的绑定值可发现方案错配，无法鉴别同类实体是否接反，也无法鉴别伪造文件。只导入自己刚生成的本机回执。

### 异常处理与隐私

- 脚本通过 [Home Assistant REST API](https://contributors.home-assistant.io/core/internals/rest-api/) 逐台执行 `GET /api/states/<entity_id>`，不枚举实体，不调用控制服务，不跟随重定向。最多 200 台，每台限时 5 秒，每批限时 60 秒。失败时整批停止。需要拆批时，保留所有模板行，分批填写不同的实体。
- 拒绝实体重复、类型不符、未授权、连接失败、离线、过渡状态和无法换算的数值。检查证书、账号授权及映射。不要关闭 TLS 校验。HTTP 401 或 403 时向实例管理员核实权限，404 时核对实体标识。
- 使用 [状态对象](https://www.home-assistant.io/docs/configuration/state_object/) 的 last_reported，缺失时采用 last_updated。设备上报和脚本读取时间在导入时均须在过去 5 分钟内。部分设备长期不变化时不会更新此时间。请核对时钟，等待新上报或改用人工核对。时间倒退、重复或更旧的回执不予导入。
- 项目或场景变更后重新导出映射，勿直接修改绑定信息。映射含实体标识，回执只含点号、设备类型、换算后的值、时间及绑定信息。CSV 含位置、名称、读数和备注。请按现场资料管理要求保管，不要作为客户网页的附件。
- 脚本使用 [Node.js 内置接口](https://nodejs.org/api/globals.html) 和[文件系统接口](https://nodejs.org/api/fs.html)，无需安装第三方包。测试采用模拟 REST 响应，见源码中的 `tests/commission.test.mjs`。首次现场使用前需对照实际实例和实物核验映射。
