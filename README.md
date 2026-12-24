# 小鲸鱼余额挂件 · Hermes 桌面版

住在 **Hermes 桌面应用**右下角的鲸鱼娘，帮你盯着 DeepSeek 账户余额：总余额、今日已用、峰谷时段、每轮对话消耗，QQ 弹弹，可拖拽吸附、左吸附镜像翻转。

> 移植自 [MeteorNOX/DeepSeek-Balance-Whale-Widget](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget)（DSH 版，MIT）。
> 原版是 DeepSeek Harness 的 bundle 插件，无法直接装进 Hermes；这里按它的完整规格重写成了 Hermes 桌面插件（前端 `@hermes/plugin-sdk` 磁盘插件 + Python `plugin_api.py` 后端）。

![预览：余额气泡](docs/preview.png)

## 功能

**显示**

- 余额：`GET https://api.deepseek.com/user/balance`，60 秒自动刷新；点鲸鱼手动刷新；余额变化时数字滚动动画（700ms）
- 今日已用：按**余额差值**观测累计（同一天内下降算消费、上升（充值）单独记不冲抵；跨天 / 换币种只重置基准），保留近 7 天；星号 `*` 表示当天是从中途才开始观测的
- 峰谷时段：工作日 9:00–12:00、14:00–18:00（北京时间）高峰，其余空闲；周末全天谷价；2026/2027 法定节假日全天谷价（含调休上班周末按谷价），并给出距下次切换的倒计时
- 每轮对话消耗：读取 Hermes 会话真实 usage（`input_tokens` / `cache_read_tokens` / `output_tokens` 差值），按 DeepSeek 峰谷价目表（Flash / Pro）换算，回合结束弹消耗气泡

**交互**

- 拖拽 + 四边 1/4 区吸附（横纵独立，可组合），左吸附时整体水平镜像（文字同步反向、保持可读）
- 按压 Q 弹（`scaleY(.88) scaleX(1.05)`，底边为原点）+ 按压 / 松开音效
- 点击序列：点鲸鱼出余额气泡 → 再点切随机台词（含 `rua` 动图）→ 再点收起；气泡 5 秒自动收起
- 设置菜单：**右上角 `⋯`（常驻可见）** / **右键鲸鱼** / **长按鲸鱼 0.55 秒** 三条路都能开；菜单里可隐藏 `⋯`，右键与长按照旧
- 余额预警、今日预算提醒（每天各触发一次）

**设置菜单**（自动保存）

| 项 | 说明 |
|---|---|
| 大小 | 0.6–2.5（基准 `clamp(122px, min(250px, min(vw,vh)*0.28) * scale, 625px)`） |
| 音量 / 音效 | 音量 0–100%；音效组：小黄鸭（Ya1/Ya2）、音效 1（D1/D2）、关闭 |
| 结束音 | Minecraft 经验球 / 提示音 A / 关闭 |
| 气泡 / 吸附 | 总开关 |
| 每轮消耗提示 | 开关 + 自动关闭秒数（0 = 不自动关） |
| 余额预警 | 低于 N 元提醒 |
| 今日预算 | 今日已用达到 N 元提醒 |
| 显示 `⋯` 按钮 | 关闭后靠右键 / 长按开菜单 |
| 今日已用校正 | 把当日累计改成实际值（`POST /reconcile`），近 7 天记录一览 |

## 安装

前置：Hermes 桌面版已登录，且 `.env`（`$HERMES_HOME/.env`）里配置了 `DEEPSEEK_API_KEY`。默认价格表按 DeepSeek 官方 CNY 价目（Flash / Pro）；其它模型按 Flash 价估算。

```bash
git clone https://github.com/ThirNie07/hermes-whale-widget.git
cd hermes-whale-widget
python install.py
```

`install.py` 会：

1. 把包复制到 `$HERMES_HOME/plugins/whale-widget`（Windows 默认 `%LOCALAPPDATA%\hermes`）
2. 用 `desktop-src/build.py` 把素材内联，生成 `$HERMES_HOME/desktop-plugins/whale-widget/plugin.js`
3. 执行 `hermes plugins enable whale-widget`（立即生效，无需重启 gateway）

桌面里看到鲸鱼即可；没出来就在 ⌘K 里执行 **Reload desktop plugins**。

手动安装也等价：

```bash
cp -r . "$HERMES_HOME/plugins/whale-widget"
python "$HERMES_HOME/plugins/whale-widget/desktop-src/build.py"
hermes plugins enable whale-widget
```

## 结构

```
plugin.yaml                  agent 侧清单
__init__.py                  空 register（只为让插件可加载、后端路由可挂载）
dashboard/
  manifest.json              {"name":"whale-widget","api":"plugin_api.py"}
  plugin_api.py              GET /balance、POST /reconcile（/api/plugins/whale-widget/…）
desktop-src/
  widget.src.js              桌面端挂件源码（单文件 ESM，DOM 直接挂 body）
  build.py                   内联素材 → desktop-plugins/whale-widget/plugin.js
assets/                      角色图、按压/结束音效、rua 动图（来自上游仓库，MIT）
install.py                   一键安装
```

数据文件：`$HERMES_HOME/whale-widget/ledger.json`（每日 `debit` / `credit` 与观测时间，保留 60 天）。

## 开发

- 改前端：编辑 `desktop-src/widget.src.js` → 跑 `python desktop-src/build.py` → 桌面插件目录里的 `plugin.js` 被写入，Hermes 桌面版会自动热重载（几秒）。
- 改后端：改 `dashboard/plugin_api.py` 后执行 `hermes plugins enable whale-widget`（或重启 Hermes 后端）重新挂载路由。
- 素材是内联 data URL 的：磁盘插件没有静态资源通道，`build.py` 负责把 `assets/` 里的文件替换进 `plugin.js`。

## 测试

`tests/` 里有一套用 jsdom 跑的离线功能测试（不需要 Hermes 桌面版）：把 `desktop-src/widget.src.js` 的 SDK 导入替换成桩，模拟 `ctx` 与 `host.state.*`，共 13 条，覆盖首屏渲染、峰谷倒计时、点击序列（余额 → 随机台词 → 收起）、5 秒自动收起、每轮消耗气泡（空闲价 / 高峰价）、自动关闭秒数、余额预警、设置菜单（`⋯` / 右键 / 长按）与 `POST /reconcile`、dispose 清理。

```bash
cd tests
npm install
npm test
```

## 说明与边界

- 「今日已用」是**余额观测口径**：挂件没开着（Hermes 没运行）期间的消耗看不到；可在菜单里用「今日已用校正」按实际值改。
- 每轮消耗是本地按 token 数 × DeepSeek 价目表估算，未统计文件解析 / TTS / ASR 等单独计费项。
- 峰谷规则与节假日表随政策更新：改 `dashboard/plugin_api.py` 里的 `HOLIDAYS` / `PEAK_HOURS`。
- 角色图与音效来自上游 MIT 仓库，许可见 [`LICENSE`](LICENSE)。
- 设置 → 插件 里切换本插件开关时，Hermes 会在网关里重新扫描插件，可能要 30 秒以上（应用侧 RPC 超时 30 秒就会弹「无法切换 whale-widget」，但网关通常仍会在后台完成切换）。改挂件设置请用鲸鱼自己的菜单（`⋯` / 右键 / 长按），不需要去插件页开关。
