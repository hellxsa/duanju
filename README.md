# 短剧盒子 (Duanju Box)

非官方 Android 客户端，用于浏览和观看 `aihuangdou.com`（黄桃短剧）的短剧内容。

纯 Java + 手写 View 布局，**不依赖 Gradle、不引入任何第三方库**，用 `aapt2 / javac / d8 / zipalign / apksigner` 手工链路打出约 188 KB 的 APK。站点是服务端渲染 HTML + 加密封面 + 实时签名播放地址，客户端用正则解析页面、本地 AES 解密封面、原生 MediaPlayer 播 HLS。

> 本项目仅用于个人学习与技术研究。不存储、不制作、不分发任何内容，版权归原站及权利人所有。站点含仅限成年人观看的内容，请确认已满 18 周岁并遵守所在地区法律。

| 项 | 值 |
|---|---|
| 包名 | `com.duanju.app` |
| 版本 | 1.2（versionCode 3） |
| 最低系统 | Android 6.0 / API 23 |
| 目标系统 | Android 14 / API 34 |
| 源码规模 | 20 个 Java 文件，4343 行 |
| 构建方式 | 手动工具链（`app/build.ps1`），无 Gradle |
| 依赖 | 仅 Android 系统 API + `org.json`（系统内置） |
| 签名 | 自签名，`app/keystore.jks`（alias `duanju`） |
| 主题 | 深色底 `#0B0D12` + 暖黄主色 `#FFC857` |

---

## 功能

### 浏览

- 首页推荐位 + 多个分区海报墙，分区标题带「更多」入口
- 分类频道四个：AI 短剧、AI 漫剧、AI 魔改、AI 美女，支持翻页
- 全站搜索、热门关键词、搜索结果分页（服务端结果数统计）
- 详情页：评分、年份、热度、标签、简介、选集网格、相关推荐
- 通用分页列表页，复用于首页「更多」等任意列表链接

### 播放

- 原生 HLS（AES-128）播放，选集、进度记忆、自动下一集
- 16:9 等横屏视频准备完成后自动转横屏全屏；竖屏短剧保持竖屏
- 播放器右上角手动切换「横屏 / 竖屏」，长按恢复自动判断
- 进度条按「当前播放位置 / 总时长」真实映射；拖动时暂停刷新，松手跳转并同步时间
- 设备不上报总时长时，回退解析 m3u8 的 `#EXTINF` 分片时长求和
- 播放地址过期（403/401）自动重新签发并重试一次
- 原生播放失败可切 WebView 网页播放器兜底

### 本地

- 封面图本地 AES-128-CBC 解密 + 内存 LRU + 磁盘缓存（SHA-1 键、按时间淘汰）
- 观看记录、收藏（SharedPreferences，JSON 数组本地存储）
- 「继续观看」：详情页高亮上次集数、从上次进度续播
- 线路 / 域名可编辑（站点换域名后自行修改，无需发版）
- 首次启动 18+ 年龄确认与免责声明（不可取消）

---

## 目录结构

```
02/
├── app/                        # ★ Android 客户端源码（正式代码）
│   ├── AndroidManifest.xml     # 5 个 Activity + 权限 + 明文流量关闭
│   ├── build.ps1               # 手动构建脚本（7 步流水线）
│   ├── keystore.jks            # 签名密钥（已 gitignore，不入库）
│   ├── java/com/duanju/app/    # 20 个 Java 源文件，见下表
│   └── res/                    # 全套资源：10 个背景 / 18 个图标 / 6 套 mipmap / values
├── dist/                       # 发布产物（APK 已 gitignore）
│   ├── README.md               # v1.2 发布说明
│   └── duanju-box-1.2-source.zip
├── test/                       # 站点逆向探针脚本（Python + Java 单文件实验）
└── *.html / *.js / *.txt / *.bin / *.xml   # 站点抓取样本与逆向产物，见文末
```

### 客户端源码分层

| 层 | 文件 | 行数 | 职责 |
|---|---|---|---|
| 入口 | `MainActivity` | 195 | 四标签壳、底部导航、18+ 年龄门 |
| 页面 | `Screen` | 107 | 标签页基类（`onShow` / `forceRefresh`） |
| | `HomeScreen` | 223 | 首页：推荐位 + 分区墙 |
| | `CategoryScreen` | 214 | 分类：4 频道 chip + 分页海报墙 |
| | `SearchScreen` | 227 | 搜索：输入、热词、结果分页 |
| | `MineScreen` | 320 | 我的：观看记录、收藏、设置 |
| Activity | `DetailActivity` | 400 | 详情页：选集、收藏、续播 |
| | `ListActivity` | 213 | 通用分页列表 |
| | `PlayerActivity` | 799 | 全屏播放器（最长的一个文件） |
| | `WebActivity` | 293 | WebView 兜底：网页播放器、未适配页面 |
| 数据 | `SiteApi` | 211 | 页面抓取、播放票据、封面解密与换签 |
| | `Html` | 218 | 正则解析卡片 / 分区 / 详情 / 分页 |
| | `Prefs` | 174 | 域名、年龄门、观看记录、收藏 |
| | `Models` | 65 | `Drama` / `Section` / `Detail` / `PlayInfo` |
| 网络 | `Http` | 129 | `HttpURLConnection` 封装，Cookie 复用、gzip |
| 图片 | `ImageLoader` | 179 | 4 线程池 + LRU + 磁盘缓存 + 解密 |
| UI 组件 | `DramaCard` | 111 | 通用海报卡 |
| | `GridGroup` | 72 | 自适应高度网格（ScrollView 内可用） |
| | `FlowLayout` | 64 | 标签/热词自动换行 |
| | `Ui` | 129 | dp / 颜色 / 文本 / 按钮 等小工具 |

---

## 技术架构

```
          ┌──────────────────────────────────────────────┐
          │ MainActivity  四标签 + 底部导航 + 18+ 门      │
          └───────┬──────────┬──────────┬────────────────┘
                  │          │          │
            HomeScreen  CategoryScreen SearchScreen  MineScreen
                  │          │          │                 │
                  └──────────┴────┬─────┴─────────────────┘
                                  │  点击卡片
                          DetailActivity ──► ListActivity
                                  │  点选集
                          PlayerActivity ──失败──► WebActivity
                                  │
                         ┌────────┴────────┐
                         │     SiteApi     │  ← 所有站点的唯一入口
                         └───┬─────────┬───┘
                     Http.get   Http.postJson
                             │         │
                       SSR HTML    /api/videos/{id}/episodes/{ep}/playback
                             │
                        Html.cards() / Html.detail() / Html.sections()
                             │
                       Models.Drama / Detail
```

### 数据获取流程

1. **列表页**：`SiteApi.home()/category()/search()/detail()` 取 SSR HTML，顺手用正则从页面里捞出当页的 `imgEncKey` / `imgEncIV` 并缓存到静态字段。
2. **解析**：`Html.cards()` 用 `<article class="drama-card">` 切块，逐块正则取 id / 标题 / 封面 / 评分 / 集数 / 元信息，按 id 去重（顺带过滤 `data-ssp-*` 广告位）。
3. **播放**：`SiteApi.playback(id, ep)` POST 空 JSON 到播放接口拿签名地址，优先 `data.src`，回退 `streams.main` → `cdn.src` → `srcHevc`。
4. **封面**：CDN 返回的不是图片就是密文（看魔数），密文按 AES-128-CBC / NoPadding 解，手工处理 16 字节对齐与去尾；链接过期（401/403）调 `/api/edge/image` 换新签名再重试一次。

### 三个逆向要点

**① 动态密钥的封面加密**

站点给每页下发一对 16 位十六进制字符串（`imgEncKey` / `imgEncIV`），封面走 `AES-128-CBC / NoPadding`——不是 PKCS7，所以密文长度可能不是 16 的倍数。客户端补零到 16 对齐、解完按原始长度截断（`SiteApi.decryptImage`）。换签接口 `/api/edge/image` 会顺带下发新的 key/iv，一并更新。

**② 短时效的签名 CDN 地址**

封面和视频地址都带 `auth_key`，几分钟到几小时就失效。封面走「失败→换签→重试一次」，播放走「403/401→重新调 playback→重试一次」，并把重试次数封顶避免风暴。

**③ 服务端渲染页面的正则解析**

没有 API 文档，全靠对着页面结构写正则。`Html` 里集中了二十余条 Pattern，容错策略是「取不到就空字符串，不抛异常」，因此站点改版时表现为「某字段变空」而不是崩溃。这是本项目最脆弱的一层，改版后需要重新对照 `home.html` / `video.html` 样本修正则。

### 播放器实现要点

- 自定义 `AspectVideoView extends VideoView`，在 `onMeasure` 里按视频宽高比适配，避免拉伸/黑边错位。
- `onPrepared` 拿 `getVideoWidth/Height`，宽 > 高则自动 `setRequestedOrientation(LANDSCAPE)`；手动切换后置 `manualOrientation=true`，长按清空恢复自动。
- 进度条统一走 `durationMs`：优先 `player.getDuration()`，为 0 时异步抓 m3u8 累加 `#EXTINF`。
- 进度写入节流，`onPause` / `onDestroy` / 切集时落 `Prefs.addHistory`（同 id 覆盖，天然去重）。

---

## 构建

工具链不随仓库分发，需自备：

| 组件 | 路径（脚本内硬编码） |
|---|---|
| JDK 17 | `D:\work\02\tools\jdk17\jdk-17.0.13+11` |
| Android SDK 平台 | `D:\work\02\tools\sdk\android-14`（build-tools） / `android-34\android.jar` |

在 Windows 上执行：

```powershell
powershell -ExecutionPolicy Bypass -File D:\work\02\app\build.ps1
```

脚本流水线：

1. `clean` — 清空 `app/build`
2. `aapt2 compile` — `res/` → `res.zip`
3. `aapt2 link` — 生成 `base.apk` 与 `R.java`（写入 `build/gen`）
4. `javac` — `-source 1.8 -target 1.8` 编译全部源码 + `R.java`
5. `d8` — `--release --min-api 23` 产出 `classes.dex`
6. `jar uf` + `zipalign -p -f 4` — 打包对齐
7. `apksigner sign` — 用 `app/keystore.jks` 签名并 `verify --print-certs`

输出：`app/build/app-release.apk`

> ⚠️ 脚本里写死了工具链绝对路径和密钥口令，换机器必须改。后续升级务必沿用同一 `keystore.jks`，否则无法覆盖安装。

---

## 安装与使用

1. 将 APK 传到手机安装（需允许「安装未知来源应用」）。
2. 首次打开弹出 18+ 提示，确认后进入；点「退出」直接结束进程。
3. 底部四标签：首页 / 分类 / 搜索 / 我的。
4. 站点换域名：进入「我的 → 线路 / 域名」，填 `https://new-domain.com` 保存，全局自动刷新。
5. 原生播放失败：播放器内点「网页播放」，或详情页右上角走网页兜底。

---

## 版本历史

### v1.2

- 横屏视频（如 16:9）准备完成后自动旋转横屏全屏播放
- 新增播放器「横屏 / 竖屏」手动切换，长按恢复自动判断
- 修复进度条始终满格的问题，改为位置 / 总时长正确映射
- 拖动进度条时暂停自动刷新，松手后跳转并同步时间显示
- 横屏返回详情页时主界面恢复竖屏布局

### v1.1 及更早

- 首页 / 分类 / 搜索 / 详情 / 播放主链路打通，观看记录与收藏、封面解密缓存、网页兜底

---

## 已知限制

| 问题 | 说明 |
|---|---|
| 正则解析脆弱 | 站点改版即失效，表现是字段变空而非崩溃，需对照 `home.html` / `video.html` 修 Pattern |
| 构建不可移植 | `build.ps1` 硬编码 `D:\work\02\...` 路径与口令，无 Gradle 配置 |
| 无自动更新 | 版本升级靠手动下载 APK 覆盖安装，必须同签名 |
| 无平板/横屏壳适配 | 除播放器外全部锁定竖屏 |
| 仅 Android | 无 iOS / Web 版 |
| 明文流量关闭 | `usesCleartextTraffic=false`，站点若退回 http 会直接失败 |

---

## 根目录的逆向产物说明

这些文件**不是构建所需**，是开发阶段对着站点做逆向与接口验证留下的样本，保留用于日后修正则、复现问题：

| 文件 | 内容 |
|---|---|
| `home.html` / `video.html` | 首页与播放页 SSR 快照（正则对齐依据） |
| `list.html` / `list2.html` / `search.html` / `rank.html` | 列表、搜索、榜单页快照 |
| `crypto.txt` | 站点 `crypto-image.js`（封面解密库原件） |
| `rules.txt` | `crypto-image-rules.js`（原图 → WebP 候选地址规则） |
| `setup.txt` | `crypto-image-setup.js`（首屏配置与 Worker 复用） |
| `worker.js` | 解密 Web Worker（WebCrypto + CryptoJS 回退） |
| `boot.js` | `nine-boot.js`，全站前端渐进增强入口 |
| `play.js` / `playback.js` | 站点播放器脚本与 playback 请求模块 |
| `services-content.js` | 站点 `services/content` 模块 |
| `stream.m3u8` | HLS 播放列表样本（含 `#EXT-X-KEY` AES-128 密钥 URI） |
| `body.json` | 图片换签接口请求体样本 |
| `img.bin` / `img_plain.bin` / `img.hdr` | 加密封面样本、解密结果、原始响应头 |
| `test_decrypt.py` / `test_stream.py` | 封面解密验证脚本、播放流探测脚本（走本地代理） |
| `test/` | 图片管线、列表、时长、刷新等单点实验（Python / Java 单文件） |
| `repo.xml` | Android SDK 仓库清单，**工具链残留，与本项目无关**，可删 |

---

## 免责声明

本应用为第三方非官方客户端，不存储、不制作、不分发任何视频或图文内容。所有内容均来自原站，版权归原站及权利人所有。封面图片在本地解密后仅用于显示，视频播放地址由原站实时签发。本应用仅用于个人学习与技术研究，请支持正版。若你未满 18 周岁，请立即停止使用。
