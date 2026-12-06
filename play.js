// nine-play.js —— 9pm 主题分集播放页 /video/{id}/{n}/ 的前端入口。
//
// 定位：**DOM 全部由服务端渲染（layouts/nine-play.tpl），本文件只做渐进增强**。
//   1. 把原型那套控件 DOM（.player-controls / .big-play / .watch-rail）绑到真实
//      xgplayer 实例上（create_player 传 controls:false，与 pages/drama-play.js 同一手法）——
//      这是框架文档 §0.3 偏离 #5「CSS 模拟播放器 → 真实播放器」的落地方式：
//      **保留原型控件的外观与结构，只把行为换成真的**。
//   2. 选集分段 / 全部剧集抽屉 / 正倒序：全部从 SSR 下发的 #ninePlayData 渲染，不打接口。
//   3. 简介展开、评论计数/提交/展开、相关推荐换一批、清屏。
//
// ╔══ ⚠️ 本页「一集 ≠ 一次页面加载」（2026-09-02 起）════════════════════════════╗
// ║ 同剧切集（下一集 / 选集 / 自动连播）**不再整页跳转**，改为就地换源：           ║
// ║ 换 xgplayer 的 src + history.replaceState 改地址栏 + 逐块改文案（switchEpisode）。║
// ║ 理由：整页跳会丢掉用户手势，浏览器随即禁掉有声 autoplay，也丢掉播放器的一切     ║
// ║ 运行时状态（音量、静音、倍速）—— 这正是「勾了自动连播却停在 0:00」「点下一集   ║
// ║ 不播」「静音切集后自己出声」三个现象的同一个根因。                             ║
// ║                                                                              ║
// ║ 代价：本文件里**任何「进页面时算一次就不管了」的逻辑都不再成立**。改这里之前     ║
// ║ 先问自己「这个值会不会随集号变」。已经处理过的（改动时别退回去）：              ║
// ║   · data.startEp —— 「当前集」的唯一事实来源，switchEpisode 里就地更新；        ║
// ║     markWatched / saveHistory / renderChips / 追更 seen_ep 全靠它，别再缓存副本。║
// ║   · data.current —— 当前集的播放源，同步更新（重试按钮要用它）。               ║
// ║   · playReported —— 「本次页面加载只上报一次播放量」，切集时重置，              ║
// ║     以保持与老的「一集一次整页加载」完全相同的计数口径。                        ║
// ║   · speedIdx / playbackRate —— 换源后 <video> 会把倍速复位，切集后要重新贴。    ║
// ║   · curRange —— 选集分段。SSR 出的是**当前集所在那一段**，不是第 0 段。         ║
// ║   · LastPlayTime 插件的 config.key —— 续播位置的 localStorage 键要跟着换集，   ║
// ║     否则第 2 集的进度会写进第 1 集的键里。                                     ║
// ║   · bindMedia —— **只能调一次**。换源不会重建 <video>，再调一次就是重复挂监听。 ║
// ║   · reversed（正/倒序）—— 页面级状态，切集只重绘列表、绝不重置它；桌面与 H5     ║
// ║     抽屉两颗按钮共用这一个变量（setReversed / paintOrderButtons）。            ║
// ║ 不受影响的（作品级状态，切集时什么都不用做）：收藏、追更、评论列表、相关推荐。   ║
// ║                                                                              ║
// ║ 切集入口共四个，全部收口到 switchEpisode：控件栏「下一集」/ 选集 chip /         ║
// ║ 自动连播 onEnded / H5 上下滑动手势（bindSwipeNav → goSwipe）。                 ║
// ║ 只有**跨作品**才整页跳（滑到末集之后、侧栏推荐的播放按钮），靠 sessionStorage    ║
// ║ 一次性标记把播放意图带到落地页。                                               ║
// ╚══════════════════════════════════════════════════════════════════════════════╝
//
// ⚠️ paths/shim 必须含 zui（+gsap）：依赖链 services/content → modules/utils →
//    modules/feedback → zui(需 jquery)。漏配会让 requirejs 回调**整体不执行** ——
//    页面照常渲染、控制台只有一行 `Script error for "zui"`，但本页所有交互静默失效。
// ⚠️ requirejs 依赖数组与回调形参**按位对应**，新增依赖必须同步加形参
//    （错位 = 拿到别的模块，HEVC 探测恒 false，全量静默走 h264）。
requirejs.config({
  urlArgs: 'v=' + js_assets_version,
  baseUrl: public_path + '/js',
  paths: { gsap: 'lib/gsap', jquery: 'lib/jquery', zui: 'lib/zui' },
  shim: { zui: ['jquery'] },
})

// ── 全站外壳（独立于下面那条播放器主链，故意分开 require）──
// 播放页不加载 pages/nine-boot.js，但它同样套了 components/nine/topnav 与
// components/nine/login-modal。这两个模块负责：
//   · modules/nine-auth：绑定 #nineAuthModal，并把 `window.DramaAuth.open/.toast`
//     暴露出来 —— 本文件的 ensureLogin()/toast() 就是找这个全局，
//     不接上的话「点收藏 → 未登录」这条路会静默无提示、无弹窗。
//   · modules/nine-shell：顶栏移动端抽屉 + 顶栏用户区（播放页无 dock / FAB，模块内自带守卫）。
//   · modules/nine-a2hs：H5「添加到主屏幕」引导条（2026-09-15 运营要求播放页也出）。
//     ⚠️ 它在本页**不会**压住播放区：CSS §14 用 body.has-a2hs-bar 把 .watch-page 的高度
//        减去实测的 --a2hs-h，播放区（flex:1）跟着变矮，让出真实空间而不是浮在上面 ——
//        所以上下滑切集的手势区、控件栏、watch-rail 都不受影响。全屏时模块自己会隐藏。
// 单独一条 require：不改动下面依赖数组与形参的按位对应关系。
requirejs(['modules/nine-auth', 'modules/nine-shell', 'modules/nine-a2hs'], function (nineAuth, nineShell, nineA2hs) {
  try { nineAuth.init() } catch (e) {
    if (window.console && console.error) console.error('[nine-play] nine-auth init failed:', e)
  }
  try { nineShell.init() } catch (e) {
    if (window.console && console.error) console.error('[nine-play] nine-shell init failed:', e)
  }
  try { nineA2hs.init() } catch (e) {
    if (window.console && console.error) console.error('[nine-play] nine-a2hs init failed:', e)
  }
})

// ── 视频卡片曝光 / 点击上报（本站 /api/videos/rec-events，首页推荐分的 CTR 数据源）──
// 与 pages/nine-boot.js 里那条同一个模块：本页不走 nine-boot，得自己引一次。
// 覆盖侧栏「相关推荐」（a.watch-reco-main）与 H5 详情抽屉「更多好剧推荐」（components/nine/card）。
// 播放页只在主域上，不存在中转页问题（模块 init() 里也有兜底守卫）。单独一条 require，理由同上。
requirejs(['modules/video-rec-track'], function (recTrack) {
  try { recTrack.init() } catch (e) {
    if (window.console && console.error) console.error('[nine-play] video-rec-track init failed:', e)
  }
})

// modules/nine-store 是零依赖模块（define([], ...)），加进主链不会牵进 jquery/zui，首屏成本可忽略。
// ⚠️ 这里要 store 的原因**已于 2026-09-02 改变**：追更早不再读写本地 `9pm:follows`（已迁到
// 服务端 sq_video_subscribe，见下方追更按钮那段的三条铁律）。现在 store 只服务仍是本地态的
// 那几项（`9pm:watched` 已看标记、播放器音量/倍速等偏好），别再照旧注释把追更改回本地。
requirejs(['plugins/player', 'plugins/hevc', 'plugins/lazyload', 'modules/nine-store', 'modules/nine-interlude', 'modules/nine-interlude-policy', 'services/playback', 'modules/nine-story-links', 'modules/home-rec'], function (player, hevc, lazyload, store, nineInterlude, nineInterludePolicy, playback, storyLinks, homeRec) {
  'use strict'

  // 侧栏推荐封面走同一条解密管线（与 nine-boot.js 口径一致）。
  try {
    window.nineLazyload = lazyload
    lazyload.load_image('data-src')
  } catch (e) {}

  var data = {}
  try {
    var initial = document.getElementById('ninePlayData')
    if (initial) data = JSON.parse(initial.textContent || '{}')
  } catch (e) { data = {} }

  var interludePolicy = nineInterludePolicy.create()
  var interludeView = nineInterlude.createViewTracker({
    policy: interludePolicy,
    context: function () { return { work: data.id, episode: curEp() } },
    visible: function () { return !document.hidden },
  })
  // 进入当前可见新集即计数，与完播埋点和媒体加载分开。
  interludeView.enter()
  document.addEventListener('visibilitychange', function () { interludeView.visibilityChanged() })

  var LS = {
    history: '9pm:history',
    watched: '9pm:watched',
    autoplay: '9pm:autoplay',
    // 音量/静音偏好，见下方 readAudioPref 的铁律注释。
    audio: '9pm:audio',
  }
  var PROGRESS_INTERVAL_MS = 1000 // 观看进度写入频率（框架文档 §0.2）
  var WATCHED_RATIO = 0.05        // 「已看」判定阈值：progress ≥ 5%
  var HISTORY_MAX = 50            // 历史上限 50 条
  var SPEEDS = [1, 1.25, 1.5, 2]

  // DEFAULT_LOADING 全站统一的封面占位图（335×188 深灰底 + 黄豆短剧水印），
  // 与 components/nine/card*.tpl、layouts/nine-play.tpl 直出的占位 src 是同一张。
  // ⚠️ 必须带 ?v=：JS 拼的 URL 绕开模板的 ?v={{assetVer}}，而 nginx 给静态图发长缓存，
  //    不带版本号换了图也推不下去。
  // ⚠️ 没有直接引用 plugins/lazyload.js 里的同名常量：它没写进那个模块的 return，
  //    本页虽然 require 了 lazyload，拿到的对象上也没有这个字段；本次改动又只许动
  //    三个 JS 文件，故按同一口径就地拼一份。若以后把 DEFAULT_LOADING 加进 lazyload
  //    的导出，这里应改成引用它。
  var _assetVer = (typeof js_assets_version !== 'undefined' && js_assets_version) ? js_assets_version : ''
  var DEFAULT_LOADING = public_path + '/images/drama-loading.png' + (_assetVer ? '?v=' + _assetVer : '')

  function $(id) { return document.getElementById(id) }
  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key)
      return raw ? JSON.parse(raw) : fallback
    } catch (e) { return fallback }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)) } catch (e) {}
  }

  // ─────────────────── 全局音频偏好：一次静音，之后处处静音 ───────────────────
  //
  // 口径按主流视频站（YouTube / B 站）：静音与音量是一条**永久**偏好，关标签页、
  // 关浏览器、隔几天再来都还在。所以载体是 **localStorage**，不是 sessionStorage。
  // 生效范围：跨刷新、跨集（就地切集）、跨作品、跨标签页。
  //
  // ┌─【铁律：策略降级静音绝不许写进这里】─────────────────────────────────────┐
  // │ 只有**用户主动操作**（点喇叭按钮、拖音量条）才能写这份偏好；浏览器自动播放   │
  // │ 策略逼出来的降级静音（见 requestPlay 的 muted 重试）**绝不写**。            │
  // │ 载体是 localStorage 意味着：**误记一次用户就被永久静音** —— 用户不会自己去   │
  // │ 清 localStorage，就再也开不了声，而且全程没有任何报错信号，只会变成一张      │
  // │ 「视频没声音」的工单。dx150 的 hg-play.js:117 记着同款事故。                │
  // │ 「必须永久记住」与「绝不能记降级值」不矛盾：前者记的是**用户表达过的意图**，  │
  // │ 后者是**浏览器替用户做的妥协**。新增写入点前先确认它一定发生在用户手势里。    │
  // │ volume 同理：播放器降级时会把 volume 一并归零，那个 0 也不是用户意图。       │
  // │ ⚠️ 具体到本文件：`volumechange` 监听器（syncVolume）只负责画 UI，            │
  // │    **一个字都不许往 localStorage 写** —— 它收得到降级静音那一发事件。        │
  // └──────────────────────────────────────────────────────────────────────────┘
  //
  // 存储结构：{ muted: boolean, volume: number(0~1) }。
  // 脏数据一律当没存过（非法 JSON / 不是对象 / 缺字段 / volume 非有限数或不在 0~1），
  // 返回 null，由调用方回落播放器默认值（volume=1, muted=false），即老行为。
  function readAudioPref() {
    try {
      var o = JSON.parse(localStorage.getItem(LS.audio) || 'null')
      if (!o || typeof o !== 'object') return null
      if (typeof o.muted !== 'boolean') return null
      if (typeof o.volume !== 'number' || !isFinite(o.volume)) return null
      if (!(o.volume >= 0 && o.volume <= 1)) return null
      return { volume: o.volume, muted: o.muted }
    } catch (e) {
      return null // 隐私模式/禁用存储/解析异常：退回默认值，绝不能让播放器初始化挂掉
    }
  }
  // writeAudioPref **只允许「确属用户手势」的调用方进来**（见上面的铁律）。
  // 本文件里合法的调用点只有两处：音量条 input/change、静音按钮 click。
  var audioPrefTimer = 0
  function writeAudioPref() {
    if (!media) return
    var vol = Number(media.volume)
    if (!isFinite(vol) || vol < 0 || vol > 1) return
    writeJSON(LS.audio, { muted: !!media.muted, volume: vol })
  }
  // 拖音量条时 input 事件每帧都来，节流一下再落盘（change 那一发是即时写）。
  function writeAudioPrefSoon() {
    if (audioPrefTimer) return
    audioPrefTimer = setTimeout(function () {
      audioPrefTimer = 0
      writeAudioPref()
    }, 250)
  }

  // ─────────────────── 跨作品整页跳转的「落地自动播」意图 ───────────────────
  //
  // 同剧切集**不整页跳**（见 switchEpisode）：整页跳会丢掉用户手势，浏览器随即禁掉
  // 有声 autoplay，表现成「点了下一集不播 / 静音状态跨集丢失」。
  // 但跨作品（侧栏推荐的播放按钮）仍然是整页跳，只能靠一次性标记把「用户点了播放」
  // 这个意图带到落地页 —— 读到后**立即 removeItem**，不然它会一直留着，让用户之后
  // 从任意入口进播放页都莫名其妙自动播。
  var AUTOPLAY_INTENT_KEY = '9pm:play-intent'
  function markAutoplayIntent() {
    try { sessionStorage.setItem(AUTOPLAY_INTENT_KEY, '1') } catch (e) {}
  }
  function consumeAutoplayIntent() {
    try {
      if (sessionStorage.getItem(AUTOPLAY_INTENT_KEY) !== '1') return false
      sessionStorage.removeItem(AUTOPLAY_INTENT_KEY)
      return true
    } catch (e) { return false }
  }
  var pendingAutoplay = consumeAutoplayIntent()
  function toast(msg) {
    if (window.DramaAuth && window.DramaAuth.toast) window.DramaAuth.toast(msg)
  }
  // ⚠️ 2026-09-01 起 _USER_TOKEN_ 已是 **HttpOnly**，JS 读不到 —— 再按老写法探 token
  //    cookie 会**恒返回 false**，让本页所有需登录的动作（评论、收藏）在已登录时也弹登录框。
  //    登录态一律读**不含凭据**的 _USER_LOGGED_ 标记（服务端 SetWebTokenCookie 与 token
  //    同生共死地下发），与 modules/utils.is_logged / cyber-shell.js / drama-shell.js 同口径。
  //    优先复用 modules/nine-auth 的 hasToken（它内部走 utils.is_logged，全站唯一口径）；
  //    该模块由本文件另一条 require 异步加载，未就绪时回落到同口径的 cookie 正则。
  function hasToken() {
    try {
      if (window.NineAuth && window.NineAuth.hasToken) return !!window.NineAuth.hasToken()
    } catch (e) {}
    return /(?:^|;\s*)_USER_LOGGED_=1/.test(document.cookie)
  }
  function ensureLogin() {
    if (hasToken()) return true
    if (window.DramaAuth && window.DramaAuth.open) window.DramaAuth.open()
    toast('请先登录后操作')
    return false
  }
  // apiPost 统一的 JSON POST/DELETE。优先复用 modules/nine-auth 的 apiFetch（它带 401 钩子
  // 与业务信封判定）；那个模块由本文件另一条 require 异步加载，未就绪时回落到裸 fetch。
  // ⚠️ 业务信封：HTTP 恒 200，`status===1` 才算成功（pkg/response）。回落分支必须自己判，
  //    只看 res.ok 会把「作品不存在」当成功。
  // opts 透传给 apiFetch，目前只用到 `silentAuth`（401 不弹登录框）——
  // 旁路上报必须带上它，理由见 reportWatch 上方的方框注释。
  function apiSend(url, method, body, opts) {
    if (window.NineAuth && window.NineAuth.apiFetch) {
      var cfg = { method: method, body: body }
      if (opts && opts.silentAuth) cfg.silentAuth = true
      return window.NineAuth.apiFetch(url, cfg)
    }
    var init = { method: method, credentials: 'same-origin' }
    if (body !== undefined && body !== null) {
      init.headers = { 'Content-Type': 'application/json' }
      init.body = JSON.stringify(body)
    }
    var httpStatus = 0
    return fetch(url, init)
      .then(function (r) { httpStatus = r.status; return r.json().catch(function () { return null }) })
      .then(function (j) {
        if (j && j.status === 1) return j.data || {}
        // 回落分支也必须把「需登录」单独分类（口径与 nine-auth.needLogin 对齐）：
        // 调用方靠 kind==='auth' 决定「认栽不重试」，混进 biz 会让失效会话被当成
        // 可重试的业务失败，每个进度 tick 重发一次 401。
        if (httpStatus === 401 || httpStatus === 403 ||
            (j && (j.code === 403 || j.code === 110 || j.code === 10001))) {
          // 弹框与提示也要跟 apiFetch 一致：调用方（如追更）见到 kind==='auth' 就不再
          // 自己 toast（默认由底层负责提示），这里不补就成了「点了完全没反应」。
          // silentAuth 的旁路上报除外 —— 那正是本次修复要静默掉的那条路。
          if (!(opts && opts.silentAuth)) {
            if (window.DramaAuth && window.DramaAuth.open) window.DramaAuth.open()
            toast((j && j.msg) || '登录已过期，请重新登录')
          }
          throw { kind: 'auth', msg: (j && j.msg) || 'unauthorized' }
        }
        throw { kind: 'biz', msg: (j && j.msg) || '操作失败' }
      })
  }

  // ─────────────────── 观看上报（服务端观看记录 + 追更水印）───────────────────
  //
  // 一个端点两件事：写 sq_user_history.last_ep + 推进 sq_video_subscribe 的 seen_ep/known_ep
  // （见 internal/handler/api/user_history.go）。未订阅的作品服务端会自动跳过第二件。
  //
  // ⚠️ 去重守卫按**集号**，不是「本页只发一次」的布尔量。
  //    这是为「同剧切集就地换源、不整页跳」准备的（播放器改造另一条线）：那之后一次页面
  //    加载会经历第 1、2、3… 集，用布尔量会让第 2 集起再也不上报。按集号则天然可重入。
  //
  // ╔══ 【为什么这条必须 silentAuth，别顺手改回「401 就弹登录框」】════════════════════╗
  // ║ 这是**用户没点过任何东西**的旁路上报，不是用户主动动作。会话在服务端失效            ║
  // ║（Redis 会话键过期/被逐出/重启，而 _USER_LOGGED_ cookie 还在，JS 侧 hasToken()      ║
  // ║ 仍判为登录态）时，它会 401；走默认的 401 钩子就等于：用户只是在看剧、切了一集，     ║
  // ║ 登录弹窗自己糊到脸上。运营实测报的「切换分集时误弹登录弹窗」就是这条 ——            ║
  // ║ 守卫按集号，每切一集就是一次新上报、一次新弹窗。                                  ║
  // ║                                                                                ║
  // ║ 更糟的是旧代码在 catch 里无条件把守卫放开重试：进度定时器 1 秒一次，                ║
  // ║ 于是**每秒**一发 401、每秒弹一次框，页面彻底没法用。                              ║
  // ║ 所以 401 这一类要「认栽」：置 authDead latch 停掉本次页面加载后续所有上报           ║
  // ║（会话已经死了，换一集照样死，重试没有任何意义），只有网络类失败才放开重试。          ║
  // ║                                                                                ║
  // ║ ⚠️ 别因此以为「登录框失效了」：真正需要登录的四个动作（点赞/收藏/评论/追更）        ║
  // ║    各自有 ensureLogin 守卫 + 各自请求的 401 钩子（都**不带** silentAuth），        ║
  // ║    照常弹框。silentAuth 只加在旁路上报上，一条都不能多。                           ║
  // ╚════════════════════════════════════════════════════════════════════════════════╝
  var watchReported = {}
  var watchAuthDead = false
  function reportWatch(ep) {
    ep = parseInt(ep, 10) || 0
    if (!data.id || ep < 1) return
    if (watchAuthDead) return
    if (watchReported[ep]) return
    // 未登录只写本地 `9pm:history`（saveHistory 已在做），不发请求 —— 发了必然 401。
    if (!hasToken()) return
    watchReported[ep] = true
    apiSend('/api/videos/' + encodeURIComponent(String(data.id)) + '/watch', 'POST', { ep: ep }, { silentAuth: true })
      .catch(function (err) {
        // 会话已失效：不放开守卫、并停掉后续所有集的上报（理由见上方方框）。
        if (err && err.kind === 'auth') { watchAuthDead = true; return }
        // 其余失败（断网 / 服务端抖动）放开守卫，下一次跨阈值时再试一次。
        watchReported[ep] = false
      })
  }
  // 用户在本页通过登录弹窗重新登录后，会话又活了 —— 解开 latch 并清空去重表，
  // 让当前这一集在下一个进度 tick（1 秒）重新补报，否则这一集的观看记录会整段丢掉。
  document.addEventListener('nine:login', function () {
    watchAuthDead = false
    watchReported = {}
  })

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0
    var s = Math.floor(sec % 60)
    var m = Math.floor(sec / 60) % 60
    var h = Math.floor(sec / 3600)
    var mm = h > 0 && m < 10 ? '0' + m : String(m)
    var ss = s < 10 ? '0' + s : String(s)
    return h > 0 ? h + ':' + mm + ':' + ss : mm + ':' + ss
  }

  // 交互服务（收藏/评论/点赞）按需加载，不拖首屏。
  var interact = { content: null, pending: null }
  function loadInteract(done) {
    if (interact.content) { if (done) done(interact.content); return }
    if (interact.pending) { if (done) interact.pending.push(done); return }
    interact.pending = done ? [done] : []
    requirejs(['services/content', 'modules/feedback'], function (content, feedback) {
      interact.content = content
      // ⚠️ 不接这个钩子，401 时 utils.checkLogin 会去找老站的 #login_modal，
      //    jQuery 空集静默无操作 → 表象是「点收藏毫无反应」。
      if (feedback) {
        feedback.requireLogin = function () {
          if (window.DramaAuth && window.DramaAuth.open) window.DramaAuth.open()
        }
      }
      var queue = interact.pending || []
      interact.pending = null
      queue.forEach(function (fn) { if (fn) fn(content) })
    })
  }

  // ───────────────────────────── 播放器 ─────────────────────────────

  var shell = $('ninePlayerShell')
  var host = $('ninePlayer')
  var errorBox = $('ninePlayerError')
  var instance = null
  var media = null
  var dramaTracker = null
  var homeRecTracker = null
  var dramaSwitchBehavior = ''
  var dramaPreviousEpisode = 1
  function dramaContext(n, src) {
    if (!data.epSelectable || !data.tracking) return null
    var ep = epAt(n) || {}
    return Object.assign({}, data.tracking, {
      episode: n,
      video_id: String((src && src.videoId) || ep.videoId || (data.current && data.current.videoId) || data.id),
      media_id: String((src && src.mediaId) || ep.mediaId || ''),
    })
  }
  function interactionContext() {
    return { episode: curEp(), recommend_trace_id: (data.tracking && data.tracking.recommend_trace_id) || '' }
  }
  var speedIdx = 0
  var progressTimer = 0
  var playReported = false

  var HEVC_OFF_KEY = 'nine_hevc_off'
  function hevcDisabled() {
    try { return sessionStorage.getItem(HEVC_OFF_KEY) === '1' } catch (e) { return false }
  }
  function disableHevc() {
    try { sessionStorage.setItem(HEVC_OFF_KEY, '1') } catch (e) {}
  }
  function pickSrc(src) {
    var h264 = (src && src.src) || ''
    var h265 = (src && src.srcHevc) || ''
    var ok = false
    try { ok = !!(hevc && hevc.isHevcSupported()) } catch (e) { ok = false }
    return { h264: h264, hevc: h265, useHevc: !!(ok && h265 && !hevcDisabled()) }
  }

  function showError(show, message) {
    if (!errorBox) return
    errorBox.hidden = !show
    var text = errorBox.querySelector('span')
    if (show && text && message) text.textContent = message
  }

  function mediaOf() {
    if (instance && instance.media) return instance.media
    if (instance && instance.video) return instance.video
    return host ? host.querySelector('video') : null
  }

  // H265 播放失败自动回落 h264（一次性，回落后本会话不再尝试）。
  //
  // ⚠️ hevcFallbackSrc 与 hook 都提到模块级：就地切集时每一集都要重新算一次回落源，
  //    而监听器**只能挂一次**（instance 不重建），挂重了 = 每换一集多一份回调。
  var hevcFallbackSrc = ''
  function hookHevcFallback() {
    if (!instance || instance.__nineHevcHook) return
    instance.__nineHevcHook = true
    var handledFatal = false
    var toH264 = function () {
      if (handledFatal) return
      handledFatal = true
      Promise.resolve().then(function () { handledFatal = false })
      if (!hevcFallbackSrc) { if (playbackSession) playbackSession.fatal(); return }
      var next = hevcFallbackSrc
      hevcFallbackSrc = ''
      disableHevc()
      showError(false)
      interludeView.reset()
      try { instance.src = next } catch (e) {}
    }
    try {
      instance.on('HLS_ERROR', function (info) { if (info && info.errorFatal) toH264() })
      instance.on('error', toH264)
    } catch (e) {}
  }

  // ╔══ 起播（requestPlay）与它的三道兜底 —— 「H5 滑动切换后不自动播放」的修复现场 ══╗
  // ║ 改这一块之前先读完。兄弟项目 dx150 在真机上把这个故障拆成了两个**互相独立**的根因 ║
  // ║（hg-play.js 的 switchPlayerTo / onPlayRejected 有完整实测记录），dx162 两条都中招： ║
  // ║                                                                                  ║
  // ║ 根因一「手势没了」：滑动在 Chromium 规范里**不产生 user activation**（它被判成      ║
  // ║   scroll gesture），换源后那一枪 play() 被自动播放策略以 NotAllowedError 拒掉；     ║
  // ║   WebKit 那边手势 token 也活不过一次网络往返。而完播自动连播时媒体会话仍在延续、    ║
  // ║   内核放行 —— 这正好解释「自动连播正常，只有手动滑动不播」。                       ║
  // ║   → 对策两条：unlockPlayback()（手势同步栈内先解锁元素）                           ║
  // ║     每次实际切集重新 POST 取址，异步起播保留手势解锁与静音兜底。                 ║
  // ║                                                                                  ║
  // ║ 根因二「play 被打断」：换源必然把在途的 play() 打成 AbortError —— xgplayer 的       ║
  // ║   src setter 在原生分支会调 media.load()，hls.js 的 destroy→detachMedia 也会       ║
  // ║   `removeAttribute('src') + load()`。dx150 实测现场是 readyState=0：canplay /       ║
  // ║   loadeddata 一次都没来，只挂事件的补播等于原地打转，视频永远停在首帧。            ║
  // ║   → 对策：armPlayKick()，**不依赖任何媒体事件**的定时补枪。                        ║
  // ║   ⚠️ AbortError 与 NotAllowedError 的处置**完全相反**，绝不能一律降级静音：         ║
  // ║     前者跟声音授权毫无关系，静音重播只是平白把声音关掉（「画面动了没声」的来源）。 ║
  // ╚══════════════════════════════════════════════════════════════════════════════════╝
  //
  // 【playSeq / userPaused：让所有在途补枪能被一句话作废】
  // 补枪是定时器驱动的：用户中途暂停、又滑了一次、又切了一集，旧的那批必须立刻停手，
  // 否则下一拍会把用户刚暂停的视频强行播回去（dx150 Bug 44709 同源）。
  // 每发起一次起播请求就 playSeq++，补枪闭包只认自己那一代。
  var playSeq = 0
  var userPaused = false
  var kickTimer = 0
  var KICK_INTERVAL_MS = 400
  var KICK_MAX_TRIES = 8 // 400ms × 8 ≈ 3.2s，够覆盖「清单 + 首片」的一次慢加载
  function stopKick() {
    if (kickTimer) { clearInterval(kickTimer); kickTimer = 0 }
  }
  // cancelPendingPlay 作废一切在途起播。只在**用户主动暂停**时调。
  function cancelPendingPlay() {
    userPaused = true
    playSeq++
    stopKick()
  }

  // requestPlay 统一的「开始播放」入口。
  //
  // ⚠️ play() 返回的 promise **必须接住**：被拒时它是 rejected promise，
  //    不接 = 控制台一条 AbortError/NotAllowedError + 画面一动不动，没有任何降级。
  // opts.failureMessage：真被自动播放策略拒绝、且不允许降级时的提示文案。
  // opts.fallbackMuted：允许降级成**静音**播放。只给「用户没直接按播放键」的场景开
  //    （滑动换集/换片、自动连播、整页跳落地）；点击类入口不开，那些本来就带手势，
  //    真被拒属于异常，该让用户看见提示而不是莫名其妙静音。
  var playbackSession = null
  var activePlaybackKey = ''
  function requestPlay(opts) {
    opts = opts || {}
    if (playbackSession && !opts.fromPlayback) {
      playbackSession.setPlayIntent(true)
      // 保留旧画面等待新地址时，只更新意图，不起播旧源或重复取址。
      if (playbackSession.isLoading()) return
      if (playbackSession.needsRefresh()) {
        playbackSession.reload({ play: true, position: media ? media.currentTime : 0, preserveCurrent: true })
        return
      }
    }
    if (!media) return
    playSeq++
    userPaused = false
    var seq = playSeq
    var p
    try { p = media.play() } catch (e) { p = null }
    if (!p || !p.then) {
      onPlayState()
      return
    }
    p.then(function () {
      if (seq === playSeq) stopKick()
      onPlayState()
    }, function (err) {
      onPlayRejected(seq, err, opts)
    })
  }

  // onPlayRejected 按**错误类型**分流，这是本次修复的关键判据（见上面的根因二）。
  function onPlayRejected(seq, err, opts) {
    if (seq !== playSeq || userPaused) return // 已被更新的一次起播 / 用户暂停作废
    if (err && err.name === 'AbortError') {
      // 换源途中的必然现象，跟声音授权无关：只补枪，不提示、更不降级静音。
      armPlayKick(seq)
      return
    }
    // 换源瞬间上一发 play 可能先以别的错误结束，而播放器随后已成功续播。
    // 延迟读取最终 paused 状态，只有确实仍暂停时才处置，避免「正在播放却提示被拦截」。
    setTimeout(function () {
      if (seq !== playSeq || userPaused) return
      onPlayState()
      if (!media || !media.paused) return
      if (opts.fallbackMuted) { fallbackMutedPlay(seq); return }
      toast(opts.failureMessage || '浏览器拦截了自动播放，请点击画面开始')
    }, 160)
  }

  // armPlayKick 不依赖任何媒体事件的起播补枪。
  //
  // 【为什么不能只挂 canplay/loadeddata】那正是故障现场缺的东西：dx150 实测到的形态是
  // readyState=0，两个事件一次都没来，事件驱动的补播等于原地打转。这里用定时器兜底。
  // 【为什么能安全重试】三道自我作废的闸，任何一条不满足立刻停手，不会跟用户的下一次
  // 滑动、也不会跟暂停意图打架：代次过期 / 用户主动暂停 / 媒体元素没了。
  function armPlayKick(seq) {
    stopKick()
    var tries = 0
    kickTimer = setInterval(function () {
      tries++
      if (tries > KICK_MAX_TRIES || seq !== playSeq || userPaused || !media || (playbackSession && !playbackSession.canPlay())) { stopKick(); return }
      // 【别拿 !media.paused 当「已起播」就收工】paused 只反映「有没有人请求播放」：
      // play() 一被调用就立刻置假，而它的 promise 完全可能在下一拍被换源打成 AbortError。
      // 真正的起播信号只有 playing 事件（bindMedia 里 stopKick）。这里只在确实暂停时补枪。
      if (!media.paused) return
      try {
        var p = media.play()
        if (p && p.catch) p.catch(function () {})
      } catch (e) {}
    }, KICK_INTERVAL_MS)
  }

  // ─────────────────── 策略降级静音（fallbackMutedPlay）───────────────────
  //
  // 【为什么必须有】跨作品整页跳落地那条路（switchSwipeWork 缺少候选元数据 → location.href，
  // 以及 bindMedia 里消费 pendingAutoplay）**根本没有用户手势**，浏览器必然拒绝有声自动播。
  // 原来这里只弹一句 toast 就完事，用户对着静止的首帧 —— 正是本次反馈的现象。
  // 静音播 ≫ 不播：这是抖音式 H5 的通行口径，用户点一下画面即可恢复声音（armMuteRescue）。
  //
  // 【与 readAudioPref 那条铁律的关系：不矛盾，而且正是它要求的】
  // 铁律禁的是「把策略逼出来的降级静音**写进 localStorage 偏好**」。这里一个字都不写：
  // 只动 media.muted 与 UI（syncVolume 本身也只画 UI）。dx150 的 fallbackMutedPlay 用
  // 一整段血泪注释强调同一件事 —— 一旦记进去，用户刷新、换片、换标签页、换到 PC 端都
  // 恢复不了声音，只能自己去清 localStorage，而且全程没有任何报错信号。
  //
  // 【mutedByPolicy 还要挡住第二条泄漏路径】captureAudioState / restoreAudioState 会把
  // 当前音频状态搬到下一集。降级静音若被它捕获，就会一集一集黏着走，后果跟写进偏好一样糟。
  // 所以 captureAudioState 见到这个标志时回落到用户偏好，见那里的注释。
  var mutedByPolicy = false
  function fallbackMutedPlay(seq) {
    if (!media) return
    if (playbackSession && !playbackSession.canPlay()) return
    try {
      media.muted = true
      var p = media.play()
      if (p && p.catch) p.catch(function () {})
    } catch (e) { return }
    mutedByPolicy = true
    syncVolume()
    armPlayKick(seq)
    // 不用全站 toast：H5 沉浸式下它会被播放器整块盖住（见 swipeHint 的注释）。
    swipeHint('已静音播放，点一下开启声音')
  }
  // restorePolicyMute 把策略降级静音还原成用户偏好。
  // 返回 true 表示「这一下点击已经被用来开声音，调用方别再当成暂停」。
  //
  // 【为什么恢复入口放在 togglePlay 里，而不是挂一个 document 级的手势监听】
  // 挂 document 监听看着更省事，但那一下点击会**同时**被画面点击暂停接住 ——
  // 用户想开声音，结果声音开了、视频也停了。抖音那套「静音起播 → 点一下开声」的语义是：
  // 降级静音期间，第一下点击**只**用来开声音。
  // 滑动换集/换片那条路不需要它：restoreAudioState 每次换源都会按用户偏好重试有声，
  // 而滑动本身带手势（unlockPlayback 已解锁元素），正常都能成功。
  // ⚠️ 还的是**用户偏好里的 muted**，不是无条件开声：用户自己静音过就该继续静音，
  //    这种情况下也不吞掉这次点击（返回 false，让它照常当暂停用）。
  function restorePolicyMute() {
    if (!mutedByPolicy || !media) return false
    mutedByPolicy = false
    var pref = readAudioPref()
    if (pref && pref.muted) return false
    try {
      media.muted = false
      if (!(media.volume > 0)) media.volume = pref ? pref.volume : 1
    } catch (e) { return false }
    syncVolume()
    return true
  }

  // unlockPlayback 在**用户手势的同步调用栈内**对当前 <video> 打一枪 play()，
  // 把这个元素的「有声播放授权」拿到手 —— 浏览器的自动播放授权是**按媒体元素**记的，
  // 只要在手势栈里 play() 过一次，之后再 play() 就不必重新过自动播放策略。
  //
  // 【为什么非有不可】switchEpisode 每次都要等待新的 POST 取址接口，
  // play() 就落在网络回调里 —— Chromium 下滑动压根不产生 user activation，
  // WebKit 下手势 token 也活不过一次网络往返，于是有声播放被拒、画面停在首帧。
  // dx150 的 unlockUnmutedPlayback 是同一手法。
  //
  // 【正在播时绝不补 pause】dx150 那边解锁后紧接着要搬 DOM，所以 play→pause 成对打；
  // 我们不搬 DOM，正在播的视频**不能 pause** —— pause() 会把随后换源那一枪 play() 打成
  // AbortError（"The play() request was interrupted by a call to pause()"），xgplayer 的
  // 状态机再照着这个暂停态补一次 pause，正片就停在 t=0。dx150 于 2026-08-31 删掉
  // switchPlayerTo 里的 xg.pause() 修的正是这个，别再引进来。
  // 原本就暂停的才补 pause 还原，免得旧集在换源前突然出声。
  //
  // 【这一枪的 promise 必须静默吞掉】它注定会被随后的换源 media.load() 打成 AbortError。
  // 旧代码这里直接调 requestPlay()，于是这条**必然**的 AbortError 走进了 toast 分支，
  // 用户在真正的换源播放还在路上时先吃一记「浏览器拦截了自动播放，请点击画面开始」
  // 误报 —— 反馈里那句 toast 就是这么来的。也正因为它走 requestPlay，playSeq 会被它
  // 抢走一代，把随后真正那次起播的补枪判成过期；这里改成裸 play()、不动 playSeq。
  function unlockPlayback() {
    if (!media) return
    // 暂停后的旧凭据不能靠解锁手势重新起播，交给本次 POST 与静音兜底。
    if (media.paused && playbackSession && playbackSession.needsRefresh()) return
    var wasPaused = media.paused
    var p
    try { p = media.play() } catch (e) { p = null }
    if (p && p.catch) p.catch(function () {})
    if (wasPaused) { try { media.pause() } catch (e) {} }
  }

  function captureAudioState() {
    if (!media) return null
    // ⚠️ 策略降级静音（fallbackMutedPlay）不是用户意图，绝不能被带到下一集：
    //    这里回落到用户偏好，与 readAudioPref 上面那条铁律同一口径 —— 那条护的是
    //    localStorage，这条护的是**跨集的运行时状态**。漏任意一条，用户被降级过一次
    //    就会一路静音看下去，而且全程没有任何报错信号。
    if (mutedByPolicy) {
      var pref = readAudioPref()
      return { muted: !!(pref && pref.muted), volume: pref ? pref.volume : media.volume }
    }
    return { muted: !!media.muted, volume: media.volume }
  }

  function restoreAudioState(state) {
    if (!media || !state) return
    // 新的一集要**先试有声**：上一集的策略降级静音到此为止，被拒时 fallbackMutedPlay
    // 会重新置位。不清这个标志，第二集起 captureAudioState 会一直走偏好回落分支。
    mutedByPolicy = false
    media.muted = !!state.muted
    if (typeof state.volume === 'number' && isFinite(state.volume)) {
      media.volume = Math.max(0, Math.min(1, state.volume))
    }
    syncVolume()
  }

  function mountPlayer() {
    if (!host || !data.current) return
    var pick = pickSrc(data.current)
    hevcFallbackSrc = pick.useHevc && pick.h264 ? pick.h264 : ''
    instance = player.create_player({
      el: host,
      url: pick.useHevc ? pick.hevc : pick.h264,
      playApi: '',
      playKey: '',
      playIv: '',
      cdnHeader: playback.cdnHeader(data.current.cdn),
      managedPlayback: true,
      // 播放器**不挂静态封面**，开播前直接露片源首帧（口径对齐 dx150 hg-play.js 的 `poster: ''`）。
      //
      // ⚠️ 2026-09-17 由 `poster: data.poster, posterDirect: true` 改成这样：
      // 当时 data.poster 是同域明文直出的 /media/posters/video/{id}（可以直接当 img.src），
      // 那条自建代理路由已整体下线。现在 data.poster 是**加密图**，必须解密才能看 ——
      // 而 create_player 的解密分支（config.poster && !config.posterDirect）在 dx162 这版
      // plugins/player.js 里会先被 `{...base_config, ...config}` 用密文串覆盖掉 poster，
      // 解密回填前会闪一帧乱码。封面本来只在开播前的零点几秒可见（hideCanplay:true），
      // 不值得为它去动全站共用的播放器插件，索性不挂。
      // 加密封面仍有用武之地：见下方 H5 详情抽屉的 .nine-play-sheet-cover。
      poster: '',
      autoplay: false,
      muted: false,
      autoplayMuted: false,
      loop: false,
      key: data.id + '-' + data.startEp,
      // controls:false —— 控件用原型那套 DOM，不用 xgplayer 自带皮肤。
      controls: false,
      miniprogress: false,
      mini_progress: false,
      ignores: ['start', 'replay'],
      hlsOpts: {
        startFragPrefetch: true,
        capLevelToPlayerSize: true,
        maxBufferLength: 24,
        maxMaxBufferLength: 48,
      },
    })
    hookHevcFallback()
    bindMedia()
  }

  // ⚠️ 这里曾经有 applyDecryptedPoster / yieldToFirstFrame 两个函数（2026-09-18 移除）。
  //
  // 它们的做法是：加载期先贴解密后的封面垫场，等片源解码出画面再撤掉让位给首帧。
  // 问题出在**撤掉的那一刻**——首帧是黑场的片子（实测样本 1796 亮度 0）会从「有画面」
  // 突然变成纯黑，运营反馈这个跳变比一直黑更像故障。加了亮度判断做兜底后，
  // 又变成「有的片子留封面、有的片子不留」，行为不一致同样难解释。
  //
  // 故按运营要求整体去掉，回到 poster:'' 的口径：开播前一律只露片源首帧。
  // 代价是 HLS 拉 m3u8 + 首个分片的那几秒（实测约 6 秒）是纯黑，这是已知且接受的。
  // 要再做封面垫场，必须先解决「撤下瞬间不跳变」——例如淡出过渡，或干脆不撤。

  // ── GA4 播放事件：沿用现有 gtag，与自有 SDK 分开结算。
  // UI 会先于异步取源切集，事件身份只在实际换源后更新，避免把旧媒体记到新集。
  var gaPlayback = null
  function gaPositiveDuration(value) {
    value = Number(value)
    return isFinite(value) && value > 0 ? value : 0
  }

  function gaSetSource(n) {
    var work = String(data.id || '')
    var episode = Number(n) || 1
    if (!work) return
    if (gaPlayback && gaPlayback.work === work && gaPlayback.episode === episode) {
      gaPlayback.metadataReady = false
      return
    }
    var previous = gaPlayback
    var total = Number(data.tracking && data.tracking.total_episode) || eps.length
    gaPlayback = {
      work: work,
      episode: episode,
      title: (data.title || '') + (total > 1 ? ' 第' + episode + '集' : ''),
      // HLS 换源可能暂留旧时长，必须等当前源元数据，不能用服务器估计值冒充实测。
      metadataReady: false,
      pendingStart: false,
      sent: {},
    }
    if (previous && typeof window.gtag === 'function') {
      try { window.gtag('event', 'episode_change', { video_id: work, episode: episode }) } catch (e) {}
    }
  }

  function gaSendOnce(media, name) {
    if (!gaPlayback || gaPlayback.sent[name]) return
    if (name === 'video_start') gaPlayback.pendingStart = true
    if (!gaPlayback.metadataReady || media.readyState < 1) return
    if (typeof window.gtag !== 'function') return
    var duration = gaPositiveDuration(media.duration)
    if (!duration) return
    if (name === 'video_start') gaPlayback.pendingStart = false
    gaPlayback.sent[name] = true
    try {
      window.gtag('event', name, {
        video_id: gaPlayback.work + '-' + gaPlayback.episode,
        series_id: gaPlayback.work,
        episode_number: gaPlayback.episode,
        video_title: gaPlayback.title,
        video_duration: Math.round(duration),
      })
    } catch (e) {}
  }

  function bindGA(media) {
    if (!gaPlayback) {
      gaSetSource(curEp())
      if (gaPlayback) gaPlayback.metadataReady = media.readyState >= 1
    }
    if (media.__nineGABound) return
    media.__nineGABound = true
    media.addEventListener('play', function () { gaSendOnce(media, 'video_start') })
    function flushStart() {
      if (gaPlayback && gaPlayback.pendingStart) gaSendOnce(media, 'video_start')
    }
    function clearMetadata() {
      if (gaPlayback) gaPlayback.metadataReady = false
    }
    media.addEventListener('loadstart', clearMetadata)
    media.addEventListener('emptied', clearMetadata)
    media.addEventListener('loadedmetadata', function () {
      if (gaPlayback && media.readyState >= 1) gaPlayback.metadataReady = true
      flushStart()
    })
    media.addEventListener('durationchange', flushStart)
    media.addEventListener('playing', flushStart)
    media.addEventListener('timeupdate', function () {
      var duration = gaPositiveDuration(media.duration)
      if (!duration) return
      var pct = media.currentTime / duration
      if (media.currentTime >= 30) gaSendOnce(media, 'video_30_seconds')
      if (pct >= 0.5) gaSendOnce(media, 'video_progress_50')
      if (pct >= 0.9) gaSendOnce(media, 'video_progress_90')
    })
    // 必须先于 onEnded 注册，自动连播换身份前先结算旧集完播。
    media.addEventListener('ended', function () { gaSendOnce(media, 'video_complete') })
  }

  // bindMedia **一次页面加载只跑一次**。
  // 就地切集走的是 `instance.src = url`，xgplayer 的 src setter 在 MSE(hls.js) 下只发
  // URL_CHANGE 让 HlsJsPlugin 重建 hls，**不会重建 <video> 元素**，所以这里挂的监听器
  // 天然跨集有效。再调一次 = 每一集都多挂一份，timeupdate 会成倍触发。
  function bindMedia() {
    media = mediaOf()
    if (!media) {
      // xgplayer 的 <video> 可能在下一帧才插入。
      setTimeout(function () { if (!media) bindMedia() }, 120)
      return
    }
    media.preload = 'auto'
    // 先绑定埋点和观看活动，媒体完播报告仍按原来的 ended 链路结算。
    if (!dramaTracker && window.NineDramaTracking) {
      dramaTracker = window.NineDramaTracking.create({ media: media, context: function () { return dramaContext(curEp(), data.current) } })
    }
    // 首页推荐统计独立于旧累计及第三方SDK，身份只在实际换源时更新。
    if (typeof homeRecTracker !== 'undefined' && !homeRecTracker && typeof homeRec !== 'undefined' && homeRec && typeof homeRec.create === 'function') homeRecTracker = homeRec.create({ media: media, context: { video_id: data.id, episode_id: (data.current && data.current.n) || curEp() } })
    bindGA(media)
    interludeView.bind(media)
    media.addEventListener('loadedmetadata', onMediaReady)
    // 横竖屏判定：resize 在码流中途换分辨率（HLS 切档）时也会触发，一并重判。
    media.addEventListener('loadedmetadata', syncAspect)
    media.addEventListener('resize', syncAspect)
    syncAspect() // 元数据可能在挂监听之前就已到达
    media.addEventListener('durationchange', syncDuration)
    media.addEventListener('timeupdate', syncProgress)
    media.addEventListener('play', onPlayState)
    // playing 是**唯一**可信的「已经真的播起来了」信号（paused 不是，见 armPlayKick），
    // 所以起播补枪只在这里收工。
    media.addEventListener('playing', function () { showError(false); stopKick(); onPlayState(); reportPlay() })
    media.addEventListener('pause', onPlayState)
    // ⚠️ volumechange → syncVolume 只画 UI。这里收得到「策略降级静音」那一发事件，
    //    往 localStorage 写一个字都会把用户永久静音（见 readAudioPref 的铁律）。
    media.addEventListener('volumechange', syncVolume)
    media.addEventListener('error', function () { showError(true, '视频加载失败，请点击重新加载。') })
    media.addEventListener('ended', onEnded)
    // 音量/静音偏好只在这里贴**一次**：<video> 元素跨集复用，volume/muted 是元素属性，
    // 换源不会把它们清掉，所以切集后不需要（也不应该）再贴一次 ——
    // 再贴会把「策略降级静音」这个临时态覆盖成偏好里的有声，当场把刚播起来的视频弄哑。
    applyAudioPref()
    syncDuration()
    syncVolume()
    onPlayState()
    startProgressTimer()
    // 跨作品整页跳过来的（侧栏推荐播放按钮、滑动换片缺少候选元数据的降级路径）：
    // 把丢在上一页的「用户想播」意图补上。
    // ⚠️ 这条路**没有任何用户手势**（页面刚加载完），有声必被自动播放策略拒绝，
    //    所以必须开 fallbackMuted —— 否则用户对着静止的首帧，这正是
    //    「滑到下一部之后不播」最直观的那个现象。
    if (pendingAutoplay) {
      pendingAutoplay = false
      requestPlay({ failureMessage: '浏览器拦截了自动播放，请点击画面开始', fallbackMuted: true })
    }
  }

  // applyAudioPref 把 localStorage 里的音量/静音偏好贴到播放器上。没存过就什么都不做
  // （保持 create_player 的默认 volume=1 / muted=false，即老行为）。
  function applyAudioPref() {
    var pref = readAudioPref()
    if (!pref || !media) return
    try {
      media.volume = pref.volume
      media.muted = pref.muted
    } catch (e) {}
    try {
      if (instance) { instance.volume = pref.volume; instance.muted = pref.muted }
    } catch (e) {}
  }

  // onMediaReady 新一集的元数据到位后的收尾：时长文案 + 把倍速贴回去。
  // ⚠️ 倍速这一步是就地切集才需要的：换源相当于 <video> 重新 load，playbackRate 会复位成 1，
  //    而用户设的倍速在页面上（.nine-speed-text）还写着 1.5x —— 不贴回去就是显示与实际不符。
  // syncAspect 按视频真实宽高给播放器挂 .is-landscape（H5 下横屏片 contain、竖屏片 cover，
  // 见 nine-overrides.css）。宽高未知时**保留上一集的判定**：换源到元数据回来之间
  // 若先摘掉类，横屏→横屏切集会先闪一下 cover 再跳回 contain。
  function syncAspect() {
    if (!host || !media) return
    var w = media.videoWidth
    var h = media.videoHeight
    if (!w || !h) return
    host.classList.toggle('is-landscape', w > h)
  }

  function onMediaReady() {
    syncDuration()
    if (media && speedIdx > 0) {
      try { media.playbackRate = SPEEDS[speedIdx] } catch (e) {}
    }
  }

  function reportPlay() {
    if (playReported || !data.id) return
    playReported = true
    loadInteract(function (content) {
      if (content && content.recordVideoPlay) {
        try { content.recordVideoPlay(data.id) } catch (e) {}
      }
    })
  }

  // ─────────────────────── 控件绑定（原型 DOM → 真实播放器）───────────────────────

  var elPlayToggle = $('ninePlayToggle')
  var elBigPlay = $('nineBigPlay')
  var elSeek = $('nineSeek')
  var elTimeNow = $('nineTimeNow')
  var elTimeTotal = $('nineTimeTotal')
  // 只存在于魔改/美女单体 dock；分集频道没有 #nineDockIntro，绝不会覆盖选集状态文案。
  var elDockIntroDuration = document.querySelector('#nineDockIntro > em')
  var elVolume = $('nineVolume')
  var elVolumeValue = $('nineVolumeValue')
  var elMute = $('nineMute')
  var elPip = $('ninePip')
  var elFullscreen = $('nineFullscreen')
  var elAutoplay = $('nineAutoplay')
  var seeking = false

  function playIconHTML(paused) {
    return paused
      ? '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-play" aria-hidden="true"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>'
      : '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-pause" aria-hidden="true"><rect x="14" y="4" width="4" height="16" rx="1"></rect><rect x="6" y="4" width="4" height="16" rx="1"></rect></svg>'
  }

  function volumeIconHTML(muted, volume) {
    if (muted || !(volume > 0)) {
      return '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-volume-x" aria-hidden="true"><path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"></path><line x1="22" x2="16" y1="9" y2="15"></line><line x1="16" x2="22" y1="9" y2="15"></line></svg>'
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-volume2" aria-hidden="true"><path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"></path><path d="M16 9a5 5 0 0 1 0 6"></path><path d="M19.364 18.364a9 9 0 0 0 0-12.728"></path></svg>'
  }

  function onPlayState() {
    var paused = !media || media.paused
    if (shell) shell.classList.toggle('is-playing', !paused)
    if (elPlayToggle) {
      elPlayToggle.innerHTML = playIconHTML(paused)
      elPlayToggle.setAttribute('aria-label', paused ? '播放' : '暂停')
    }
  }

  function togglePlay() {
    if (!media) { if (playbackSession) playbackSession.reload({ play: true, resetRetries: true }); return }
    // 策略降级静音期间，正在播时的第一下点击语义是「开声音」而不是「暂停」
    // （见 restorePolicyMute 的注释）。
    if (!media.paused && restorePolicyMute()) return
    // 用户手势里调 play()，不需要静音降级（真被拒也只会是极端情况，requestPlay 会摆正 UI）。
    if (media.paused) {
      // 暂停态下点播放：这次有真手势，先把降级静音还回去再播，有声不会再被拒。
      restorePolicyMute()
      requestPlay()
      return
    }
    // 用户主动暂停：先作废一切在途起播补枪（armPlayKick 是定时器驱动的），
    // 否则下一拍它会把刚暂停的视频强行播回去。
    cancelPendingPlay()
    if (playbackSession) playbackSession.pause()
    else media.pause()
  }

  function syncDuration() {
    if (!media) return
    if (isFinite(media.duration) && media.duration > 0) {
      if (elTimeTotal) elTimeTotal.textContent = fmtTime(media.duration)
      if (elDockIntroDuration) elDockIntroDuration.textContent = fmtTime(media.duration)
    }
  }

  function syncProgress() {
    if (!media) return
    if (elTimeNow) elTimeNow.textContent = fmtTime(media.currentTime)
    if (seeking || !elSeek) return
    var ratio = media.duration > 0 ? (media.currentTime / media.duration) * 100 : 0
    elSeek.value = String(ratio)
    elSeek.style.setProperty('--progress', ratio.toFixed(2) + '%')
  }

  function syncVolume() {
    if (!media) return
    var muted = media.muted || media.volume === 0
    var pct = Math.round((muted ? 0 : media.volume) * 100)
    if (elVolume) {
      elVolume.value = String(pct)
      elVolume.style.setProperty('--progress', pct + '%')
      elVolume.setAttribute('aria-label', '音量 ' + pct + '%')
    }
    if (elVolumeValue) elVolumeValue.textContent = String(pct)
    if (elMute) {
      elMute.innerHTML = volumeIconHTML(muted, media.volume)
      elMute.setAttribute('aria-pressed', muted ? 'true' : 'false')
      elMute.setAttribute('aria-label', muted ? '取消静音' : '静音')
    }
  }

  if (elPlayToggle) elPlayToggle.addEventListener('click', togglePlay)
  if (elBigPlay) elBigPlay.addEventListener('click', togglePlay)

  // 点画面切播放/暂停。
  //
  // 【为什么必须有】原来只绑了控制条按钮和 .big-play，而 .big-play 是**暂停时才显示**的
  // （nine-play.tpl 内联样式 `.player-shell.is-playing .big-play{display:none}`）。
  // 于是 H5 上的实际体验是：暂停态点画面 → 点到大播放按钮 → 播起来；播起来之后再点画面
  // → 没有任何元素接得住 → 「点播放行、点暂停没反应」。nine.css 的 `.player-stage{cursor:pointer}`
  // 本来就宣告了这块该能点，只是一直没接。
  //
  // 【不重复触发】控制条 `.player-controls` 只铺在底部一条（left/right/bottom + padding），
  // 不盖满画面，所以按钮的 click 不会冒泡成「又点了一次画面」。为保险还是把控件/链接/
  // 按钮/错误框整片排除掉 —— 将来有人把控制条改成铺满整块时也不会当场变成点了没反应。
  //
  // 【与滑动换集不打架】H5 上「上下滑动换集」也绑在这块画面上（见 bindSwipeNav）。
  // 一次竖滑在部分浏览器上仍会补一发 click，不挡住的话表现是「滑一下换集，同时还暂停了」。
  // 只吞滑动松手后浏览器紧接着补发的那一枚合成 click。旧实现用 700ms 时间窗，
  // 用户滑完后马上真实点一下也会落进时间窗，必须再点第二次才能暂停；现在只守同一事件任务。
  var swipeClickPending = false
  var swipeClickTimer = 0
  function armSwipeClickGuard() {
    swipeClickPending = true
    clearTimeout(swipeClickTimer)
    // 某些移动内核会延迟派发 pointerup 生成的 synthetic click，保留一个短窗口接住它。
    // 下一次真实 pointerdown 会主动清除此 guard，因此不会吞掉用户随后新的点击。
    swipeClickTimer = setTimeout(function () { swipeClickPending = false }, 260)
  }
  function clearSwipeClickGuard() {
    swipeClickPending = false
    clearTimeout(swipeClickTimer)
  }
  function takeSwipeClickGuard() {
    if (!swipeClickPending) return false
    swipeClickPending = false
    clearTimeout(swipeClickTimer)
    return true
  }
  // 只探测是否能前进，不调用会消费推荐候选的 crossWorkURL。
  function canAdvanceInterlude() {
    if (nextEpOf(curEp()) || histDepth < histMaxSeq) return true
    var queue = buildSwipeQueue()
    return !!(queue && queue.forward.length)
  }
  var stage = shell ? shell.querySelector('.player-stage') : null
  var interlude = nineInterlude.create({
    screen: $('nineInterlude'), stage: stage,
    current: curEp,
    work: function () { return String(data.id || '') },
    policy: interludePolicy,
    viewed: function () { return interludeView.viewed() },
    continueSwipe: function (dir) { goSwipe(dir, true) },
    prepareGesture: function () { unlockPlayback() },
    canAdvance: canAdvanceInterlude,
    busy: function () { return epSwitching },
    isPlaying: function () { return !!(media && !media.paused) },
    pause: function () { if (media) media.pause() },
    resume: function () { requestPlay({ fallbackMuted: true }) },
  })
  if (stage) {
    stage.addEventListener('click', function (e) {
      if (!media) return
      if (takeSwipeClickGuard()) {
        // 不能只 return：捕获监听器 return 后事件仍会继续传给 xgplayer，它会把刚切集
        // 自动播放的新视频再次暂停，随后用户第一次真点只能把它播起来。
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      var t = e.target
      // 广告内部链接保留SDK原生点击，空白处不切换正片播放状态。
      if (interlude.isOpen()) return
      // ⚠️ `.player-topbar` 自 2026-09-18 起页面上已不存在（剧集标题整条搬到播放器外的
      //    `.play-title-line`，见 layouts/nine-play.tpl）—— 这一项现在恒不命中，留着是
      //    无害的历史选择器。**不要**把 `.play-title-line` 补进来：它压根不在 `.player-stage`
      //    里，这个监听器根本收不到它上面的点击，加进来只是让人误以为它还压在画面上。
      if (t && t.closest && t.closest('a,button,input,label,.player-controls,.player-error,.player-topbar')) return
      // xgplayer 自己也会监听画面 click。捕获阶段接管并截断，避免它与这里各切一次，
      // 最终又回到原状态（H5 上表现为“点暂停没反应”）。
      e.preventDefault()
      e.stopImmediatePropagation()
      togglePlay()
    }, true)
  }
  if (elSeek) {
    elSeek.addEventListener('input', function () {
      seeking = true
      elSeek.style.setProperty('--progress', Number(elSeek.value).toFixed(2) + '%')
    })
    elSeek.addEventListener('change', function () {
      seeking = false
      if (media && media.duration > 0 && playbackSession) {
        playbackSession.reload({ play: !media.paused, position: (Number(elSeek.value) / 100) * media.duration })
      }
    })
  }
  // ⚠️ 下面这两处是**全文件仅有的两个** writeAudioPref 合法调用点：都在用户手势里
  //    （拖音量条 / 点静音按钮）。新增第三个写入点前先回去读 readAudioPref 上面的铁律。
  if (elVolume) {
    elVolume.addEventListener('input', function () {
      if (!media) return
      // 用户亲手拖了音量条：此后的静音/音量一律算用户意图，
      // captureAudioState 不必再走「策略降级静音回落偏好」那条分支。
      mutedByPolicy = false
      var pct = Number(elVolume.value)
      media.muted = pct === 0
      media.volume = pct / 100
      writeAudioPrefSoon() // 拖动中节流落盘（松手时下面的 change 再补一发准确值）
    })
    elVolume.addEventListener('change', writeAudioPref)
  }
  if (elMute) {
    elMute.addEventListener('click', function () {
      if (!media) return
      mutedByPolicy = false // 用户亲手点了静音键：此后算用户意图，同上
      media.muted = !media.muted
      // 从静音拖到 0 再点「取消静音」会出现 muted=false 但 volume=0 的哑巴态，
      // 给一个能听见的音量，否则用户点了没反应还以为坏了。
      if (!media.muted && !(media.volume > 0)) media.volume = 1
      writeAudioPref()
    })
  }
  if (elPip) {
    elPip.addEventListener('click', function () {
      if (!media || !document.pictureInPictureEnabled) { toast('当前浏览器不支持小窗播放'); return }
      if (document.pictureInPictureElement) {
        document.exitPictureInPicture().catch(function () {})
        elPip.setAttribute('aria-pressed', 'false')
      } else {
        media.requestPictureInPicture().then(function () {
          elPip.setAttribute('aria-pressed', 'true')
        }).catch(function () { toast('小窗播放启动失败') })
      }
    })
  }
  if (elFullscreen) {
    elFullscreen.addEventListener('click', function () {
      var target = shell || host
      if (!target) return
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(function () {})
      } else if (target.requestFullscreen) {
        target.requestFullscreen().catch(function () {})
      } else if (media && media.webkitEnterFullscreen) {
        media.webkitEnterFullscreen() // iOS Safari 只支持 <video> 原生全屏
      }
    })
  }

  // 倍速：桌面栏与移动 rail 共两个按钮，共享同一状态。
  Array.prototype.forEach.call(document.querySelectorAll('.nine-speed'), function (btn) {
    btn.addEventListener('click', function () {
      speedIdx = (speedIdx + 1) % SPEEDS.length
      var rate = SPEEDS[speedIdx]
      if (media) media.playbackRate = rate
      Array.prototype.forEach.call(document.querySelectorAll('.nine-speed-text'), function (label) {
        label.textContent = rate + 'x'
      })
      Array.prototype.forEach.call(document.querySelectorAll('.nine-speed'), function (b) {
        b.setAttribute('aria-label', '切换播放速度，当前 ' + rate + ' 倍')
      })
    })
  })

  // 手动重试始终重新 POST，不使用失败地址或旧 SSR 地址。
  var elRetry = $('ninePlayerRetry')
  if (elRetry) elRetry.addEventListener('click', function () {
    interlude.dismiss()
    interludeView.reset()
    showError(false)
    if (playbackSession) playbackSession.reload({ play: true, position: media ? media.currentTime : 0, resetRetries: true, preserveCurrent: true })
  })

  // 自动连播：默认开，落 localStorage（框架文档 §0.2 的 9pm:autoplay）。
  if (elAutoplay) {
    var savedAutoplay = readJSON(LS.autoplay, true)
    elAutoplay.checked = savedAutoplay !== false
    elAutoplay.addEventListener('change', function () { writeJSON(LS.autoplay, elAutoplay.checked) })
  }

  // ─────────────────── 完播上报（首页推荐分的「完播率」数据源）───────────────────
  //
  // 口径：观众看完该作品**任意一集**即算完播 —— 播放进度 ≥90%（时长有效时，见 startProgressTimer）
  // 或触发 ended（见 onEnded）。接口 POST /api/videos/{id}/complete，后端按「观众 + 作品」6h 去重；
  // 前端只做本页内去重，**按作品 id 而不是集号**：
  //   · 同剧换集（switchEpisode）data.id 不变 → 不重复发；
  //   · 跨作品换片（switchSwipeWork）会把 data.id 换成新作品 → 新作品可以再发一次。
  // 与 reportWatch 的区别：这是匿名观众也要采的统计（完播率分母含未登录观众），不看登录态；
  // 也不走 apiSend —— 那条带 401 弹框钩子与业务信封判定，这里失败一律静默、不重试、不放开守卫。
  // keepalive：ended 之后可能紧接着整页跳到下一部（onEnded 的降级分支），普通 fetch 会被导航掐掉。
  var COMPLETE_RATIO = 0.9
  var completeReported = {}
  function reportComplete() {
    try {
      if (!data.id) return
      var key = String(data.id)
      if (completeReported[key]) return
      completeReported[key] = true
      fetch('/api/videos/' + encodeURIComponent(key) + '/complete', {
        method: 'POST',
        body: '{}',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
      }).catch(function () { /* 静默：统计上报失败不打扰播放 */ })
    } catch (e) { /* 同上 */ }
  }

  // onEnded 自动连播：**就地换源**，不整页跳。
  // 整页跳会丢掉用户手势，浏览器随即禁掉有声 autoplay —— 那正是「勾了自动连播、
  // 跳过去了却停在 0:00」这个现象的根因。
  function onEnded() {
    // 必须排在换集 / 换片之前：下面跨作品换片会把 data.id 覆盖成下一部，晚一步就记到别的作品头上。
    reportComplete()
    markWatched(1)
    if (elAutoplay && !elAutoplay.checked) return
    if (interlude.intercept(1, { automatic: true, continue: continueEnded })) return
    continueEnded()
  }

  // 自动连播的原续播路径独立保留，异步频控拒绝或失败也只调用一次。
  function continueEnded() {
    var nx = nextEpOf(curEp())
    if (nx) { switchEpisode(nx, { play: true, trackingBehavior: 'ep_auto_play' }); return }
    // ╔══ 自动连播也要先看前进栈，与手动上滑（goSwipe dir=1）同一口径 ══════════════════╗
    // ║ 【为什么】自动连播和上滑是同一个动作「本条看完了，去下一部」，只是触发源不同     ║
    // ║ （一个是 ended 事件，一个是手势），时间线必须是同一条。缺这一步的实际故障：      ║
    // ║ 用户按返回键退回上一部重看，等它自然播完 —— 这里直接从候选池抽一部**没看过的**   ║
    // ║ 新片并 pushState，而 pushState 会**截断前进栈**，刚才那一部就此从时间线上消失，  ║
    // ║ 「退一步、再等它自己播完」永远回不到原地。手动上滑早就有这一步（见 goSwipe），   ║
    // ║ 两条路不一致等于同一个位置按上滑和干等着会去到不同的片子。                      ║
    // ║                                                                                ║
    // ║ 【与下面整页跳降级分支的先后关系】forward 判定必须排在**换片整段之前**：换片的    ║
    // ║ 两条路（就地换源 pushCrossWorkURL、降级 location.href）都会截断前进栈，一旦先    ║
    // ║ 走进去，前进记录当场没了，再判也无从 forward。所以顺序恒为                       ║
    // ║ 「① 有下一集？→ ② 有前进栈？→ ③ 才去候选池换片（就地换源 / 整页跳降级）」，      ║
    // ║ 也就是说 markHistHandoff 那条降级路只在**没有前进栈**时才可能被走到。            ║
    // ║ forward() 之后由 popstate 复用同一条复位路径（switchSwipeWork play:true），      ║
    // ║ 播放照常继续，这里不需要额外补起播。                                            ║
    // ╚════════════════════════════════════════════════════════════════════════════════╝
    if (histDepth < histMaxSeq) { history.forward(); return }
    var url = crossWorkURL()
    if (!url) return
    if (!switchSwipeWork(url, { play: true })) {
      markAutoplayIntent()
      // 整页跳会丢掉 history.state 里的 seq（落地页 state 恒为 null），先交接出去，
      // 否则用户在落地页下滑会被判成「没有上一部」—— 而上一部那条 history 记录明明就在。
      // +1：这次导航会在**当前这条之上**再压一条，落地页的深度就是当前深度 + 1。
      markHistHandoff(url, histDepth + 1)
      window.location.href = url
    }
  }

  // ─────────────────────── 观看进度（1s 一次；≥5% 记「已看」）───────────────────────

  // ⚠️ `9pm:watched` 的值结构必须与 modules/nine-store.js markWatched 一致：
  //    { [dramaId]: 集号[] }（升序去重）。详情页选集的「已看」角标读的就是这份数据
  //    （modules/nine-detail.js 的 store.watchedOf），写成别的形状 = 标记永远不出现。
  function markWatched(ratio) {
    if (!data.id || ratio < WATCHED_RATIO) return
    var key = String(data.id)
    var ep = parseInt(data.startEp, 10) || 1
    // 服务端上报放在本地去重**之前**：下面 `list.indexOf(ep) >= 0` 会在这一集已记过时
    // 提前 return，而服务端仍需要这次上报去刷新 updated_at（观看记录按它倒序排）。
    // reportWatch 自己按集号去重，重复调用无副作用。
    reportWatch(ep)
    var map = readJSON(LS.watched, {})
    if (!map || typeof map !== 'object' || Array.isArray(map)) map = {}
    var list = (Array.isArray(map[key]) ? map[key] : [])
      .map(function (x) { return parseInt(x, 10) })
      .filter(function (x) { return x > 0 })
    if (list.indexOf(ep) >= 0) return
    list.push(ep)
    list.sort(function (a, b) { return a - b })
    map[key] = list
    writeJSON(LS.watched, map)
  }

  // ⚠️ 字段名与 modules/nine-store.js 的 saveProgress **保持一致**：
  //    `dramaId` / `episode` / `progress`(0-100 百分比) / `updatedAt`。
  //    读取侧（nine-account.js 的观看记录、nine-shell.js 的浏览记录 dock、
  //    nine-detail.js 的「接着看第 N 集」）全部按这套字段取值，写成 {id, ep}
  //    会被读取侧的 `if (!rec.dramaId) return` 守卫整条跳过 —— 页面既无内容也无空态。
  function saveHistory(ratio) {
    if (!data.id) return
    var list = readJSON(LS.history, [])
    if (!Array.isArray(list)) list = []
    var key = String(data.id)
    // 去重时旧字段名 `id` 也要认：不然同一部剧会在新旧两种形态下各留一条。
    list = list.filter(function (item) {
      return item && String(item.dramaId || item.id) !== key
    })
    // progress 单位是**百分比 0-100**（框架文档 §0.2「progress ≥ 5% 记已看」），
    // 不是 0-1 的比例：读取侧直接 Math.round 当百分比用。
    var pct = Number((ratio * 100).toFixed(2))
    if (!(pct > 0)) pct = 0
    if (pct > 100) pct = 100
    list.unshift({
      dramaId: key,
      title: data.title || '',
      episode: parseInt(data.startEp, 10) || 1,
      // ⚠️ watchUrl 字段**仅为兼容保留**：渲染一律以 dramaId 现拼为准（见
      //    modules/nine-shell.js 与 nine-account.js 的 watchURL）。URL 形态会变
      //    （播放页 /watch/ → /video/），持久化进 localStorage 就是在用户本机留死链，
      //    而那批数据我们清不掉。
      //    ⚠️ 走 store.playURL：第 1 集已去掉 /1/（2026-09-15），
      //    `playBase + startEp + '/'` 会给第 1 集存下一条 404 死链。
      watchUrl: store.playURL(data.id, data.startEp),
      poster: data.poster || '',
      progress: pct,
      updatedAt: Date.now(),
    })
    if (list.length > HISTORY_MAX) list = list.slice(0, HISTORY_MAX)
    writeJSON(LS.history, list)
  }

  function startProgressTimer() {
    if (progressTimer) return
    progressTimer = setInterval(function () {
      interludeView.activity()
      if (!media || media.paused || !(media.duration > 0)) return
      var ratio = media.currentTime / media.duration
      markWatched(ratio)
      saveHistory(ratio)
      // 完播：挂在这个「只在真正播放中才 tick」的定时器上，而不是 timeupdate ——
      // 暂停状态下把进度条拖到末尾不算看完（timeupdate 在 seek 时也会触发）。
      if (ratio >= COMPLETE_RATIO) reportComplete()
    }, PROGRESS_INTERVAL_MS)
  }

  // ───────────────────────────── 选集 ─────────────────────────────

  var eps = Array.isArray(data.eps) ? data.eps : []
  var chunkSize = Number(data.chunk) || 30
  var elChips = $('nineEpisodeChips')
  var elEpisodes = $('nineEpisodes')
  var elOrder = $('nineEpisodeOrder')
  var elRanges = elEpisodes ? elEpisodes.querySelector('.episode-ranges') : null
  // ⚠️ curRange 的初值必须是**当前集所在那一段**，不是 0：SSR 出的 chips 就是
  //    `curIdx / 30` 那一段（nine_play.go 的 ninePlayChips）。写死 0 的话，
  //    从第 31 集进来后一点「倒序」就会跳回第 1-30 段，当前集当场消失。
  var curRange = (function () {
    var cur = parseInt(data.startEp, 10) || 1
    for (var i = 0; i < eps.length; i++) {
      if (Number(eps[i].n) === cur) return Number(eps[i].chunk) || 0
    }
    return 0
  })()
  var reversed = false

  // 与 SSR 一致的移动端窗口：只显示当前集附近 10 个，其余 h5-hide。
  function chipWindow(list, curIdx) {
    var start = Math.min(Math.max(0, curIdx - 4), Math.max(0, list.length - 10))
    return { start: start, end: start + 10 }
  }

  function chipHTML(ep, current, hidden, latest) {
    var cls = 'episode-chip' + (current ? ' current' : '') + (hidden ? ' h5-hide' : '')
    // 悬停提示只写「第 N 集」：ep.title 自 2026-09 起是「分集描述」（长段剧情简介），
    // 不再拼进 title 属性（与 SSR 的 ninePlayChips 同口径）。
    var n = Math.max(1, parseInt(ep.n, 10) || 1)
    var title = '第 ' + n + ' 集'
    var href = store.safeURL(ep.url, store.playURL(data.id, n))
    return '<a class="' + cls + '"' + (current ? ' aria-current="page"' : '') +
      ' title="' + esc(title) + '" href="' + esc(href) + '">' + n +
      (latest ? '<em aria-hidden="true"></em>' : '') + '</a>'
  }

  function renderChips() {
    if (!elChips || !eps.length) return
    var slice = eps.slice(curRange * chunkSize, (curRange + 1) * chunkSize)
    if (reversed) slice = slice.slice().reverse()
    var curIdx = 0
    slice.forEach(function (ep, i) { if (Number(ep.n) === Number(data.startEp)) curIdx = i })
    var win = chipWindow(slice, curIdx)
    var latestEp = eps[eps.length - 1].n
    elChips.innerHTML = slice.map(function (ep, i) {
      return chipHTML(ep, Number(ep.n) === Number(data.startEp), i < win.start || i >= win.end, ep.n === latestEp)
    }).join('')
  }

  // ── 正/倒序：桌面在侧栏「播放列表」标题行，H5 在选集抽屉头部，**共享同一个状态** ──
  //
  // ⚠️ 两个按钮不能各记各的：≤650px 时 `.watch-panel{display:none}`，桌面那颗虽然点不到
  //    但仍在 DOM 里，各记各的会让「H5 切了倒序、拖大窗口回桌面又变回正序」。
  //    所以 reversed 是模块级唯一变量，setReversed 负责把两颗按钮和两处列表一起刷新。
  // ⚠️ reversed 是**页面级**状态，不随集号变：就地切集只重绘列表，不重置它
  //    （renderChips / renderSheetChips 每次都现读 reversed）。
  function paintOrderButtons() {
    if (elOrder) {
      elOrder.setAttribute('aria-pressed', reversed ? 'true' : 'false')
      elOrder.textContent = reversed ? '正序' : '倒序'
    }
  }
  function setReversed(next) {
    reversed = !!next
    paintOrderButtons()
    renderChips()
    renderSheetChips()
  }
  if (elOrder) {
    elOrder.addEventListener('click', function () { setReversed(!reversed) })
  }
  // ⚠️ 分段按钮的点击**必须委托到 #nineEpisodes**，不能直接绑在 .episode-ranges 上：
  //    跨作品换片时这排按钮会被 renderRanges 整体重建（4 集的作品换到 36 集的，段数从
  //    「没有」变成「1-30 / 31-36」），容器本身都可能是现建的 —— 绑在容器上的监听
  //    会随重建一起消失，表现是「换片后点分段没反应」。
  if (elEpisodes) {
    elEpisodes.addEventListener('click', function (e) {
      var btn = e.target.closest && e.target.closest('.episode-ranges button[data-range]')
      if (!btn) return
      curRange = Number(btn.getAttribute('data-range')) || 0
      syncRangeButtons()
      renderChips()
    })
  }

  // ── 侧栏「选集范围」按钮：按当前 eps[] 重建（恒 30 集一段，与 SSR 的 ninePlayRanges 同口径）──
  //
  // 只在**跨作品换片**时调；同剧切集段数不会变，syncRangeButtons 刷一下选中态就够。
  // rangesHost(true) 负责「SSR 没渲染工具条时就地补一个」：老作品 ≤30 集时服务端整条
  // .episode-toolbar 都不输出（见 nine-play.tpl 那段注释），换到 36 集的作品后若不补，
  // 桌面侧栏就只剩第 1-30 集、后 6 集永远够不着。
  function rangesHost(create) {
    if (elRanges && elRanges.parentNode) return elRanges
    if (!create || !elEpisodes) return null
    var toolbar = elEpisodes.querySelector('.episode-toolbar')
    if (!toolbar) {
      toolbar = document.createElement('div')
      toolbar.className = 'episode-toolbar'
      elEpisodes.insertBefore(toolbar, elChips || null)
    }
    elRanges = document.createElement('div')
    elRanges.className = 'episode-ranges'
    elRanges.setAttribute('aria-label', '选集范围')
    toolbar.insertBefore(elRanges, toolbar.firstChild)
    return elRanges
  }
  function renderRanges() {
    var count = eps.length > chunkSize ? Math.ceil(eps.length / chunkSize) : 0
    var box = rangesHost(count > 0)
    if (!box) return
    if (!count) { box.innerHTML = ''; return } // 新作品不用分段：清空但保留容器
    var out = ''
    for (var i = 0; i < count; i++) {
      var from = i * chunkSize + 1
      var to = Math.min((i + 1) * chunkSize, eps.length)
      var on = i === curRange
      out += '<button type="button" data-range="' + i + '" aria-pressed="' + (on ? 'true' : 'false') + '"' +
        (on ? ' class="active"' : '') + '>' + from + '-' + to + '</button>'
    }
    box.innerHTML = out
  }

  // H5 详情抽屉：简介 / 选集 / 回家地址共用一个 sheet，结构对齐 dx150。
  // 分集频道由 dock 默认打开选集；魔改/美女没有选集 Tab，默认打开简介。
  var sheet = null
  var hasEpisodeTab = !!$('nineDockEpisodes')
  // canSubscribe 本频道要不要给抽屉底部出「追更」按钮（后端 contentroute.SupportsEpisodes，
  // 2026-09-11 运营验收：魔改/美女是单集内容，PC 与 H5 都不出追更）。
  // ⚠️ **不随换片更新**，也不是漏改：滑动换片锁死在同一个 main_cate_route 内
  //    （见下方 swipeCate 那段），追更可用性是**频道级**属性，在一次滑动序列里恒定。
  var canSubscribe = !!data.canSubscribe

  function renderSheetChips() {
    if (!sheet) return
    var box = sheet.querySelector('[data-nine-sheet-pane="episodes"] .episode-chips')
    if (!box) return
    var list = eps.slice(curRange * chunkSize, (curRange + 1) * chunkSize)
    if (reversed) list.reverse()
    var latestEp = eps[eps.length - 1].n
    box.innerHTML = list.map(function (ep) {
      return chipHTML(ep, Number(ep.n) === Number(data.startEp), false, ep.n === latestEp)
    }).join('')
    Array.prototype.forEach.call(sheet.querySelectorAll('[data-sheet-range]'), function (btn) {
      var on = Number(btn.getAttribute('data-range')) === curRange
      btn.classList.toggle('active', on)
      btn.setAttribute('aria-pressed', on ? 'true' : 'false')
    })
  }

  function sheetRangesHTML() {
    if (!hasEpisodeTab || eps.length <= chunkSize) return ''
    var count = Math.ceil(eps.length / chunkSize)
    var out = '<div class="nine-play-sheet-ranges" aria-label="选集范围">'
    for (var i = 0; i < count; i++) {
      var start = i * chunkSize + 1
      var end = Math.min((i + 1) * chunkSize, eps.length)
      out += '<button type="button" data-sheet-range data-range="' + i + '" aria-pressed="' + (i === curRange ? 'true' : 'false') + '"' + (i === curRange ? ' class="active"' : '') + '>' + start + '-' + end + '</button>'
    }
    return out + '</div>'
  }

  function activateSheetTab(name) {
    if (!sheet) return
    if (name === 'episodes' && !hasEpisodeTab) name = 'intro'
    Array.prototype.forEach.call(sheet.querySelectorAll('[data-nine-sheet-tab]'), function (btn) {
      var on = btn.getAttribute('data-nine-sheet-tab') === name
      btn.classList.toggle('active', on)
      btn.setAttribute('aria-selected', on ? 'true' : 'false')
    })
    Array.prototype.forEach.call(sheet.querySelectorAll('[data-nine-sheet-pane]'), function (pane) {
      pane.hidden = pane.getAttribute('data-nine-sheet-pane') !== name
    })
    if (name === 'episodes') renderSheetChips()
  }

  function openSheet(tab) {
    tab = tab || (hasEpisodeTab ? 'episodes' : 'intro')
    if (!sheet) {
      var addressTpl = $('ninePlayAddressTemplate')
      var addressHTML = addressTpl ? addressTpl.innerHTML : '<p class="nine-play-sheet-empty">暂无可用地址</p>'
      var introTpl = $('ninePlayIntroTemplate')
      var introHTML = introTpl ? introTpl.innerHTML : '<p class="nine-play-sheet-empty">暂无作品简介</p>'
      sheet = document.createElement('div')
      sheet.className = 'episode-sheet-backdrop nine-play-sheet-backdrop'
      sheet.innerHTML =
        '<div class="episode-sheet nine-play-sheet" role="dialog" aria-modal="true" aria-label="作品详情" tabindex="-1">' +
        '<button type="button" class="nine-play-sheet-collapse" aria-label="收起详情"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg></button>' +
        // ⚠️ 集数文案只贴 data.epCount（后端 ninePlayEpisodeCountText 的成品），**不在这里拼**。
        //    旧写法是就地用 hasEpisodeTab 三元式把「已更新至」加 eps.length 拼出来，两处错：
        //    ① 完结作品也被说成「已更新至」——后端对完结的口径是「全 N 集」，同屏的侧栏
        //       `.watch-info-count` 与 dock 都写着「全 15 集」，只有抽屉这行自成一派；
        //    ② 那是把「完结/连载」的判断规则复刻到了前端，必然与 Go 漂移（见 ninePlayEpToken）。
        //    data.epCount 由 SSR 首屏下发，跨作品换片时由 applyWorkChrome 改写。
        // ⚠️ 头图 src 必须**在建 DOM 这一刻就给**：以前是裸 <img>（完全没有 src），
        //    只有 data.poster 非空时下面才补 data-src —— poster 为空时这里就是一个
        //    空白/破图的方块。统一先出全站占位图（与卡片、Hero 同一张 drama-loading.png）。
        '<a class="nine-play-sheet-summary" href="#"><img class="nine-play-sheet-cover" alt="" src="' + DEFAULT_LOADING + '"><span class="nine-play-sheet-copy"><strong class="nine-play-sheet-title"></strong><small>' + esc(data.epCount || '') + '</small></span><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"></path></svg></a>' +
        '<div class="episode-sheet-head"><div class="nine-play-sheet-tabs" role="tablist">' +
        '<button type="button" data-nine-sheet-tab="intro" role="tab">简介</button>' +
        (hasEpisodeTab ? '<button type="button" data-nine-sheet-tab="episodes" role="tab">选集</button>' : '') +
        '<button type="button" data-nine-sheet-tab="address" role="tab">回家地址</button></div></div>' +
        '<div class="episode-sheet-body nine-play-sheet-body">' +
        '<section class="nine-play-sheet-pane" data-nine-sheet-pane="intro">' + introHTML + '</section>' +
        (hasEpisodeTab ? '<section class="nine-play-sheet-pane" data-nine-sheet-pane="episodes">' + sheetRangesHTML() + '<div class="episode-chips"></div></section>' : '') +
        '<section class="nine-play-sheet-pane" data-nine-sheet-pane="address" hidden>' + addressHTML + '</section></div>' +
        // 抽屉底部「收藏」是**描边星**（lucide-star，fill="none"）不是心：全站口径 星=收藏、
        // 心=点赞/赞同。同屏三处：这颗星、右侧操作条 #nineRailFavorite（也是星，同一个收藏动作
        // 的另一个入口）、评论区的赞同（心，sq_video_comment_like，另一个真实功能）。
        // 靠形状区分语义；把收藏改成心就又回到「两种业务动作长得一样」的老问题。
        // 注：本页 JS 拼的 SVG 历来不带 class，星这颗补上 `lucide lucide-star nine-fav-star`
        //     —— 与模板里的 components/nine/icon-star-outline 输出保持一致，便于 grep 与加样式。
        // ⚠️ 「追更」按钮只在支持追更的频道渲染（canSubscribe ← 后端
        //    contentroute.SupportsEpisodes，2026-09-11 运营验收：魔改/美女是单集内容，
        //    PC 与 H5 都不出追更）。判据必须与 SSR 侧栏那颗 #nineSubscribe 同源 ——
        //    这颗只是它的**代理**（点它执行 elSubscribe.click()），SSR 不渲染而这里照渲，
        //    结果就是一颗点了完全没反应的死按钮。
        '<footer class="nine-play-sheet-footer">' +
        (canSubscribe ? '<button type="button" id="nineSheetSubscribe" aria-pressed="false"><svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.268 21a2 2 0 0 0 3.464 0"></path><path d="M15 8h6"></path><path d="M18 5v6"></path><path d="M20.002 14.464a1 1 0 0 0 .738 1.673H3.26a1 1 0 0 0 .74-1.673C4.759 13.68 5.24 12.469 6 9.995V8a6 6 0 0 1 8.75-5.332"></path></svg><span>追更</span></button>' : '') +
        '<button type="button" id="nineSheetFavorite" aria-pressed="false"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-star nine-fav-star" aria-hidden="true"><path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"></path></svg><span>收藏</span></button></footer></div>'
      sheet.addEventListener('click', function (e) {
        if (e.target === sheet || (e.target.closest && e.target.closest('.nine-play-sheet-collapse'))) {
          closeSheet()
          return
        }
        var tabBtn = e.target.closest && e.target.closest('[data-nine-sheet-tab]')
        if (tabBtn) { activateSheetTab(tabBtn.getAttribute('data-nine-sheet-tab')); return }
        var range = e.target.closest && e.target.closest('[data-sheet-range]')
        if (range) {
          curRange = Number(range.getAttribute('data-range')) || 0
          syncRangeButtons()
          renderSheetChips()
          return
        }
        var address = e.target.closest && e.target.closest('[data-nine-address]')
        if (address) {
          var value = address.getAttribute('data-nine-address') || ''
          if (navigator.clipboard && value) navigator.clipboard.writeText(value).then(function () { toast('地址已复制') }).catch(function () {})
          return
        }
        if (e.target.closest && e.target.closest('#nineSheetSubscribe')) {
          if (elSubscribe) elSubscribe.click()
          return
        }
        // 抽屉底部收藏与右侧操作条 #nineRailFavorite 是同一个动作的两个入口，共用 toggleFavorite。
        if (e.target.closest && e.target.closest('#nineSheetFavorite')) toggleFavorite()
      })
      document.body.appendChild(sheet)
      storyLinks.syncSource(data.sourceNovel, sheet)
      var summary = sheet.querySelector('.nine-play-sheet-summary')
      var cover = sheet.querySelector('.nine-play-sheet-cover')
      var title = sheet.querySelector('.nine-play-sheet-title')
      if (summary) summary.setAttribute('href', store.safeURL(data.detailURL, '#'))
      if (title) title.textContent = data.title || ''
      if (cover) {
        cover.setAttribute('alt', (data.title || '') + '封面')
        // ⚠️ 这里**不要**再写内联的 object-fit/background：nine-overrides.css §1a 的
        //    `.nine-play-sheet-cover[src*="drama-loading"]` 已经管了占位态（scale-down +
        //    #1a1c22 底色），真图一换 src 该规则自动失效、回到本元素的 object-fit:cover。
        //    JS 只负责「占位时 src 是那张图」这一件事，样式全部留给 CSS。
        // ⚠️ 2026-09-17：data.poster 现在是**加密图**（此前是同域明文直出的
        // /media/posters/video/{id}，那条自建代理路由已下线），直接 src= 会渲染成乱码。
        // 改走与全站卡片同一条链路：data-src + lazyload 解密。
        // 用 load_image_eager 而不是 load_image：抽屉是点开才建的 DOM，
        // IntersectionObserver 那条路径未必能在这一帧观察到它，eager 立即解密最稳。
        // 解密前的 src 就是上面建 DOM 时给的占位图，poster 为空时也一直停在它上面。
        if (data.poster) {
          cover.setAttribute('data-src', data.poster)
          try { lazyload.load_image_eager(sheet) } catch (e) { /* 解密不可用不影响抽屉其余内容 */ }
        }
      }
    }
    // 同一广告节点在桌面选集与抽屉之间移动，保留SDK句柄，避免重复请求同一位置。
    var sheetSlot = $('ninePlaySheetSlot')
    var sheetEpisodes = sheet.querySelector('[data-nine-sheet-pane="episodes"]')
    if (sheetSlot && sheetEpisodes && sheetSlot.parentNode !== sheetEpisodes) sheetEpisodes.insertBefore(sheetSlot, sheetEpisodes.firstChild)
    activateSheetTab(tab)
    sheet.hidden = false
    sheet.style.display = 'flex'
    // 抽屉刚建出来时按钮是默认未选中态，用当前共享状态补刷一次，
    // 保证「rail 上已经是已收藏 → 展开抽屉底部也显示已收藏」。
    paintFavorite(favoriteOn)
    var sheetSubscribe = $('nineSheetSubscribe')
    if (sheetSubscribe && elSubscribe) {
      var subscribed = elSubscribe.getAttribute('aria-pressed') === 'true'
      sheetSubscribe.setAttribute('aria-pressed', subscribed ? 'true' : 'false')
      sheetSubscribe.classList.toggle('active', subscribed)
      var sheetSubscribeLabel = sheetSubscribe.querySelector('span')
      if (sheetSubscribeLabel) sheetSubscribeLabel.textContent = subscribed ? '已追更' : '追更'
    }
    var all = $('nineEpisodeAll')
    if (all) all.setAttribute('aria-expanded', 'true')
    var dock = $('nineDockEpisodes')
    if (dock) dock.setAttribute('aria-expanded', 'true')
    var introDock = $('nineDockIntro')
    if (introDock) introDock.setAttribute('aria-expanded', 'true')
    var box = sheet.querySelector('.episode-sheet')
    if (box) box.focus()
    document.addEventListener('keydown', onSheetKey)
  }
  function closeSheet() {
    if (!sheet) return
    var sheetSlot = $('ninePlaySheetSlot')
    if (sheetSlot && elEpisodes && sheetSlot.parentNode !== elEpisodes) elEpisodes.insertBefore(sheetSlot, elEpisodes.firstChild)
    sheet.style.display = 'none'
    sheet.hidden = true
    var all = $('nineEpisodeAll')
    if (all) all.setAttribute('aria-expanded', 'false')
    var dock = $('nineDockEpisodes')
    if (dock) dock.setAttribute('aria-expanded', 'false')
    var introDock = $('nineDockIntro')
    if (introDock) introDock.setAttribute('aria-expanded', 'false')
    document.removeEventListener('keydown', onSheetKey)
  }
  function onSheetKey(e) { if (e.key === 'Escape') closeSheet() }

  var elAll = $('nineEpisodeAll')
  if (elAll) elAll.addEventListener('click', function () { openSheet('episodes') })
  var elDock = $('nineDockEpisodes')
  if (elDock) elDock.addEventListener('click', function () { openSheet('episodes') })

  // ═══════════════════════ 就地切集（同剧不整页跳）═══════════════════════
  //
  // 入口有三个，全部收口到 switchEpisode：
  //   · 控制条「下一集」#nineNextEp
  //   · 选集 chip（侧栏 #nineEpisodeChips 与「全部剧集」抽屉里的，同一套 <a>）
  //   · 自动连播的 onEnded
  // 跨作品（侧栏推荐的播放按钮）**仍然整页跳**：那是另一部剧，DOM/数据全要换，
  // 就地换不划算；改用 sessionStorage 一次性标记把播放意图带到落地页（markAutoplayIntent）。
  //
  // 换源必须走 `instance.src = url`：xgplayer 的 src setter 会发 URL_CHANGE，
  // plugins/player.js 的 HlsJsPlugin 收到后 destroy 旧 hls 再建新的（register → _doRegister）。
  // ⚠️ **绝不能直接写 media.src** —— hls.js 接管时 <video>.src 是 MSE 的 blob:，
  //    覆盖它等于把 hls 实例摘掉，此后画面全黑且没有任何报错。

  var epIndex = {} // 集号 → eps[] 下标
  var urlToEp = {} // 播放页 pathname → 集号
  eps.forEach(function (ep, i) {
    var n = parseInt(ep.n, 10) || 0
    if (!n) return
    epIndex[n] = i
    if (ep.url) urlToEp[ep.url] = n
  })

  // ⚠️ 当前集一律现读 data.startEp，不要缓存成局部变量：它是就地切集后唯一被更新的地方，
  //    缓存副本 = 切集后 markWatched/saveHistory/追更 全部记到旧集号上。
  function curEp() { return parseInt(data.startEp, 10) || 1 }
  function epAt(n) {
    var i = epIndex[n]
    return i === undefined ? null : eps[i]
  }
  // epURL 集号 → 该集地址。优先用服务端下发的 eps[].url（那是 contentroute 算的权威值），
  // 拿不到才现拼 —— 现拼**必须走 store.playURL**：第 1 集已去掉 /1/（2026-09-15），
  // 老写法 `playBase + n + '/'` 对 n=1 会拼出落 404 的旧形态，
  // 而这个返回值会进 history.replaceState，等于把地址栏改成一条死链。
  function epURL(n) {
    var ep = epAt(n)
    return store.safeURL(ep && ep.url, store.playURL(data.id, n))
  }
  // 「下一集」按 eps[] 的顺序取，不是集号 +1 —— 集号可能不连续（下架某一集之后）。
  function nextEpOf(n) {
    var i = epIndex[n]
    if (i === undefined) return 0
    var nx = eps[i + 1]
    return nx ? (parseInt(nx.n, 10) || 0) : 0
  }
  function epFromHref(href) {
    if (!href) return 0
    var path = href
    try { path = new URL(href, location.href).pathname } catch (e) {}
    return urlToEp[path] || 0
  }

  // ── 页面文案同步 ──
  //
  // 文案模板由后端下发（playJSON.chrome / playJSON.eps[].heading|meta|fact），
  // 前端只做占位符替换、只负责贴 —— 复刻一份 Go 的拼接规则必然漂移，同一集在
  // 「整页打开」与「就地切集」两条路上会给出两段不同文案。见 nine_play.go 的 ninePlayEpToken。
  var chromeTpl = (data.chrome && typeof data.chrome === 'object') ? data.chrome : {}
  function epText(tpl, n) {
    if (!tpl) return ''
    var pad = n < 10 ? '0' + n : String(n) // {ep2} 的补零规则，与 ninePlayEpPad2 同口径
    // ⚠️ 非全局 replace，只换第一处：description 里还有一个「已更新至第{总集数}集」，
    //    全局替换会把总集数一并改掉。
    return String(tpl).replace('{ep2}', pad).replace('{ep}', String(n))
  }
  function setTextOf(selector, value) {
    if (!value) return
    var el = document.querySelector(selector)
    if (el) el.textContent = value
  }
  // setTextBeside 只改元素里的**文本节点**，保留同级的 <svg> 图标。
  //
  // 【为什么不能一律 textContent】原型里好几处「图标 + 文字」是同一个元素的两个子节点：
  //   · `.watch-overlay-title` = 剧名 + chevron-right（图标在后 → tail=false）
  //   · `.watch-score`         = 星形 + 分数（图标在前 → tail=true）
  // 对它们写 textContent 会把 <svg> 一起冲掉，图标当场消失且再也回不来
  // （换片是就地换源，页面不重新加载）。旧的 `setTextOf('.watch-overlay-title', ...)`
  // 正是这么把覆盖层剧名后面那个箭头吃掉的。
  function setTextBeside(selector, value, tail) {
    if (!value) return
    var el = document.querySelector(selector)
    if (!el) return
    var target = null
    for (var i = 0; i < el.childNodes.length; i++) {
      var node = el.childNodes[i]
      if (node.nodeType !== 3 || String(node.nodeValue).trim() === '') continue
      target = node
      if (!tail) break
    }
    if (target) { target.nodeValue = value; return }
    // 一个文本节点都没有（SSR 当时该值为空）：按图标位置补一个，别动已有的 <svg>。
    var fresh = document.createTextNode(value)
    if (tail) el.appendChild(fresh)
    else el.insertBefore(fresh, el.firstChild)
  }
  function setMetaOf(selectors, value) {
    if (!value) return
    selectors.forEach(function (sel) {
      Array.prototype.forEach.call(document.querySelectorAll(sel), function (el) {
        el.setAttribute('content', value)
      })
    })
  }
  // applyIntroText 简介正文的唯一写入口：展开区 `.watch-intro-body>p` + H5 抽屉。
  //
  // 抽屉有两份要同时改：模板 #ninePlayIntroTemplate（下次 openSheet 现建 DOM 时读它），
  // 以及**已经建好的**抽屉 DOM（openSheet 只在首次建一次，之后复用；只改模板的话，
  // 打开过抽屉的用户切集后看到的仍是上一集的描述）。
  // 展开/收起态（#nineIntroBody.expanded）只挂在容器上，这里只换 <p> 的文本，状态原样保持；
  // 「展开简介」按钮在模板里恒渲染、不按长度判断显隐，所以内容变长变短都无需重算。
  function applyIntroText(text) {
    if (!text) return
    setTextOf('.watch-intro-body > p', text)
    var introTpl = $('ninePlayIntroTemplate')
    if (introTpl && introTpl.content) {
      var tplText = introTpl.content.querySelector('.nine-play-sheet-intro-text')
      if (tplText) tplText.textContent = text
    }
    if (sheet) {
      var liveText = sheet.querySelector('.nine-play-sheet-intro-text')
      if (liveText) liveText.textContent = text
    }
  }
  var DESC_META = ['meta[name="description"]', 'meta[property="og:description"]', 'meta[name="twitter:description"]']
  var TITLE_META = ['meta[property="og:title"]', 'meta[name="twitter:title"]']

  // applyEpChrome 把页面上所有随集号变的东西切到第 n 集。
  //
  // 播放页保持 noindex,follow 且不创建 canonical；分享信息仍指向作品详情页。
  // 同剧切集仅更新地址栏和本集文案，沿用 ninePlayHead 的 SSR 收录策略。
  // ⚠️ 本函数**只能在用户切集之后调用，不能进初始化路径**：爬虫不会点选集，
  //    但它会执行 JS 并读渲染后的 DOM；放进初始化就等于给爬虫喂一份可能算错的 head。
  function applyEpChrome(n) {
    var meta = epAt(n) || {}
    // 当前集的唯一事实来源（markWatched / saveHistory / renderChips / 追更 seen_ep 都读它）
    data.startEp = n

    // 地址栏 → 该集的规范 URL /video/{id}/{n}/：可分享、可收藏，刷新后 SSR 落回这一集。
    // 不加 ?autoplay=1 之类查询参数变体：那会造出一批与规范 URL 不一致的可分享链接。
    // ⚠️ 这里**必须是 replaceState、不能改成 pushState**：同剧切集不压 history 记录是
    //    产品口径（见下方 pushCrossWorkURL 那段的口径注释），连滑 30 集压 30 条会让
    //    用户要按十几次返回键才离得开播放页。返回键的语义只有「回上一部作品」。
    // withPlayQuery：换 path 会把已有 query 整串丢掉，原样带回（理由同 withPlayQuery 注释）。
    try { history.replaceState(history.state, '', withPlayQuery(epURL(n))) } catch (e) {}

    var title = epText(chromeTpl.title, n)
    if (title) {
      try { document.title = title } catch (e) {}
      setMetaOf(TITLE_META, title)
    }
    // description：优先用 eps[].desc 成品 —— {简介} 段取本集描述、逐集不同，
    // chrome.desc 那种「只差集号」的模板表达不了；老数据/接口没给 desc 时才退回模板。
    setMetaOf(DESC_META, meta.desc || epText(chromeTpl.desc, n))
    setTextOf('h1.sr-only', epText(chromeTpl.h1, n))
    // 剧集标题那一行。2026-09-18 起它在**播放器外**（面包屑下方的 .play-title-line，
    // 见 layouts/nine-play.tpl），但 <p> 的类名仍是 .player-topbar-title —— 这句就是它改名
    // 成本高于收益的原因：切集/换片全靠这一个选择器，改名漏同步 = 标题永远停在进页那一集。
    setTextOf('.player-topbar-title', epText(chromeTpl.topbar, n))
    setTextOf('.watch-info-ep', epText(chromeTpl.epLabel, n))
    // 面包屑（components/nine/crumbs.tpl）。同剧切集其实只有末级那一格「第 N 集」会变，
    // 但这里**照样走整条尾部重建**：换片与切集共用同一份实现，是「换片再也漏不掉作品名」
    // 的结构性保证 —— 从前正是因为切集这条路只需要改一格，大家的心智模型才停在
    // 「面包屑只有末级会变」，换片时顺手照抄，作品名那格就漏了整整一版。
    applyCrumbs(data, n)
    // 本集简介：标题 + 「时长 · 上线日期」+ facts 里的「本集」
    setTextOf('.watch-intro-head h2', meta.heading)
    setTextOf('.watch-intro-head p', meta.meta)
    // 简介正文 = 本集描述（后端已做占位 → 作品简介的回落）。没给 intro 的老数据保持原文不动。
    applyIntroText(meta.intro)
    if (meta.fact) {
      Array.prototype.forEach.call(document.querySelectorAll('.watch-intro-facts dt'), function (dt) {
        if (dt.textContent.trim() !== '本集') return
        var dd = dt.nextElementSibling
        if (dd) dd.textContent = meta.fact
      })
    }
    paintCurrentChips(n)
    paintNextControl(n)
    interludeView.enter()
  }

  // ══════════════ 面包屑同步（applyCrumbs）：切集与换片共用的唯一实现 ══════════════
  //
  // 入参 work 只需要三个字段 {title, detailURL, epSelectable} —— playInitialData 的 data
  // 与滑动候选 swipeCandidateByURL[url] 恰好都满足，所以同剧切集传 data、跨作品换片传候选，
  // 两条路共用一份实现。
  //
  // 【面包屑为什么最容易在换片时被漏掉】
  // 面包屑是 SSR 直出的静态 DOM（components/nine/crumbs.tpl），页面上没有任何别的逻辑
  // 会碰它；而**同剧切集**只需要改末级那一格（第 N 集），旧代码里一句
  // setTextOf('.breadcrumbs ol li:last-child span[aria-current]') 就够了。于是所有人的
  // 心智模型都停在「面包屑 = 只有末级会变」，跨作品换片时就自然而然照抄了那一句 ——
  // 倒数第二格的**作品名**（以及它指向详情页的 href）永远停在上一部。
  // 实测表现：从 /video/1001/4/ 上滑到 /video/1067/1/，覆盖层剧名、收藏态、计数全切了，
  // 面包屑还写着「首页 › AI 短剧 › 月港来信 › 第 1 集」——剧名是旧的，链接也点回旧作品。
  // 现在两条路都走整条尾部重建，这个「只改一格」的诱惑从代码里被彻底拿掉了。
  //
  // 【换片必须同步的一整组 DOM】播放器源 / 集号态 / 标题条 / 覆盖层剧名 / 简介 / 频道标签 /
  // 时长 / 收藏与评论计数 / 详情页链接 / 评论接口 / history 记录 —— 面包屑是这组里唯一
  // 「同剧切集时只动一格、跨作品时要动两格」的成员，所以最容易被当成切集那套顺手带过。
  //
  // 【频道段为什么一格都不动】
  //   ① 跨作品换片锁死在同一个 main_cate_route 内（服务端 videoSwipeFilters 在 SQL 层过滤 +
  //      ninePlaySwipeCandidates 再核一次 reco.Media.MainCateRoute == cate；前端
  //      recommendationSwipeURLs 还按 item.cate === swipeCate 三重校验），route 相同 →
  //      频道名与频道 URL 必然相同，SSR 渲的那一格本来就是对的。
  //   ② 更硬的理由：SSR 的频道名走 h.ninePlayChannelName（查 sq_video_cate.name），
  //      候选里的 item.channel 走 nineDetailChannelName（settingOr 固定名），两者对同一
  //      route 措辞可能不同；item.channelURL 还是相对路径而 SSR 那格是绝对 URL。
  //      拿候选值去覆盖 = 凭空制造一次文案/链接漂移，纯负收益。
  //   所以这里只重建「首页 + 频道」之后的尾部，前两格原样保留。
  //
  // 【为什么按目标形态重建尾部，而不是就地改两个 textContent】
  // 分集作品尾部是两格（作品名 → 第 N 集），单体作品（美女/魔改）只有一格（作品名即末级）。
  // 当前 epSelectable 是 route 的纯函数（contentroute.SupportsEpisodes），同分类换片形态
  // 不会变、格数也不会变；但**万一将来放宽跨分类限制**，就地改 textContent 会把
  // 「第 1 集」留在一部单体作品的面包屑里。重建尾部让这段代码对格数变化免疫。
  function applyCrumbs(work, n) {
    if (!work) return
    var ol = document.querySelector('.breadcrumbs ol')
    if (!ol) return
    var keep = 2 // 首页 + 频道：两格恒不变，理由见上
    if (ol.children.length < keep + 1) return // 不是播放页那种四段/三段形态，不碰
    // 分隔图标不在 JS 里硬编码 SVG（那会与 components/nine/icons.tpl 各写一份、必然漂移），
    // 直接从「频道」那格克隆一个 chevron-right。
    var sep = ol.children[keep - 1] ? ol.children[keep - 1].querySelector('svg') : null
    var title = work.title || ''
    if (!title) return // 拿不到剧名宁可原样保留 SSR 那份，也不把面包屑洗成空白
    // 集号文案同样只做占位符替换：措辞规则归 Go 独占（chromeTpl.epLabel = 「第 {ep} 集」），
    // 前端硬拼会与服务端漂移（见 ninePlayEpToken 那段口径）。
    var epLabel = epText(chromeTpl.epLabel, n) || ('第 ' + n + ' 集')
    var tail = work.epSelectable
      ? [{ name: title, url: work.detailURL || '' }, { name: epLabel, last: true }]
      : [{ name: title, last: true }]
    // 多出来的尾格先摘掉（分集 → 单体那种形态收缩）
    while (ol.children.length > keep + tail.length) ol.removeChild(ol.lastElementChild)
    for (var i = 0; i < tail.length; i++) {
      var seg = tail[i]
      var li = ol.children[keep + i]
      if (!li) { li = document.createElement('li'); ol.appendChild(li) }
      li.innerHTML = ''
      if (sep) li.appendChild(sep.cloneNode(true))
      var node
      if (seg.url && !seg.last) {
        node = document.createElement('a')
        node.setAttribute('href', store.safeURL(seg.url, '#'))
      } else {
        node = document.createElement('span')
        node.setAttribute('aria-current', 'page')
      }
      // ⚠️ 剧名是库里的自由文本，只能走 textContent；改成 innerHTML 就是现成的注入面
      // （与 swipeHint 同一条铁律）。
      node.textContent = seg.name
      li.appendChild(node)
    }
    syncBreadcrumbLD(tail, keep)
  }

  // syncBreadcrumbLD 把 head 里的 BreadcrumbList JSON-LD 跟着可见面包屑一起改。
  //
  // 【为什么要改】结构化数据必须与页面可见内容一致，这是 Google 的硬性要求；就地换源后
  // 不改，同一份 DOM 里就同时存在「可见面包屑=新作品」与「JSON-LD=旧作品」两套互斥事实。
  // 播放页维持 noindex, follow 且不输出 canonical；结构化数据仍须与可见面包屑一致。
  // 所以这里的定位是「零成本保持自洽、给将来留余地」，不是在修一个真实的收录问题 ——
  // 也正因如此，解析失败/结构不符时一律**静默跳过**，绝不为它影响换片主流程。
  // 末级按 SSR 同口径**不出 item**（ninePlaySchemaLD 的「末级不出 item」）。
  function syncBreadcrumbLD(tail, keep) {
    try {
      // 浏览器导航用根路径，JSON-LD 用 SSR 下发的公开绝对根地址，两者分别处理。
      var seoBase = new URL(data.seoBase || location.origin)
      var current = new URL(location.href)
      if (!/^https?:$/.test(seoBase.protocol) || seoBase.hostname !== current.hostname ||
        seoBase.username || seoBase.password) seoBase = current
      var scripts = document.querySelectorAll('script[type="application/ld+json"]')
      for (var s = 0; s < scripts.length; s++) {
        var doc = null
        try { doc = JSON.parse(scripts[s].textContent || 'null') } catch (e) { continue }
        var graph = doc && Array.isArray(doc['@graph']) ? doc['@graph'] : null
        if (!graph) continue
        for (var g = 0; g < graph.length; g++) {
          var node = graph[g]
          if (!node || node['@type'] !== 'BreadcrumbList' || !Array.isArray(node.itemListElement)) continue
          var list = node.itemListElement.slice(0, keep)
          for (var i = 0; i < tail.length; i++) {
            var seg = tail[i]
            var li = { '@type': 'ListItem', position: keep + i + 1, name: seg.name }
            if (seg.url && !seg.last) li.item = new URL(seg.url, seoBase.origin + '/').href
            list.push(li)
          }
          node.itemListElement = list
          // @id 跟着当前地址走（换片时 pushCrossWorkURL 已经把 location 换成新作品了）。
          node['@id'] = seoBase.origin + location.pathname + '#breadcrumb'
          scripts[s].textContent = JSON.stringify(doc)
          return
        }
      }
    } catch (e) {}
  }

  // ══════════════ 跨作品换片：作品级 DOM 同步（applyWorkChrome）══════════════
  //
  // ┌─【换片需要同步的 DOM —— 一份清单，改这里之前先对一遍】────────────────────────┐
  // │ 背景：同剧切集只有「集号相关」的东西会变（applyEpChrome 那一套）；跨作品换片是    │
  // │ **整页的数据源换了一部作品**，凡是 SSR 时从 sq_video 那一行渲出来的，全都得换。   │
  // │ 历史上每次漏更新都是同一个原因 —— 照着「切集要改什么」的心智去写换片：             │
  // │ 面包屑漏了作品名（045 修）、dock 漏了集数（046+ 修，用户实测「出租车司机说 15 集，│
  // │ dock 却写着上一部的『全 8 集』」）。所以清单写在这里，新增 SSR 字段时同步补一行。  │
  // │                                                                              │
  // │ ── ① 本函数负责（作品级、纯展示）────────────────────────────────────────────  │
  // │  剧名      .watch-info-head h2 / .watch-overlay-title（后者带 chevron，只改文本）│
  // │  原著      data.sourceNovel / .nine-story-source（作品信息和移动抽屉，无书清空）│
  // │  简介      .watch-overlay-sub span / .watch-intro-body>p / 抽屉模板 intro-text  │
  // │  详情链接  .watch-info-more / .watch-intro-link / .watch-overlay-title /        │
  // │            #ninePlayerError a（「返回详情」，漏了就点回上一部）                   │
  // │  集数文案  #nineDockEpisodes>em（H5 dock）/ .watch-info-count（侧栏）/           │
  // │            data.epCount（抽屉头部那行 <small> 建抽屉时读）—— 三处同一份成品文案   │
  // │  状态胶囊  [data-nine-status]「更新中 · 已更新至 15 集」/ [data-nine-year] 年份   │
  // │  侧栏 meta .watch-info-meta「2026 · AI 短剧 · 悬疑 喜剧」/ .watch-score 评分     │
  // │  时长      #nineDockIntro>em（单体频道 dock 显示时长，分集频道没有这个节点）      │
  // │  评论计数  .watch-rail 评论按钮 / .comment-header h2 span / 抽屉头 / 「查看全部」 │
  // │  收藏/追更 两颗按钮的 aria-label（剧名在里面）—— 选中态与计数见 ② 里的复位        │
  // │  埋点      #ninePlayer 的 data-video_id / data-video_title（videoEvent 归属）    │
  // │  分段按钮  .episode-ranges（集数变了段数就得重建，renderRanges）                  │
  // │                                                                              │
  // │ ── ② 别处负责（放这里会打架，别搬）──────────────────────────────────────────  │
  // │  applyEpChrome  : title/description/og、h1、.player-topbar-title、.watch-info-ep│
  // │                   、本集简介 heading/meta/fact、选集高亮、「下一集」、地址栏       │
  // │  applyCrumbs    : 面包屑尾部 + BreadcrumbList JSON-LD                          │
  // │  switchSwipeWork: data.* / eps[] / chromeTpl / 请求生命周期 / 播放源 / history /    │
  // │                   抽屉销毁重建 / 评论列表重拉 / 收藏与追更个人态复位并重新水合      │
  // │  resetPlaybackUI: 进度条归零 + #nineTimeTotal 先贴该集时长                       │
  // │                                                                              │
  // │ ── ③ 有意**不**同步（每条都有理由，别当成漏改「补」回来）────────────────────── │
  // │  面包屑前两格 / .watch-tag.primary 频道名与频道 URL：                            │
  // │      换片锁死在同一 main_cate_route 内，这几格 SSR 渲的本来就对。                │
  // │      （`.player-topbar-note` 频道小标已于 2026-09-11 运营验收整条删除，          │
  // │       页面上不再有这个节点。）                                                  │
  // │  .watch-overlay-note(aiNote) / 回家地址模板：站点级 setting，与作品无关。        │
  // │      （.watch-intro-note 与评论守则 .comment-guideline 已于 2026-09-09 运营      │
  // │       验收整条删除，页面上不再有这两个节点。）                                    │
  // │  .watch-intro-tags 里的标签胶囊（含抽屉模板那份）：候选缓存只留了主题材文本、      │
  // │      没有 tag slug，补齐要给 24 条候选各做一次 SlugByNames，代价远大于收益。      │
  // │  .watch-intro-facts 的「出品/上线·更新/单集时长」三项：同上（候选没带这些字段）；  │
  // │      其中「本集」那项已由 applyEpChrome 同步。                                  │
  // │  .watch-reco-list 相关推荐 +「换一批」：每条候选再挂 6 张卡 = 首屏 JSON 翻倍。    │
  // │  #nineEpisodes 的 data-play-base/current/total/chunk：全站没有任何 JS 读它们     │
  // │      （一律读 playJSON），纯 SSR 装饰位。                                       │
  // │  #ninePlayData 这个 <script>：**首屏初始数据源，读完即弃**（文件头 data = JSON   │
  // │      .parse 那一次），运行时一切以内存里的 data/eps/chromeTpl 为准。换片后它仍是  │
  // │      进页那一部的数据是**预期行为**，不是隐患 —— 反过来，谁要是新写代码去二次读它，│
  // │      那才是 bug（会拿到过期数据）。                                             │
  // └──────────────────────────────────────────────────────────────────────────────┘
  //
  // 入参 work = swipeCandidateByURL[url] 这份候选合同（nine_play.go 的 ninePlaySwipeCandidate）。
  // 文案一律吃后端下发的**成品**（epCount / statusChip / infoMeta / score …），
  // 前端一个字都不拼 —— 措辞规则归 Go 独占，理由见 nine_play.go 的 ninePlayEpToken 注释。
  function applyWorkChrome(work) {
    if (!work) return
    // 原著是作品级状态：候选无书时也必须清空，返回入口作品时从自身候选恢复。
    data.sourceNovel = work.sourceNovel || null
    if (typeof storyLinks !== 'undefined') storyLinks.syncSource(data.sourceNovel)

    // 埋点九件套里随作品变的两项（其余几项由分类决定，换片锁同分类 → 恒相同）。
    // 属性名与线上逐字一致，只改值不改名（改名 = videoEvent 静默断，见 nine-play.tpl）。
    if (host) {
      if (work.id) host.setAttribute('data-video_id', String(work.id))
      if (work.title) host.setAttribute('data-video_title', String(work.title))
    }

    // 剧名。.watch-overlay-title 里还有一个 chevron-right，只能改文本节点。
    setTextOf('.watch-info-head h2', work.title)
    setTextBeside('.watch-overlay-title', work.title, false)

    // 简介：覆盖层那一行是**作品**简介；展开区整段 + 抽屉是**本集**描述。
    // ⚠️ 调用顺序是 applyEpChrome(start) 在前、本函数在后（见 switchSwipeWork），
    //    这里若无条件贴 work.description，会把刚写好的本集描述盖回作品简介。
    //    所以取当前集（data.startEp，applyEpChrome 已更新）的 intro，没有才退回作品简介；
    //    两次写入同步发生在一个任务里，中间不会渲染，不存在闪烁。
    setTextOf('.watch-overlay-sub span', work.description)
    applyIntroText((epAt(curEp()) || {}).intro || work.description)

    // 详情页链接：四个入口一次性改完，漏一个就会点回上一部作品。
    if (work.detailURL) {
      var links = document.querySelectorAll('.watch-info-more,.watch-intro-link,.watch-overlay-title,#ninePlayerError a')
      Array.prototype.forEach.call(links, function (a) { a.setAttribute('href', store.safeURL(work.detailURL, '#')) })
    }

    // 集数文案（成品，三处同源）。data.epCount 是抽屉建 DOM 时读的那一份。
    if (work.epCount) {
      data.epCount = work.epCount
      var dockNote = document.querySelector('#nineDockEpisodes > em')
      if (dockNote) dockNote.textContent = work.epCount
      setTextOf('.watch-info-count', work.epCount)
    }
    // 单体频道的 dock 显示的是时长而不是集数（模板 {{if .epSelectable}} 的另一分支）。
    // 真实媒体元数据到位后会被 durationchange 覆盖成更准的值，这里先贴候选给的。
    if (elDockIntroDuration && work.duration) elDockIntroDuration.textContent = work.duration

    // 「更新中 · 已更新至 15 集」/ 年份 / 侧栏 meta / 评分（.watch-score 星形在前，改尾部文本）
    setTextOf('[data-nine-status]', work.statusChip)
    setTextOf('[data-nine-year]', work.yearText)
    setTextOf('.watch-info-meta', work.infoMeta)
    setTextBeside('.watch-score', work.score, true)

    // 评论计数（右侧操作条 / 评论区标题 / 抽屉头 / 「查看全部 N 条评论」）。
    // ⚠️「查看全部」这颗按钮贴的是**讨论总数**（含子回复），与 SSR 那份「顶层评论数」
    //    口径略有出入 —— 候选里只有前者。宁可显示一个略大的数，也好过挂着上一部的条数。
    var countText = String(Math.max(0, parseInt(work.commentTotal, 10) || 0))
    Array.prototype.forEach.call(document.querySelectorAll('.watch-rail a[href="#watch-comments"]'), function (a) {
      var n = a.querySelector('i')
      if (n) n.textContent = countText
      a.setAttribute('aria-label', '查看 ' + countText + ' 条评论')
    })
    setTextOf('.comment-header h2 span', countText)
    // 「查看全部 N 条评论」按钮里还有一个 chevron-down，同样只能改文本节点。
    setTextBeside('#nineCommentMore', '查看全部 ' + countText + ' 条评论', false)

    // 两颗个人态按钮的无障碍标签（剧名在文案里）。选中态的复位见 switchSwipeWork。
    var favBtn = $('nineRailFavorite')
    if (favBtn) favBtn.setAttribute('aria-label', '收藏《' + (work.title || '') + '》')
    var subBtn = $('nineSubscribe')
    if (subBtn) subBtn.setAttribute('aria-label', '追更《' + (work.title || '') + '》，更新后提醒我')

    // 抽屉模板（下次 openSheet 现建 DOM 时读它）：频道胶囊。简介正文已由上面的 applyIntroText 写入。
    // 频道名用候选带的那份 —— 它已与本页 SSR 同源（后端直接下发 ninePlayChannelName 的结果）。
    var introTpl = $('ninePlayIntroTemplate')
    if (introTpl && introTpl.content) {
      var channel = introTpl.content.querySelector('.watch-tag.primary')
      if (channel && work.channel) channel.textContent = work.channel
    }

    // 侧栏分段按钮：集数变了段数就得重建（4 集 → 36 集要长出「1-30 / 31-36」）。
    renderRanges()
  }

  // paintCurrentChips 选集高亮。侧栏那组直接 renderChips 重绘（它顺带把移动端 10 格
  // 窗口也按新集号重算）；抽屉那组走 renderSheetChips（两处都现读 data.startEp 与 reversed，
  // 所以就地切集之后正/倒序状态原样保持，不会被切回正序）。
  function paintCurrentChips(n) {
    var ep = epAt(n)
    // ⚠️ 分段要先切到新集所在那一段，否则第 31 集会高亮不出来（它不在第 0 段里）。
    if (ep && ep.chunk !== undefined) curRange = Number(ep.chunk) || 0
    syncRangeButtons()
    renderChips()
    renderSheetChips()
  }

  // syncRangeButtons 把分段按钮的选中态对齐到 curRange（切集换段时要跟着走）。
  function syncRangeButtons() {
    if (!elRanges) return
    Array.prototype.forEach.call(elRanges.querySelectorAll('button[data-range]'), function (b) {
      var on = Number(b.getAttribute('data-range')) === curRange
      b.classList.toggle('active', on)
      b.setAttribute('aria-pressed', on ? 'true' : 'false')
    })
  }

  // 「下一集」控件在 SSR 里有两种形态（见 nine-play.tpl）：可跳时是 <a id="nineNextEp">，
  // 末集是 disabled <button>。就地切集会在两种形态之间来回走，所以这里**原地换标签**，
  // 图标沿用原节点的 innerHTML，保证两种形态外观一致。
  function paintNextControl(n) {
    var el = document.querySelector('.nine-next-ep')
    if (!el) return
    var nx = nextEpOf(n)
    var isLink = el.tagName === 'A'
    if (nx && isLink) { el.setAttribute('href', epURL(nx)); return }
    if (!nx && !isLink) return
    var icon = el.innerHTML
    var next
    if (nx) {
      next = document.createElement('a')
      next.id = 'nineNextEp'
      next.setAttribute('aria-label', '下一集')
      next.setAttribute('href', epURL(nx))
    } else {
      next = document.createElement('button')
      next.type = 'button'
      next.disabled = true
      next.setAttribute('aria-label', '已是最后一集')
    }
    next.className = 'nine-next-ep'
    next.innerHTML = icon
    el.parentNode.replaceChild(next, el)
  }

  // ── 换源 ──
  function applyEpSource(n, src) {
    var sourceKey = String(data.id || '') + ':' + String(n)
    var changedEpisode = activePlaybackKey !== sourceKey
    var pick = pickSrc(src)
    if (typeof homeRecTracker !== 'undefined' && homeRecTracker) homeRecTracker.setSource({ video_id: data.id, episode_id: n })
    hevcFallbackSrc = pick.useHevc && pick.h264 ? pick.h264 : ''
    // data.current 是重试按钮与 pickSrc 的输入，必须跟着换集走。
    data.current = { n: n, title: src.title || '', src: src.src || '', srcHevc: src.srcHevc || '', cdn: src.cdn || {}, videoId: src.videoId || (epAt(n) || {}).videoId, mediaId: src.mediaId || (epAt(n) || {}).mediaId || '' }
    if (changedEpisode && dramaTracker) dramaTracker.setContext(dramaContext(n, src), dramaSwitchBehavior, dramaPreviousEpisode)
    dramaSwitchBehavior = ''
    // 续播位置的 localStorage 键（plugins/player.js 的 LastPlayTime，键名 _video_last_view_id_{key}）
    // 要跟着换集：不换的话第 2 集的进度会写进第 1 集的键，下次打开第 1 集直接跳到第 2 集的位置。
    var key = data.id + '-' + n
    try { if (instance && instance.config) instance.config.key = key } catch (e) {}
    try {
      var lp = instance && instance.plugins && instance.plugins.last_play_time
      if (lp && lp.config) lp.config.key = key
    } catch (e) {}
    interludeView.reset()
    // 同次响应的 CDN 策略与流成对更新，不能沿用上一次模式的请求头。
    var hlsPlugin = instance && instance.plugins && (instance.plugins.hlsjsplugin || instance.plugins.HlsJsPlugin)
    if (hlsPlugin) hlsPlugin._cdnHeader = playback.cdnHeader(src.cdn)
    instance.src = pick.useHevc ? pick.hevc : pick.h264
    gaSetSource(n)
    if (changedEpisode && dramaTracker && dramaTracker.sourceChanged) dramaTracker.sourceChanged()
    hookHevcFallback()
    // 播放量上报按集重置 —— 与老的「一集一次整页加载、每集报一次」口径完全一致。
    if (changedEpisode) playReported = false
    activePlaybackKey = sourceKey
  }

  // resetPlaybackUI 把进度条/时间归零，先显示这一集的时长（媒体元数据回来前的占位）。
  function resetPlaybackUI(n) {
    var meta = epAt(n) || {}
    if (elTimeNow) elTimeNow.textContent = '0:00'
    if (elTimeTotal) elTimeTotal.textContent = meta.dur || '0:00'
    if (elSeek) {
      elSeek.value = '0'
      elSeek.style.setProperty('--progress', '0%')
    }
    seeking = false
  }

  // switchEpisode 就地切到第 n 集。
  // 返回 false 表示「这不是本剧的集」，调用方应放行默认的整页跳转。
  var epSwitching = false
  function switchEpisode(n, opts) {
    n = parseInt(n, 10) || 0
    opts = opts || {}
    if (!n || !epAt(n) || !instance) return false
    if (epSwitching) return true // 连点/连滚只认第一次
    var resumeInterlude = !!(typeof interlude !== 'undefined' && interlude && interlude.shouldResume())
    if (typeof interlude !== 'undefined' && interlude) interlude.dismiss()
    if (n === curEp()) {
      if (resumeInterlude) requestPlay({ fallbackMuted: true })
      return true
    }
    interludeView.reset()
    dramaPreviousEpisode = curEp()
    dramaSwitchBehavior = opts.trackingBehavior || 'ep_switch'
    if (dramaTracker) dramaTracker.beforeSwitch()
    if (typeof homeRecTracker !== 'undefined' && homeRecTracker) homeRecTracker.beforeSwitch()
    epSwitching = true
    var wantPlay = !!opts.play || resumeInterlude
    var audioState = captureAudioState()
    // 移动端滑动是明确的用户意图，但**不是**浏览器眼里的 user activation（见 unlockPlayback）。
    // 签名接口返回后手势窗口已经消失，所以先在这条同步栈里把这个 <video> 的播放权限解锁，
    // 再去异步换源，避免切集后停在 0:00。
    // ⚠️ 旧代码这里是 `if (... && media.paused) requestPlay()`，两处错：
    //    1) `media.paused` 条件把**最常见的场景**（视频正在播时滑动）整个漏掉了 ——
    //       而那恰恰是用户反馈的场景，等于解锁从来没生效过；
    //    2) 走 requestPlay 会让这枪注定被换源打断的 AbortError 弹出
    //       「浏览器拦截了自动播放，请点击画面开始」误报。两点都在 unlockPlayback 里修掉。
    if (wantPlay && opts.gesture) unlockPlayback()
    var target = epURL(n)
    // 兜底闩：接口卡住不返回时别把切集永久锁死（锁死的表现是「点选集完全没反应且零提示」）。
    var guard = setTimeout(function () { epSwitching = false }, 12000)
    var unlock = function () {
      clearTimeout(guard)
      epSwitching = false
    }
    closeSheet()
    showError(false)
    resetPlaybackUI(n)
    // 文案/高亮/地址栏先切：换源是异步的，等它回来再切会让用户点完还盯着旧集号看半秒。
    applyEpChrome(n)
    playbackSession.reload({ play: wantPlay, position: 0, resetRetries: true }).then(function () {
      restoreAudioState(audioState)
      unlock()
    }, unlock)
    return true
  }

  // 跨作品候选只带文案和集号，确定目标后通过同一 POST 生命周期换源。
  // 缺少候选时返回 false，让调用方退回整页导航。
  function switchSwipeWork(url, opts) {
    opts = opts || {}
    var item = swipeCandidateByURL[normalizeSwipeURL(url)]
    if (!item || !item.current || !playbackSession) return false
    if (typeof interlude !== 'undefined' && interlude) interlude.dismiss()
    interludeView.reset()
    dramaPreviousEpisode = curEp()
    dramaSwitchBehavior = 'ep_switch'
    if (dramaTracker) dramaTracker.beforeSwitch()
    if (typeof homeRecTracker !== 'undefined' && homeRecTracker) homeRecTracker.beforeSwitch()
    var audioState = captureAudioState()
    // 换片前先记下当前作品 id：下面那句换片提示要拿它跟目标作品比对，
    // 而这个函数紧接着就会把 data.id 覆盖成新作品的，晚一步取到的就是新值、永远相等。
    var prevWorkID = String(data.id || '')
    var nextEps = Array.isArray(item.eps) && item.eps.length ? item.eps.slice() : [{ n: Number(item.startEp) || 1, url: item.playURL, dur: item.duration || '' }]
    data.id = item.id
    data.tracking = item.tracking || null
    if (host) host.setAttribute('data-drama-tracking', item.epSelectable ? '1' : '0')
    data.title = item.title || ''
    data.detailURL = item.detailURL || ''
    data.poster = item.poster || ''
    data.duration = item.duration || ''
    // 作品简介：buildSwipeQueue 给「当前页自己」造候选时读它（DOM 里的简介正文已是本集描述，不能反读）
    data.description = item.description || ''
    data.commentsEndpoint = item.commentsEndpoint || ''
    data.commentTotal = Math.max(0, parseInt(item.commentTotal, 10) || 0)
    data.epSelectable = !!item.epSelectable
    data.playBase = item.playBase || ''
    data.playbackEndpoint = item.playbackEndpoint || ''
    // epsEndpoint 要跟着换：popstate 退回本页时 buildSwipeQueue 用它给「当前页自己」
    // 那条候选补选集，缺了就永远补不齐（口径见 candidateEpsReady 那段）。
    data.epsEndpoint = item.epsEndpoint || ''
    eps = nextEps
    epIndex = {}
    urlToEp = {}
    eps.forEach(function (ep, i) {
      var n = parseInt(ep.n, 10) || 0
      if (!n) return
      epIndex[n] = i
      if (ep.url) urlToEp[ep.url] = n
    })
    var start = parseInt(item.startEp, 10) || parseInt(item.current.n, 10) || 1
    chromeTpl = item.chrome || chromeTpl
    closeSheet()
    showError(false)
    resetPlaybackUI(start)
    // 候选只提供内容定位，地址由新的 POST 返回。
    data.current = { n: start, title: item.current.title || '' }
    // ⚠️ 压 history **必须在 applyEpChrome 之前**：applyEpChrome 里那句 replaceState 会把
    //    **当前**这条记录的 URL 改写成新作品的集地址。先 replace 再 push，等于把上一部的
    //    地址原地抹掉，返回键回去还是新作品 —— 后退功能当场失效。
    //    先 push：随后的 replaceState 落在新压入的这条上，上一条仍是旧作品，back() 才回得去。
    if (opts.history !== false) pushCrossWorkURL(normalizeSwipeURL(url) || url, item.id)
    applyEpChrome(start)
    // ⚠️ 这里**不要**再补一句 `setTextOf('.player-topbar-title', item.title)`。
    //    上一行的 applyEpChrome 已经用新作品的 chromeTpl.topbar 贴成「新剧名 第 01 集」，
    //    再按裸剧名覆盖一次只会把集号抹掉（旧代码就是这么丢的）。
    // 面包屑：**整条尾部**（作品名 + 集号，含作品名那格指向新详情页的 href）按新作品重贴。
    // ⚠️ 旧代码这里只改末级那一格，倒数第二格的作品名与详情链接一格没动 —— 换片后面包屑上
    //    的剧名永远是上一部，点它还跳回旧作品的详情页。口径见 applyCrumbs 的注释。
    // 【为什么明知 applyEpChrome 里已经调过一次还要再调】那一次吃的是 data，依赖
    //    「data.title/detailURL/epSelectable 必须在 applyEpChrome 之前被赋成新作品」这条
    //    隐式顺序约束；这一次直接吃候选 item，与赋值顺序无关。重建两个 <li> 的开销可以忽略，
    //    换来的是「有人把上面那几行 data.xxx 挪到后面去」时面包屑不会跟着错。
    //    必须放在 applyEpChrome 之后：那个函数也会重写尾部，先跑就被它盖掉。
    applyCrumbs(item, start)
    // 作品级 DOM 一次同步到位（剧名/简介/详情链接/集数文案/状态胶囊/评分/评论计数/埋点…）。
    // **换片时新增要同步的东西，一律加进 applyWorkChrome，别再往这里堆零散的 setTextOf** ——
    // 那个函数头上有一份「换片需同步的 DOM 清单」，散在这里的迟早又会漏一处（面包屑、dock
    // 集数两次事故都是这么来的）。
    applyWorkChrome(item)
    if (sheet) { sheet.remove(); sheet = null }
    hasEpisodeTab = !!item.epSelectable
    var countText = String(data.commentTotal)
    if (commentSheet) {
      var commentSub = commentSheet.querySelector('.episode-sheet-head p')
      if (commentSub) commentSub.textContent = countText
    }
    // favoriteTotal 只有服务端下发的候选才有；buildSwipeQueue 为「当前页」自造的那条没有
    // （playJSON 不下发收藏数）。返回键退回自己这一部时若照旧调用，会把收藏态清成未收藏、
    // 数字清成 0 —— 所以缺字段时整句跳过，保持页面上现有的真实态。
    // 换到**另一部作品**时选中态必须清成 false：收藏是作品级的，上一部收了不代表这一部也收了。
    if (typeof paintFavorite === 'function' && item.favoriteTotal !== undefined && item.favoriteTotal !== null) {
      paintFavorite(false, item.favoriteTotal)
    }
    // 追更同理 —— 这一句以前**漏了**：换到没追更的作品，按钮还亮着「已追更」，
    // 点一下发出去的是 DELETE（取消一个根本没建立的订阅）。追更态只与 data.id 绑定，
    // 换片就是换了 data.id，必须复位。
    if (typeof paintSubscribe === 'function') paintSubscribe(false)
    // 复位之后立刻按**新作品**重新水合真实个人态。me() 内部有 promise 缓存，
    // 这一次不会真发请求，只是拿新的 data.id 把两颗按钮重画一遍。
    // （原注释说「随后由 hydrateUserState 的下一次水合补上」——可它只在进页时跑过一次，
    //   换片后压根没有「下一次」，已收藏/已追更的作品滑过去会一直显示未选中。）
    hydrateUserState()
    if (elList) {
      elList.innerHTML = ''
      commentPage = 2
      if (data.commentsEndpoint) {
        fetch(data.commentsEndpoint + '?page=1&size=20', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
          .then(function (r) { return r.json() })
          .then(function (res) {
            var list = (res && res.data && (res.data.list || res.data.items)) || []
            elList.innerHTML = list.map(commentHTML).join('')
            loadInteract(hydrateCommentLikes)
          }).catch(function () { elList.innerHTML = '<p class="comment-empty">评论加载失败，请稍后重试</p>' })
      }
    }
    // ── 换片提示：让用户意识到「这是另一部作品」，而不是本剧的下一集 ──
    //
    // 【为什么只在跨作品这条路提示】H5 竖滑一个手势有两级行为：本剧还有下一集 → switchEpisode
    // 就地切集；没有下一集了 → 才走到这里跨到下一部作品。切集是用户预期内的连续行为，
    // 每集弹一次纯属噪声；跨作品换片才是**用户完全感知不到**的那次跳变 ——
    // 剧集标题那一行（2026-09-18 起是播放器外的 .play-title-line，此前是画面内的 .player-topbar）
    // 在 H5（max-width:650px）始终整条隐藏，换片时只有覆盖层
    // 左下角的 .watch-overlay-title 在悄悄变，信号弱到等于没有。真实反馈是
    // 「这部剧只有 1 集，我却滑着播放了很多集」—— 其实后面每一条都是别的作品。
    //
    // 【为什么挂在 switchSwipeWork 而不是 goSwipe 里】跨作品同页换源的三条路（上滑换片、
    // 播完自动连播换片、返回/前进的 popstate 复位）全部汇到这个函数，挂一处即全覆盖；
    // 而同剧切集走的是另一个函数 switchEpisode，根本进不来这里 ——
    // 这是「同剧切集绝不触发提示」的结构性保证，不靠调用方自觉。
    // 整页跳那条降级路径（switchSwipeWork 返回 false）拿不到候选，自然也就没有剧名可提示，
    // 宁可不提示也不硬凑残缺文案。
    if (item.title && String(item.id || '') !== prevWorkID) {
      // 方向：opts.history === false 只有 popstate 复位那条路会传，那次是「回到看过的那一部」，
      // 说成「下一部」会误导，所以换成中性的措辞。
      // 剧名不转义也安全：swipeHint 内部用 textContent 赋值（不是 innerHTML），
      // 库里的自由文本原样进 DOM 文本节点，天然免疫 HTML 注入。
      var hintTitle = String(item.title)
      // .nine-swipe-hint 是 white-space: nowrap 的胶囊，长剧名会顶出屏幕；
      // CSS 归原型口径不动，这里在 JS 侧截断（16 字够覆盖绝大多数剧名）。
      if (hintTitle.length > 16) hintTitle = hintTitle.slice(0, 16) + '…'
      swipeHint((opts.history === false ? '已切换作品 · ' : '下一部作品 · ') + hintTitle)
    }
    // 换作品也重新取址，旧候选与旧账号的签名不会用于起播。
    playbackSession.reload({ play: !!opts.play, position: 0, resetRetries: true }).then(function () { restoreAudioState(audioState) })
    // 选集列表按需补齐：SSR 只直出「下一部」那一份 eps（口径见 candidateEpsReady 上方
    // 的方框注释），滑得更远时上面那条单集占位先顶着（播放不受影响），列表随后补上；
    // 补完顺手把**再下一部**预取好，这样连滑始终领先一步。
    if (candidateEpsReady(item)) {
      prefetchNextCandidateEps()
    } else {
      fetchCandidateEps(item, function (ok) {
        // 用户可能在等待期间又滑走了：只有仍停在这一部时才动 DOM。
        if (ok && String(data.id || '') === String(item.id || '')) adoptEps(item.eps)
        prefetchNextCandidateEps()
      })
    }
    return true
  }

  // ╔══ 候选选集列表的按需补齐（PERF-01/12）════════════════════════════════════════╗
  // ║ 服务端 SSR 只为「下一部」直出完整 eps —— 16 部候选的全量分集曾占页面近半字节      ║
  // ║ （184KB→约 92KB），而且那份数据每次进播放页、每次换集都要现查一遍。               ║
  // ║ 其余候选只下发 epTotal + epsEndpoint，由这里在**滑到它之前**补好。                ║
  // ║                                                                                ║
  // ║ ⚠️ 这不会提高整页跳降级率：crossWorkURL 挑候选、switchSwipeWork 判就地换源，      ║
  // ║   两处判据只检查作品 ID 与 current 定位信息，与 eps 无关。     ║
  // ║   eps 缺席只影响选集 UI，最坏情况是「换过去先只有当前这一集，几百毫秒后列表补齐」，║
  // ║   绝不会退化成 location.href 整页跳，markHistHandoff 那条交接路的压力也不变。     ║
  // ╚════════════════════════════════════════════════════════════════════════════════╝
  var epsFetching = {}
  // candidateEpsReady 手上这份 eps 全不全。单体作品（epSelectable=false）恒 1 集、
  // SSR 一直直出，永远算「已备好」。
  function candidateEpsReady(item) {
    if (!item || !item.epSelectable) return true
    var have = Array.isArray(item.eps) ? item.eps.length : 0
    return have > 0 && have >= (Number(item.epTotal) || 0)
  }
  // fetchCandidateEps 拉一份完整选集列表写回候选对象（同一候选并发只发一次）。
  // 失败是软失败：候选保持占位形态，用户仍能看这一集、仍能继续滑，只是没有选集列表。
  function fetchCandidateEps(item, done) {
    if (!item || !item.epsEndpoint || candidateEpsReady(item)) { if (done) done(false); return }
    var key = String(item.id || item.epsEndpoint)
    if (epsFetching[key]) { if (done) done(false); return }
    epsFetching[key] = 1
    fetch(item.epsEndpoint, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (r) { return r.json() })
      .then(function (res) {
        var list = (res && res.data && res.data.eps) || []
        delete epsFetching[key]
        if (!Array.isArray(list) || !list.length) { if (done) done(false); return }
        item.eps = list
        item.epTotal = Number(res.data.epTotal) || list.length
        if (done) done(true)
      })
      .catch(function () { delete epsFetching[key]; if (done) done(false) })
  }
  // adoptEps 用一份新的 eps[] 重建选集相关的全部状态与 DOM。
  // 与 switchSwipeWork 里那段赋值同源 —— 换片当下先用占位跑起来，补齐后再走这里刷新。
  function adoptEps(list) {
    if (!Array.isArray(list) || !list.length) return
    eps = list.slice()
    epIndex = {}
    urlToEp = {}
    eps.forEach(function (ep, i) {
      var n = parseInt(ep.n, 10) || 0
      if (!n) return
      epIndex[n] = i
      if (ep.url) urlToEp[ep.url] = n
    })
    var cur = parseInt(data.startEp, 10) || 1
    var curRow = epAt(cur)
    curRange = curRow && curRow.chunk !== undefined ? (Number(curRow.chunk) || 0) : 0
    // 抽屉是懒建的，它的分段按钮在建 DOM 那一刻按 eps 长度定死（sheetRangesHTML）——
    // 集数从 1 变成 36，必须整个丢掉重建，不能只刷 chips。
    if (sheet) { sheet.remove(); sheet = null }
    renderRanges()
    syncRangeButtons()
    renderChips()
    // 「下一集」按钮同理：占位时只有一集 → 是 disabled <button>，补齐后要换回 <a>。
    paintNextControl(cur)
    // 简介正文 / description 同理：换片落地时占位那一条没有 intro/desc，applyWorkChrome
    // 只能先贴作品简介；补齐后按当前集的成品补一次（缺字段时两个写入函数都会跳过）。
    if (curRow) {
      applyIntroText(curRow.intro)
      setMetaOf(DESC_META, curRow.desc)
    }
  }
  // prefetchNextCandidateEps 预取「下一部」的选集列表。
  //
  // 【为什么只预取一个就够】挑选顺序与 crossWorkURL 逐字一致（先扫 forward 队列、
  // 取第一条本页能就地换源的候选），所以用户下一次上滑落到谁身上，这里预取的就是谁；
  // 而每次换片落地后又会立刻再预取一次 —— 始终保持「下一部已备好」这一个不变式，
  // 不必为 16 部候选全都掏一遍分集。
  function prefetchNextCandidateEps() {
    // 先跑一次候选归一（纯内存，无副作用），确保 swipeCandidateByURL 已填充。
    var pool = recommendationSwipeURLs()
    var q = readSwipeQueue()
    var list = (q ? q.forward : []).concat(pool)
    for (var i = 0; i < list.length; i++) {
      var cand = swipeCandidateByURL[list[i]]
      if (!cand || !cand.current || !cand.id) continue
      if (!candidateEpsReady(cand)) fetchCandidateEps(cand)
      return // 只管下一部：它备好了就收工，没备好也已经发出去了
    }
  }

  // ── 点击拦截：下一集 / 选集 chip ──
  //
  // 用 document 上的委托而不是逐个绑：chips 会被 renderChips 整体重绘、抽屉是延迟建的、
  // 「下一集」还会在 <a>/<button> 两种形态间换标签 —— 逐个绑必然漏。
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented) return
    // 中键/右键、Ctrl/Cmd/Shift/Alt 点击一律放行：那是「新标签页打开」等原生行为，
    // 拦掉会让用户没法在新标签里开别的集。
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    var t = e.target
    var a = t && t.closest ? t.closest('a.episode-chip, a.nine-next-ep, a#nineNextEp') : null
    if (!a) return
    var n = epFromHref(a.getAttribute('href'))
    if (!n || !epAt(n)) return // 不是本剧的集：放行整页跳
    // 播放中切集才自动续播；暂停时切过去保持暂停（用户没在看，别自己响起来）。
    var playing = interlude.isOpen() ? interlude.shouldResume() : !!(media && !media.paused)
    var switchOpts = { play: playing, trackingBehavior: a.classList.contains('nine-next-ep') ? 'ep_next' : 'ep_switch' }
    // 点选不同集也过统一频控，广告后仍去原目标；已在广告中点选则直接离开广告。
    if (instance && n !== curEp() && !interlude.isOpen() && interlude.intercept(1, {
      selection: true,
      canAdvance: function () { return n !== curEp() && !!epAt(n) && !!instance },
      continue: function () { switchEpisode(n, switchOpts) },
    })) {
      closeSheet()
      e.preventDefault()
      return
    }
    if (!switchEpisode(n, switchOpts)) return
    e.preventDefault()
  })

  // 跨作品：侧栏推荐的播放按钮是整页跳（另一部剧），把「用户想播」的意图带到落地页。
  // ⚠️ 只标 .watch-reco-play（播放入口），不标 .watch-reco-main（那是去详情页的）。
  document.addEventListener('click', function (e) {
    var t = e.target
    var a = t && t.closest ? t.closest('a.watch-reco-play') : null
    if (a) markAutoplayIntent()
  })

  // ═══════════════════════ H5 上下滑动换集 / 换片（抖音式）═══════════════════════
  //
  // 【一个手势，两级行为】滑动**始终可用**，只是切换单位不同：
  //   · 本剧还有下一集 → 就地换源切集（走上面那套 switchEpisode，不整页跳）；
  //   · 本剧已无下一集（末集，或魔改/美女这种恒单集的作品）→ **跨到下一部作品**，
  //     整页跳 + markAutoplayIntent 把播放意图带到落地页。
  // ⚠️ 所以「不显示选集 UI」与「不能滑动」是两回事：魔改/美女没有选集入口，
  //    但滑动照样能用，它换的是片子。别把这两条判据合并。
  //    单集判据不在这里写死频道 —— 服务端 epSelectable=false 时 playJSON 的 eps[] 就只有
  //    当前这一集（见 nine_play.go 的 ninePlayJSON），nextEpOf 自然返回 0 落到跨作品分支。
  //
  // 【跨作品目标从哪来】不新增接口：直接取侧栏「相关推荐」里第一条**可见**的播放入口
  // （`a.watch-reco-play`，SSR 已渲染，H5 下 `.watch-reco{display:none}` 但节点还在 DOM 里，
  // href 照样读得到）。「换一批」把当前组之外的 <li> 设了 hidden，所以要排除 hidden。
  function prevEpOf(n) {
    var i = epIndex[n]
    if (i === undefined || i <= 0) return 0
    var pv = eps[i - 1]
    return pv ? (parseInt(pv.n, 10) || 0) : 0
  }
  // ╔══ 跨作品滑动换片：**只在当前分类内换，一步都不许跨** ═══════════════════════════╗
  // ║ 产品口径（用户拍板，与 dx150 一致）：美女滑下去只能是美女，魔改滑下去只能是魔改。║
  // ║ 分类内候选耗尽 = 到边界，给「没有更多同类作品了」的提示，**不做跨分类兜底**。   ║
  // ║                                                                                ║
  // ║ 服务端已在 SQL 层把候选锁死在 main_cate_id 内（videoSwipeFilters），但那只挡住   ║
  // ║ 一半。另一半在这里，两个漏口必须一起堵：                                        ║
  // ║   ① sessionStorage 的候选队列是**跨页面存活**的：在短剧页攒下的 forward URL，    ║
  // ║      走到美女页后照样会被 crossWorkURL 抽出来 —— 这才是「滑着滑着跳到别的分类」  ║
  // ║      最常见的来源。所以队列 key 必须**按分类分桶**，不同分类各存各的。          ║
  // ║   ② 服务端候选为空时的 DOM 兜底（侧栏推荐链接）里混着别的分类的作品，           ║
  // ║      必须按 data-nine-cate 逐条筛；判不出分类（属性缺失 / data.cate 为空）      ║
  // ║      就一条都不给 —— 宁可不换片，也不放行一个可能跨分类的 URL。                 ║
  // ╚════════════════════════════════════════════════════════════════════════════════╝
  //
  // swipeCate：当前作品的主分类 route，由服务端 playJSON 下发。为空 = 判不出分类，
  // 此时 recommendationSwipeURLs 恒返回空数组，滑动直接落到边界提示。
  var swipeCate = String((data && data.cate) || '')
  // 队列按分类分桶。旧版是单一的 '9pm:swipe-queue'，跨分类污染就是从那里来的。
  var SWIPE_QUEUE_KEY = '9pm:swipe-queue:' + (swipeCate || 'unknown')
  var SWIPE_QUEUE_MAX = 64
  var swipeCandidateByURL = {}
  function normalizeSwipeURL(raw) {
    try {
      var u = new URL(raw, location.href)
      if (u.origin !== location.origin || !/^\/video\/\d+\/(?:\d+\/)?$/.test(u.pathname)) return ''
      return u.pathname
    } catch (e) { return '' }
  }
  function recommendationSwipeURLs() {
    var out = []
    // 判不出当前分类就一条候选都不给：滑动宁可到边界，也不能跨分类。
    if (!swipeCate) return out
    var candidates = Array.isArray(data.swipeCandidates) ? data.swipeCandidates : []
    candidates.forEach(function (item) {
      var url = normalizeSwipeURL(item && item.playURL)
      if (!url || !item.current || !item.id) return
      // 服务端已按 main_cate_id 过滤过，这里再核一次：候选可能来自 sessionStorage 时代的
      // 旧缓存、或将来有人改了服务端过滤。缺 cate 字段的一律当作「判不出」丢弃。
      if (String(item.cate || '') !== swipeCate) return
      swipeCandidateByURL[url] = item
      if (out.indexOf(url) < 0) out.push(url)
    })
    if (out.length) return out
    // 兜底：从侧栏推荐的 DOM 链接里捞。这批**允许跨分类**（侧栏是「相关推荐」），
    // 所以必须逐条按 data-nine-cate 筛；没有该属性 = 判不出分类 = 丢弃。
    var links = document.querySelectorAll('.watch-reco-list > li:not([hidden]) a.watch-reco-play')
    if (!links.length) links = document.querySelectorAll('a.watch-reco-play')
    Array.prototype.forEach.call(links, function (a) {
      if (String(a.getAttribute('data-nine-cate') || '') !== swipeCate) return
      var url = normalizeSwipeURL(a.getAttribute('href') || '')
      if (url && out.indexOf(url) < 0) out.push(url)
    })
    return out
  }
  // ╔══ 跨作品换片写进浏览器 history（返回键 = 回上一部作品）══════════════════════╗
  // ║ 【口径：只有跨作品才压记录，同剧切集一律 replaceState】用户拍板，别改回去。      ║
  // ║ 切集也压的话，连滑 30 集就压 30 条，用户想离开播放页得连按十几次返回键，          ║
  // ║ 移动端体验极差。dx150 的 epMode 同样一律不介入 history。                        ║
  // ║ 所以返回键的语义是「回上一部作品」，一次一部；同一部剧内的集号只体现在地址栏。   ║
  // ║                                                                                ║
  // ║ 【与 9pm:swipe-queue 的分工：history 是唯一的「后退」事实来源】                  ║
  // ║ 改造前 queue 自己维护了一套 visited/index 前进后退，而它**只在滑动手势里生效、    ║
  // ║ 跟系统返回键完全脱节** —— 两套状态必然打架，典型故障是「用户按返回键回到上一部，  ║
  // ║ history 走了、queue 的 index 没动，接着再上滑就跳到错的片子」。                  ║
  // ║ 现在把 index / visited 的后退职责**整个废掉**：                                 ║
  // ║   · 后退（下滑 / 系统返回键）→ 一律 history.back()，浏览器自己算；               ║
  // ║   · 前进（已看过的下一部）→ history.forward()，靠 histDepth < histMaxSeq 判定；   ║
  // ║   · queue 退化成**纯候选池**：forward 是「还没看过的下一部」，visited 只做去重。  ║
  // ║ 选它而不是「popstate 里同步修正 index」，是因为后者要在每条 popstate 上把两套     ║
  // ║ 指针对齐，多一个入口就多一次漏改；废掉 index 之后两套状态**没有交集**。          ║
  // ╚════════════════════════════════════════════════════════════════════════════════╝
  var HIST_ID_KEY = 'ninePlayId'
  var HIST_SEQ_KEY = 'nineSwipeSeq'
  var histLock = false // popstate 复位期间抑制 pushState，否则「返回」反而又压进一条新记录
  // histDepth：当前这条 history 记录的 nineSwipeSeq；histMaxSeq：本次页面加载压到过的最大值。
  // 两者一比就知道「还有没有前进记录」—— JS 查不到 history 的前进栈，只能自己记。
  var histDepth = 0
  var histMaxSeq = 0
  function makeHistState(id, seq) {
    var s = {}
    s[HIST_ID_KEY] = String(id || '')
    s[HIST_SEQ_KEY] = seq
    return s
  }
  // ╔══ 整页跳降级时把 seq **交接**给落地页（一次性标记）════════════════════════════╗
  // ║ 【整页跳为什么会丢 seq】seq 存在 history.state 里，而 state 是**按 history 记录**   ║
  // ║ 存的：push/replaceState 写的只是「当前这一条」。`location.href = url` 是一次真正的  ║
  // ║ 文档导航，浏览器给新压入的那条记录一个全新槽位、state **恒为 null**，新文档启动时   ║
  // ║ history.state 读到 null → 下面那段入口补丁把 seq 当成 0 → histDepth=0 → 下滑判定  ║
  // ║ 「本页没压过任何记录」，不敢 back()。可浏览器 history 里上一部那条**明明还在**，    ║
  // ║ back() 完全回得去 —— 这就是「从第一部滑到第二部之后，下滑找不到上一部」的根因。     ║
  // ║ 就地换源那条路没有这个问题：全程同一个文档，histDepth 一直活在内存里。             ║
  // ║                                                                                ║
  // ║ 【它不是 039 废掉的 visited 队列】这里存进 sessionStorage 的只有一个数字「我在      ║
  // ║ history 里的深度」，**不记「上一部是谁」**；后退动作的出口仍然只有 history.back()   ║
  // ║ 一个。手法照抄同文件的 markAutoplayIntent：一次性标记，落地页消费即删。            ║
  // ╚════════════════════════════════════════════════════════════════════════════════╝
  //
  // ⚠️ 【为什么必须比对目标 URL】标记写在**跳转发起之前**，而「这一跳到底有没有落到那一页」
  //    不由我们说了算（用户可以立刻按返回/停止，目标也可能 404 到别处）。不比对的话，
  //    这条残留标记会被用户**之后从任意入口打开的播放页**吃掉，让它凭空以为「下面有上一部」，
  //    下滑一按 back() 直接把人踢出播放页（退到首页/频道页）。
  //    再叠一道 TTL：跳转与落地之间只隔一次导航，超时的一律当残留丢弃。
  //    两道校验都不通过也不要紧 —— 退化成修复前的行为（到边界给提示），是软失败。
  var HIST_HANDOFF_KEY = '9pm:swipe-hist'
  var HIST_HANDOFF_TTL = 60000
  var HIST_SEQ_MAX = 4096 // seq 只可能是本页一次次 pushState 自增出来的，超这个量级必是脏数据
  function markHistHandoff(url, seq) {
    var path = normalizeSwipeURL(url)
    if (!path || !(seq > 0)) return
    try {
      sessionStorage.setItem(HIST_HANDOFF_KEY, JSON.stringify({ url: path, seq: seq, t: Date.now() }))
    } catch (e) {}
  }
  // consumeHistHandoff 返回落地页应当继承的 seq，不该继承时返回 0。
  // **不论校验过不过都先删**：残留一条标记的代价（把用户 back() 出播放页）远大于少修一次。
  function consumeHistHandoff() {
    var raw = null
    try { raw = sessionStorage.getItem(HIST_HANDOFF_KEY) } catch (e) { return 0 }
    if (!raw) return 0
    try { sessionStorage.removeItem(HIST_HANDOFF_KEY) } catch (e) {}
    var o = null
    try { o = JSON.parse(raw) } catch (e) { return 0 }
    if (!o || typeof o !== 'object') return 0
    var seq = Number(o.seq)
    if (!isFinite(seq) || seq <= 0 || seq > HIST_SEQ_MAX) return 0
    var t = Number(o.t)
    if (!isFinite(t) || Date.now() - t > HIST_HANDOFF_TTL) return 0
    // 只认「这次落地正是那一跳的目标」。
    if (normalizeSwipeURL(o.url) !== normalizeSwipeURL(location.pathname)) return 0
    return seq
  }
  // 入口这条记录也要打上标记：没有它，第一次 popstate 读不到 seq，就分不清
  // 「退回入口页」与「退到播放页之外」。已经带标记的（bfcache 恢复）沿用原值。
  try {
    var entryState = (history.state && typeof history.state === 'object') ? history.state : null
    if (entryState && typeof entryState[HIST_SEQ_KEY] === 'number') {
      // 记录里已经有 seq：bfcache 恢复，或前进/后退回到这条我们自己盖过章的记录。
      // 这条路**不吃**一次性标记 —— 标记是给「全新文档」的，这里的事实来源是记录本身。
      histDepth = entryState[HIST_SEQ_KEY] || 0
      histMaxSeq = histDepth
    } else {
      // state 为空 = 全新文档：可能是用户直接打开播放页（起点，seq=0），也可能是上一页
      // 整页跳降级过来的（seq 由一次性标记交接）。两者只有那条标记能区分。
      histDepth = consumeHistHandoff()
      // 一次真正的文档导航会**截断前进栈**，所以落地页的「最大序号」就等于当前深度：
      // 此刻上滑没有 forward 记录可回，只能去候选池抽新的一部（与修复前一致）。
      histMaxSeq = histDepth
      // 把继承来的 seq 用 replaceState 补写进**当前这条**记录：
      //   ① 之后 pushCrossWorkURL 的递增才是连续的（否则新作品又从 1 开始，
      //      再按返回键回到本页时读到的 seq 比实际深度小，下滑会误判到边界）；
      //   ② 从这条记录再往前走一步又退回来时，走的是上面那条 entryState 分支，值还在。
      var patched = makeHistState(data.id, histDepth)
      // 保留别的脚本写过的 state 字段，只补自己的两个键。
      if (entryState) {
        for (var stKey in entryState) {
          if (Object.prototype.hasOwnProperty.call(entryState, stKey) && !patched[stKey]) patched[stKey] = entryState[stKey]
        }
      }
      history.replaceState(patched, '', location.href)
    }
  } catch (e) {}
  // withPlayQuery：pushState / replaceState 换的是 path，**query 会整串丢掉**。
  // dx150 为 ?debug=1 特意拼回，理由是「滑到播不出来那个然后刷新重试」是排查时最常做的
  // 动作，丢了参数等于把现场丢在最需要它的时刻。dx162 服务端不读播放页的任何 query
  // （nine_play.go 里没有任何 c.Query 取值），但渠道/来源参数（?from= / ?utm_*）同样只在
  // **刷新之后**才体现价值，所以这里整串带回 —— 比逐个白名单更不容易漏。
  function withPlayQuery(path) {
    var q = ''
    try { q = location.search || '' } catch (e) { q = '' }
    if (!q || !path || path.indexOf('?') > -1) return path
    return path + q
  }
  // pushCrossWorkURL 跨作品就地换源后补一条 history 记录。
  // 只在 switchSwipeWork 成功那条路调；降级成整页跳（location.href）本来就会压记录。
  function pushCrossWorkURL(url, id) {
    if (histLock || !url) return
    try {
      histDepth++
      // pushState 会截断前进栈，所以最大序号归到当前值。
      histMaxSeq = histDepth
      history.pushState(makeHistState(id, histDepth), '', withPlayQuery(url))
    } catch (e) { histDepth-- }
  }
  window.addEventListener('popstate', function (e) {
    interlude.dismiss()
    var st = (e && e.state && typeof e.state === 'object') ? e.state : null
    var seq = (st && typeof st[HIST_SEQ_KEY] === 'number') ? st[HIST_SEQ_KEY] : 0
    // 目标作品：优先读 pushState 时写进 state 的 id，读不到就从地址栏正则兜
    // （用户手改地址、state 被别的脚本覆盖时仍能落地）。
    var id = (st && st[HIST_ID_KEY]) || (location.pathname.match(/^\/video\/(\d+)\//) || [])[1] || ''
    // 候选池按**规范化后的 pathname** 索引，正是 pushCrossWorkURL 用的那个 key。
    var url = normalizeSwipeURL(location.pathname) || (id ? normalizeSwipeURL(store.playURL(id, 1)) : '')
    var item = url ? swipeCandidateByURL[url] : null
    histDepth = seq
    if (!item || !item.current || !item.id) {
      // 候选池里没有这一条 → 交给整页导航，对齐 dx150 popstate 里那句 location.reload()。
      // 别硬撑：硬撑意味着要凭空补一份作品数据（文案/评论/推荐/签名源），而 SSR 本来就给全。
      // 正常路径几乎走不到这里 —— swipeCandidateByURL 只增不减，且 buildSwipeQueue 会把
      // 「当前页自己」也塞进池子，所以每一条我们压过的记录都能命中。它防的是
      // state 被第三方脚本覆盖、用户手改地址、sessionStorage 被清这类边角情况。
      location.reload()
      return
    }
    // 就地把播放器搬回那一部（与用户手动滑动同一条路径）。
    // ⚠️ history:false —— 这次移动是 popstate 引起的，再 pushState 就等于「返回反而前进」。
    //    histLock 是第二道保险，防的是这条路径上任何**间接**触发的 pushState。
    // 【为什么不像 dx150 那样用 600ms 定时器解锁】dx150 的换屏要经过
    // IntersectionObserver → MutationObserver 才落地，是异步的，只能用时间窗兜住；
    // 我们的 switchSwipeWork 完全同步，调用一返回就该解锁。留 600ms 反而制造一个窗口：
    // 用户在这期间再滑一次到新作品，pushState 会被误挡，URL 换了却没压记录，
    // histDepth 与真实 history 当场对不上，下一次返回键就跳错地方。
    histLock = true
    try {
      if (!switchSwipeWork(url, { play: true, history: false })) location.reload()
    } finally { histLock = false }
  })

  function readSwipeQueue() {
    var q = null
    try { q = JSON.parse(sessionStorage.getItem(SWIPE_QUEUE_KEY) || 'null') } catch (e) {}
    // ⚠️ 结构已从 {visited, forward, index} 变成 {visited, forward}（index 语义废弃，见上）。
    //    旧数据带着 index 也能读进来 —— 多余字段直接忽略，不必做迁移。
    if (!q || !Array.isArray(q.visited) || !Array.isArray(q.forward)) return null
    var visited = q.visited.map(normalizeSwipeURL).filter(Boolean)
    var forward = q.forward.map(normalizeSwipeURL).filter(Boolean)
    if (visited.length !== q.visited.length || forward.length !== q.forward.length) return null
    return { visited: visited.slice(-SWIPE_QUEUE_MAX), forward: forward.slice(0, SWIPE_QUEUE_MAX) }
  }
  function writeSwipeQueue(q) {
    try { sessionStorage.setItem(SWIPE_QUEUE_KEY, JSON.stringify(q)) } catch (e) {}
  }
  function buildSwipeQueue() {
    var current = normalizeSwipeURL(location.pathname)
    if (!current) {
      try { sessionStorage.removeItem(SWIPE_QUEUE_KEY) } catch (e) {}
      return null
    }
    // 把「当前页自己」也造一条候选塞进池子。
    // 【这条不只是给滑动用】popstate 退回本页时靠它就地搬回来，不必 reload；
    // 当前页可能是同剧就地切集后的新 URL（/video/A/6/），所以 startEp 取 curEp()、
    // current 取 data.current，退回来才是**那一集**而不是第 1 集。
    // 字段要跟服务端 ninePlaySwipeCandidate 对齐；playJSON 没下发的（description /
    // channel / likeTotal）从已渲染的 DOM 反读 —— 那几个选择器正是 switchSwipeWork
    // 写入时用的同一个，读写对称，不会漂移。
    if (!swipeCandidateByURL[current]) {
      // selfText 从**已渲染的 DOM**反读一格文本。读的选择器与 applyWorkChrome 写的那一组
      // 一一对应（读写对称），这样「滑走再按返回键退回本页」时能把这些格子原样还原；
      // 少一格就等于退回来之后那一格还挂着上一部的值（dock 集数曾经就是这么残留的）。
      // svg 图标不含文本节点，textContent 拿到的就是纯文案。
      var selfText = function (sel) {
        var el = document.querySelector(sel)
        return el ? String(el.textContent || '').trim() : ''
      }
      // ⚠️ 作品简介**不能**再从 `.watch-intro-body > p` 反读：那一格现在显示的是本集描述
      //    （applyIntroText），反读会把某一集的剧情当成作品简介塞进候选，退回本页后
      //    覆盖层那一行就成了分集描述。改读 playJSON 下发的 data.description（换片时同步更新）。
      var selfChannel = document.querySelector('#ninePlayIntroTemplate')
      var selfChannelText = ''
      try {
        if (selfChannel && selfChannel.content) {
          var tag = selfChannel.content.querySelector('.watch-tag.primary')
          if (tag) selfChannelText = tag.textContent || ''
        }
      } catch (e) {}
      swipeCandidateByURL[current] = {
        id: String(data.id || ''), title: data.title || '', playURL: current,
        // cate 必须带上：popstate 退回本页时是从 swipeCandidateByURL 里取这条就地搬回来的，
        // 缺了它这条自造候选会被 recommendationSwipeURLs 的同分类校验当成「判不出」丢掉。
        cate: swipeCate,
        detailURL: data.detailURL || '', poster: data.poster || '', duration: data.duration || '',
        description: data.description || '', channel: selfChannelText,
        sourceNovel: data.sourceNovel || null,
        // 作品级成品文案：epCount 首屏由 playJSON 直接下发（换片时 applyWorkChrome 会更新
        // data.epCount），其余四项从 DOM 反读 —— 服务端不会为「当前页自己」再下发一份候选。
        epCount: data.epCount || '', statusChip: selfText('[data-nine-status]'),
        yearText: selfText('[data-nine-year]'), infoMeta: selfText('.watch-info-meta'),
        score: selfText('.watch-score'),
        // 评论接口与条数必须带上：switchSwipeWork 会先清空评论列表再按 commentsEndpoint
        // 重拉，缺了它退回本页评论区就变成一片空白。
        commentsEndpoint: data.commentsEndpoint || '', commentTotal: data.commentTotal,
        startEp: curEp(), epSelectable: !!data.epSelectable, current: { n: curEp(), title: (data.current || {}).title || '' }, tracking: data.tracking,
        playBase: data.playBase || '', playbackEndpoint: data.playbackEndpoint || '',
        eps: Array.isArray(eps) ? eps.slice() : [], chrome: chromeTpl,
        // 选集补齐用的两项：本页的 eps 通常已是全量（SSR 直出当前作品的完整列表），
        // 但「换片过来、补齐请求还没回」的瞬间可能只有占位一条 —— 带上端点与真实集数，
        // 退回本页时还能再补一次，见 candidateEpsReady / fetchCandidateEps。
        epsEndpoint: data.epsEndpoint || '',
        epTotal: data.epTotal || (Array.isArray(eps) ? eps.length : 0),
      }
    }
    var q = readSwipeQueue() || { visited: [], forward: [] }
    // visited 现在只是「看过的去重集合」，不再承担后退指针（后退交给 history，见上面口径）。
    if (q.visited.indexOf(current) < 0) q.visited.push(current)
    // 当前这一条不该再出现在「还没看过的下一部」里。
    q.forward = q.forward.filter(function (u) { return u !== current })
    recommendationSwipeURLs().forEach(function (url) {
      if (url !== current && q.visited.indexOf(url) < 0 && q.forward.indexOf(url) < 0) q.forward.push(url)
    })
    if (q.visited.length > SWIPE_QUEUE_MAX) q.visited = q.visited.slice(-SWIPE_QUEUE_MAX)
    q.forward = q.forward.slice(0, SWIPE_QUEUE_MAX)
    writeSwipeQueue(q)
    return q
  }
  // crossWorkURL 只负责「下一部还没看过的作品」。
  // ⚠️ 原来它带 dir 参数、双向走 visited/index；后退方向已整个交给 history.back()，
  //    那套双向指针正是与系统返回键打架的来源，所以连参数一起删掉，杜绝再被误用。
  //
  // ╔══ 【为什么不是直接 shift 队头】优先挑「本页能就地换源」的那一条 ═══════════════════╗
  // ║ forward 存在 sessionStorage 里、**跨页面存活**；而 swipeCandidateByURL（带作品定位、  ║
  // ║ switchSwipeWork 能就地换源的那批）只覆盖**本次页面加载**的 SSR 候选，且换片时       ║
  // ║ data.swipeCandidates 不会刷新。于是队头往往是上一次页面加载攒下的旧 URL —— 本页     ║
  // ║ 拿不到它的作品元数据 → switchSwipeWork 返回 false → 整页跳降级 → seq 断层。            ║
  // ║ 这不是边角情况：一旦整页跳过一次，后面每一滑都在降级（队列里还压着上一部剧留下的     ║
  // ║ 二十来条），正是用户报的「滑到第二部之后回不去」最常见的来路。                      ║
  // ║ 改成先挑就地换源得了的那条，挑不到才回落队头：                                    ║
  // ║   · 降级次数大幅下降 —— 手势保住（有声自动播），history 也不会断层；               ║
  // ║   · 相关度反而更对：本页候选是「相对当前作品」的推荐流，比上一部剧的残余更贴题；     ║
  // ║   · 挑不中的旧 URL 仍留在队列原位，本页候选耗尽时照常轮到，一条都不会漏。           ║
  // ╚════════════════════════════════════════════════════════════════════════════════╝
  function crossWorkURL() {
    var q = buildSwipeQueue()
    if (!q) return ''
    var pick = 0
    for (var i = 0; i < q.forward.length; i++) {
      var cand = swipeCandidateByURL[q.forward[i]]
      if (cand && cand.current && cand.id) { pick = i; break }
    }
    var next = q.forward.splice(pick, 1)[0]
    if (!next) return ''
    if (q.visited.indexOf(next) < 0) q.visited.push(next)
    writeSwipeQueue(q)
    return next
  }

  // swipeHint 画面中央的短提示，两个用途：
  //   ① 边界反馈（已经是第一集 / 没有更多同类作品了）；
  //   ② 跨作品换片播报「下一部作品 · 剧名」（见 switchSwipeWork 里那段口径）。
  // 不用全站 toast：那个浮层挂在 body 顶部，H5 沉浸式满屏下会被播放器整块盖住，
  // 用户看不见 = 和「静默无响应」没区别。这里画在播放画面正中。
  // 同一时刻只有一条（后来的覆盖先前的、并重置 1400ms 计时），所以换片提示若被随后的
  // 播放失败提示盖掉是**预期行为** —— 那条信息更要紧。
  var hintEl = null
  var hintTimer = 0
  function swipeHint(msg) {
    if (!stage) { toast(msg); return }
    if (!hintEl) {
      hintEl = document.createElement('div')
      hintEl.className = 'nine-swipe-hint'
      hintEl.setAttribute('role', 'status')
      stage.appendChild(hintEl)
    }
    hintEl.textContent = msg
    hintEl.classList.add('show')
    clearTimeout(hintTimer)
    hintTimer = setTimeout(function () { if (hintEl) hintEl.classList.remove('show') }, 1400)
  }

  // goSwipe：dir=1 下一集/下一部（上滑），dir=-1 上一集（下滑）。
  function goSwipe(dir, skipInterlude) {
    if (!skipInterlude && typeof interlude !== 'undefined' && interlude.intercept(dir)) return
    var cur = curEp()
    if (dir < 0) {
      var pv = prevEpOf(cur)
      if (pv) {
        switchEpisode(pv, { play: true, gesture: true, trackingBehavior: 'ep_previous' })
        return
      }
      // ╔══ 【口径】下滑的「上一部」只有一个来源：浏览器 history ══════════════════════╗
      // ║ histDepth>0 表示「上一条 history 是本页 pushState 压进去的上一部作品」，才敢    ║
      // ║ back()；否则上一条是首页/频道页/搜索页，退过去等于把用户直接踢出播放页。       ║
      // ║                                                                              ║
      // ║ 所以「没走过就没有上一部」是**设计**，不是缺陷：本次浏览从哪一部进来，那一部    ║
      // ║ 就是这条时间线的起点，它下面什么都没有。用户从首页直接点进来后第一下就下滑，    ║
      // ║ 到边界是正确行为。                                                           ║
      // ║                                                                              ║
      // ║ ⚠️ 但「走过了却回不去」是真 bug，与上面那条是两码事：跨作品到达有两条路 ——      ║
      // ║   · 就地换源（switchSwipeWork 成功）→ 同一文档，histDepth 在内存里自然递增；    ║
      // ║   · 整页跳降级（拿不到现签源 → location.href）→ 落地页是全新文档、state 恒为    ║
      // ║     null，histDepth 会被清成 0，于是这里误判成「起点」。                       ║
      // ║   两条路都是用户口中的「从第一部到了第二部」，都必须回得去。整页跳那条靠         ║
      // ║   markHistHandoff / consumeHistHandoff 把 seq 交接到落地页（口径见那两个函数）， ║
      // ║   交接完仍旧只喂给下面这个 histDepth —— 后退出口依然只有 history.back() 一个。  ║
      // ╚══════════════════════════════════════════════════════════════════════════════╝
      //
      // 【为什么服务端不补一批 backward 候选】三条独立理由，缺一条都还能商量，三条叠一起
      // 就是「做不了，也不该做」：
      //   ① 数据模型里根本没有「之前」。swipeCandidates 来自 recommendPool，它开头就把
      //      当前作品自己 seen 掉，链是「同分类+同标签 hot desc → 同分类 hot desc」——
      //      这是一份**相对当前作品的推荐流**，不是当前作品身处其中的线性序列。
      //      硬要取「同分类里 hot_sum 比我高的几条」倒是能命中 idx_main_cate_status_hot，
      //      但那是**另一条排序轴**，与 forward 的标签相关度序不同源，等于随手换一部片子。
      //   ② 那样做出来的「上一部」是假的：用户没看过它，却被告知「回到了上一部」，
      //      再上滑又回不到原地。宁可到边界，也不骗用户。
      //   ③ 就算候选有了，pushState 也**落不了地**。pushState 只能追加：下滑压一条后
      //      histDepth 变正，紧接着的第二次下滑会命中上面那句 history.back() 弹回刚离开的
      //      那部，形成乒乓。要修就得给每条 history 记录带上方向、再在内存里维护整条
      //      trail 才能判断「物理上的前一条到底在我上面还是下面」—— 那正是 2026-09-02-039
      //      废掉的 visited/index 换了个马甲：**第二套后退状态**，与系统返回键必然打架
      //      （典型故障：用户按返回键走了、自建指针没动，再滑就跳到错的片子）。
      //      history 是唯一事实来源这条底线不能破，见上面 pushCrossWorkURL 那段口径。
      //
      // 【dx150 对照】不是「它屏多所以不容易撞边界」，是**同一行为**：它的播放页 feed 由
      // 服务端一次 SSR 出 9 屏（hgPlaySlides，1 当前 + 8 推荐），当前作品**恒定在第 0 屏**，
      // 前面一条都不留，已看过的（fromID / seenIDs）还被显式 skip 掉。第 0 屏继续下滑是
      // JS 拦下弹 toast「已经是第一条 / 已经是第一集」+ 把「上一部」按钮 disabled，
      // 既不 prepend 也不去请求上一部。也就是说它同样在**第一下下滑**就到边界。
      if (histDepth > 0) { history.back(); return }
      // 【文案】只说事实，不给做不到的引导。
      // 旧文案 '已经是第一集' 答非所问：分集剧停在第 1 集下滑时，用户想换的是**片**不是集，
      // 只说集号等于没回答「为什么没换片」。两条分支现在共用「没有上一部作品」这个后缀，
      // 与上滑那侧的边界文案 '没有更多同类作品了' 同一措辞家族（都说作品，不说集）。
      // 单集作品那条把 '暂无' 改成 '没有'：'暂' 读起来像数据没加载出来、等等会有，
      // 而这是结构性的「本次浏览起点之下没有内容」，不会变。
      swipeHint(data.epSelectable ? '已经是第一集，没有上一部作品' : '没有上一部作品')
      return
    }
    var nx = nextEpOf(cur)
    if (nx) {
      // 竖滑是明确的“切到下一条并播放”手势，不沿用点击选集的暂停态。
      switchEpisode(nx, { play: true, gesture: true, trackingBehavior: 'ep_next' })
      return
    }
    // 用户按过返回键、此刻停在历史中间：上滑应该**前进回刚才那部**，而不是从候选池里
    // 再抽一部新的（那会让「退一步再前进一步」回不到原地）。JS 查不到前进栈，
    // 靠 histDepth < histMaxSeq 判定；forward() 之后会走 popstate，复用同一条复位路径。
    if (histDepth < histMaxSeq) { history.forward(); return }
    var url = crossWorkURL()
    // 走到这里说明「下一集」已经没有了（nextEpOf 返回 0），现在找的是**下一部作品**，
    // 所以边界文案说的是换片、不是换集。而且候选被锁在当前分类内（滑动不跨分类），
    // 文案要把「同类」点出来，否则用户会以为全站没片了。
    if (!url) { swipeHint('没有更多同类作品了'); return }
    // 跨作品优先**就地换源**：保住用户手势 → 有声自动播（switchSwipeWork 内部会补 history）。
    // 缺少候选元数据才退回整页跳；那条路手势随页面卸载丢掉，靠 sessionStorage 一次性标记
    // 把「用户想播」带到落地页（bindMedia 里消费，且必须开 fallbackMuted 兜底）。
    if (!switchSwipeWork(url, { play: true })) {
      markAutoplayIntent()
      // 同 onEnded 那条降级路：整页跳的落地页 history.state 恒为 null，seq 只能靠
      // 一次性标记接力，不然「手动上滑到第二部」之后下滑同样回不去（用户实测的另一半）。
      markHistHandoff(url, histDepth + 1)
      window.location.href = url
    }
  }

  // bindSwipeNav 手势绑定：pointer 分支（真机）+ wheel 分支（**仅移动视口**）。
  //
  // wheel 那条必须锁死在 immersiveH5() 之内 —— 它在 2026-09-09 前没有任何 PC/移动
  // 分流，PC 用户滚轮一动就跳集、整页也滚不动（回调里 preventDefault），运营验收
  // 提出后曾被整段删除；但删掉后 DevTools 的 H5 模拟又完全滑不动（那里触控板产生的
  // 是 wheel 而不是 pointer/touch）。两边都要，就只能按视口分流，别再改回一刀切。
  //
  // 防误触三道闸（阈值口径抄 dx150 hg-play.js，那套参数是实机调过的）：
  //   1) 起手落点在链接/按钮/输入控件上 → 整段放弃（进度条、音量条、选集 chip 都在此列）；
  //   2) 位移不足 10px 不判方向；判定后要求 |dy| > |dx| * 1.2 才算竖滑，横滑直接放弃；
  //   3) 松手时 |dy| 要 ≥ 48px 才触发，且 520ms 内只认一次（连滑不会跳三集）。
  // 抽屉（选集/评论）打开时整体不响应：那时用户在跟列表交互，不是在看播放器。
  function swipeBlocked() {
    if (sheet && !sheet.hidden) return true
    if (commentSheet && !commentSheet.hidden) return true
    return false
  }
  function swipeSkipTarget(t) {
    if (!t || !t.closest) return true
    // 整屏素材通常整张是链接，允许从素材上竖滑，短点仍交给SDK原生链接。
    if (interlude.isOpen() && t.closest('[data-ssp-slot-key]') && !t.closest('button,input,textarea,select')) return false
    // `.player-topbar` 同上：节点已搬出画面（`.play-title-line`），这一项恒不命中，
    // 保留只是不想动这串被 assets_test.go 逐字断言的选择器。
    return !!t.closest('a,button,input,textarea,select,label,.player-controls,.player-topbar,.player-error,[role="slider"]')
  }
  function bindSwipeNav() {
    if (!stage) return
    var st = null
    var lock = 0
    stage.addEventListener('pointerdown', function (e) {
      clearSwipeClickGuard()
      if (e.isPrimary === false || (e.pointerType === 'mouse' && e.button !== 0)) return
      if (swipeBlocked() || swipeSkipTarget(e.target)) { st = null; return }
      st = { id: e.pointerId, x: e.clientX, y: e.clientY, vertical: false, decided: false,
        sspSlot: interlude.isOpen() ? e.target.closest('#nineInterlude [data-ssp-slot-key]') : null }
      if (stage.setPointerCapture && !interlude.isOpen()) {
        try { stage.setPointerCapture(e.pointerId) } catch (err) {}
      }
    })
    stage.addEventListener('pointermove', function (e) {
      if (!st || swipeBlocked()) return
      if (e.pointerId !== st.id) return
      var dx = e.clientX - st.x
      var dy = e.clientY - st.y
      if (!st.decided) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return
        st.decided = true
        st.vertical = Math.abs(dy) > Math.abs(dx) * 1.2
        if (!st.vertical) { st = null; return } // 横滑：留给浏览器（返回手势等）
      }
      // 判成竖滑后掐掉默认行为，避免下拉刷新/橡皮筋跟着动。
      if (e.cancelable) e.preventDefault()
    }, { passive: false })
    stage.addEventListener('pointerup', function (e) {
      if (!st) return
      if (e.pointerId !== st.id) return
      var dx = e.clientX - st.x
      var dy = e.clientY - st.y
      var vertical = st.vertical || (Math.abs(dy) > Math.abs(dx) * 1.2)
      st = null
      if (!vertical || swipeBlocked()) return
      if (Math.abs(dy) < 48) return
	  if (e.cancelable) e.preventDefault()
      var now = Date.now()
      if (now < lock) return
      lock = now + 520
      // pointerup 后浏览器可能立刻补一枚 click；一次性消费它，当前事件任务后自动失效，
      // 不会再吞掉用户滑完后下一次真实点击。
      armSwipeClickGuard()
      // 上滑（dy<0）= 下一条，下滑 = 上一条。对齐主流短视频手势。
      goSwipe(dy < 0 ? 1 : -1)
    })
    stage.addEventListener('pointercancel', function () { st = null })
    // 真实素材含原生图片链接，默认拖图会触发pointercancel，导致竖滑无法继续播放。
    // 只阻止从当前集间广告位开始的原生拖拽，短点仍交给SDK链接。
    stage.addEventListener('dragstart', function (e) {
      if (!st || !st.sspSlot || !interlude.isOpen() || !st.sspSlot.contains(e.target)) return
      if (e.cancelable) e.preventDefault()
    })

    // 移动视口下补一条 wheel 分支。
    //
    // 为什么需要它：DevTools 的 H5 模拟里，触控板/滚轮的纵向滚动生成的是 **wheel**，
    // 不是 pointer/touch —— 上面那套 pointer 手势在真机上工作正常，但在 DevTools
    // 手机模拟里完全滑不动，移动端切集根本没法调试。
    //
    // 为什么必须带视口判断：这段在 2026-09-09 前**没有任何 PC/移动分流**，
    // 于是 PC 用户滚轮一动就跳集、整页还滚不动（回调里有 preventDefault），
    // 运营验收提出后被整段删除；可一删 DevTools 手机模拟也跟着滑不动了。
    // 两边都要，就只能按视口分流 —— immersiveH5() 与 nine.css 的 650px 断点同源。
    //
    // 判据放在回调内部而不是绑定时：视口会在运行期变化（转屏、拖窗口、开关 DevTools
    // 模拟），绑定时只判一次会让切换之后的行为错到下一次刷新。
    //
    // 同一串 wheel 只切一次：180ms 内没有新事件才算下一次手势。
    var wheelTotal = 0
    var wheelDir = 0
    var wheelTriggered = false
    var wheelIdle = 0
    stage.addEventListener('wheel', function (e) {
      if (!immersiveH5()) return // PC 视口：滚轮永远只做页面滚动，绝不切集
      if (swipeBlocked() || swipeSkipTarget(e.target)) return
      var ay = Math.abs(e.deltaY)
      var ax = Math.abs(e.deltaX)
      if (ay < 2 || ay <= ax * 1.2) return
      if (e.cancelable) e.preventDefault()
      clearTimeout(wheelIdle)
      wheelIdle = setTimeout(function () {
        wheelTotal = 0
        wheelDir = 0
        wheelTriggered = false
      }, 180)
      if (wheelTriggered) return
      var dir = e.deltaY > 0 ? 1 : -1
      if (wheelDir && wheelDir !== dir) wheelTotal = 0
      wheelDir = dir
      wheelTotal += e.deltaY
      if (Math.abs(wheelTotal) < 72) return
      wheelTriggered = true
      wheelTotal = 0
      goSwipe(dir)
    }, { passive: false })
  }
  bindSwipeNav()

  // 首屏也预热一次「下一部」的选集列表。
  // SSR 直出的那一份未必就是本次浏览真正的下一部 —— forward 队列跨页面存活，
  // 队首候选可能早被滑过了，这时下一部另有其人，等滑到再取就晚了（用户会看见列表空一下）。
  // 放进 idle 回调，绝不与首屏起播和关键资源抢带宽；不支持就退回一个宽松的定时器。
  if (window.requestIdleCallback) {
    requestIdleCallback(function () { prefetchNextCandidateEps() }, { timeout: 4000 })
  } else {
    setTimeout(prefetchNextCandidateEps, 2000)
  }

  // 清屏观看：隐藏播放控件（nine.css 的 .player-shell.is-clean）。
  var elClean = $('nineCleanScreen')
  if (elClean && shell) {
    elClean.addEventListener('click', function () {
      var on = shell.classList.toggle('is-clean')
      elClean.setAttribute('aria-pressed', on ? 'true' : 'false')
    })
  }

  // ───────────────────────────── 简介展开 ─────────────────────────────

  var elDockIntro = $('nineDockIntro')
  if (elDockIntro) elDockIntro.addEventListener('click', function () { openSheet('intro') })

  var introBody = $('nineIntroBody')
  function toggleIntro(btn, expandLabel, collapseLabel) {
    if (!introBody || !btn) return
    var on = introBody.classList.toggle('expanded')
    btn.setAttribute('aria-expanded', on ? 'true' : 'false')
    var label = btn.firstChild
    if (label && label.nodeType === 3) label.nodeValue = on ? collapseLabel : expandLabel
    var icon = btn.querySelector('svg')
    if (icon) icon.classList.toggle('flip', on)
  }
  var elIntroToggle = $('nineIntroToggle')
  if (elIntroToggle) {
    elIntroToggle.addEventListener('click', function () { toggleIntro(elIntroToggle, '展开简介', '收起简介') })
  }
  // 覆盖层里简介右侧的「展开」按钮。
  //
  // 【踩过的坑】这里原来的移动端判断写成 `elDockIntro && 媒体查询`，把「是不是沉浸式 H5」
  // 错当成了「页面上有没有 #nineDockIntro」。而 #nineDockIntro 只有**魔改/美女这类单集频道**
  // 才渲染（nine-play.tpl 的 `{{if .epSelectable}}` 走的是 #nineDockEpisodes 选集按钮），
  // 于是分集短剧（/video/1001/1/ 这种）上 elDockIntro === null → 短路 → 掉进下面的桌面分支：
  // 给 #nineIntroBody 加 .expanded 再 scrollIntoView。可 ≤650px 时整块 `.watch-intro` 是
  // `display:none` 的（本文件「H5 沉浸式」那段），对一个不占位的节点展开 + 滚动，
  // 屏幕上一帧都不会变 —— 用户看到的就是「点了没反应」。按钮本身一直是可点的（能收到 click）。
  //
  // 【正确口径】沉浸式布局只由断点决定，与 dock 是选集还是作品信息无关，直接用 immersiveH5()。
  // openSheet('intro') 对两种频道都成立：抽屉的「选集」Tab 由 hasEpisodeTab 单独控制，
  // 分集频道打开后是「简介 / 选集 / 回家地址」三 Tab 且停在简介，正是这个按钮该给的结果。
  // （immersiveH5 是函数声明，在同一函数作用域里被提升；何况这里是点击时才执行。）
  var elOverlayMore = document.querySelector('.watch-overlay-sub-more')
  if (elOverlayMore) {
    elOverlayMore.addEventListener('click', function () {
      if (immersiveH5()) {
        openSheet('intro')
        return
      }
      if (!introBody) return
      introBody.classList.add('expanded')
      // 这个按钮自己的 aria-controls 指着 #nineIntroBody，展开后它的 aria-expanded 也要跟着改，
      // 否则读屏一直播报「已折叠」。桌面分支才有意义：H5 走的是抽屉，不是就地展开。
      elOverlayMore.setAttribute('aria-expanded', 'true')
      if (elIntroToggle) elIntroToggle.setAttribute('aria-expanded', 'true')
      introBody.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }

  // ─────────────────── 评论抽屉（H5 沉浸式布局下的评论入口）───────────────────
  //
  // 【背景】原型在 ≤650px 把 `.watch-page` 做成 `height:calc(100dvh - 64px) + overflow:hidden`
  // 的沉浸式满屏，并把简介/评论/侧栏整块 `display:none`（nine.css 与原型同一份规则）。
  // 于是播放器右侧竖排里那个「评论」按钮（`<a href="#watch-comments">`）指向的是一个
  // display:none 的锚点 —— 点了当然什么都不会发生。原型是静态 demo，它自己也没接。
  //
  // 【做法】沉浸式布局不能改（那是原型定的版式），所以评论按抖音那套走**底部抽屉**：
  // 把 SSR 出的**真实** `#watch-comments` 整块搬进一个挂在 body 下的遮罩里显示，关闭时
  // 搬回原位。搬 DOM 节点不会丢事件监听，所以下面那套评论提交/翻页/点赞的绑定一个字都不用动
  // （与另一路改动的交叉面为零）。复用 `.episode-sheet-backdrop` / `.episode-sheet` 这套
  // 已有的抽屉样式，不新造视觉。
  //
  // 【只在 ≤650px 拦截】651~1000px 之间评论区是正常可见、页面也能滚的，锚点本来就好用；
  // ≥1000px 连这个竖排按钮都不显示（nine.css `.player-controls .watch-rail{display:none}`）。
  var commentSection = document.getElementById('watch-comments')
  var commentSheet = null
  var commentHome = null // 抽屉关闭后把评论区放回哪儿（占位注释节点）
  function immersiveH5() {
    try { return window.matchMedia('(max-width:650px)').matches } catch (e) { return false }
  }
  function openCommentSheet() {
    if (!commentSection) return
    if (!commentSheet) {
      commentSheet = document.createElement('div')
      commentSheet.className = 'episode-sheet-backdrop nine-comment-backdrop'
      commentSheet.innerHTML =
        '<div class="episode-sheet nine-comment-sheet" role="dialog" aria-modal="true" aria-label="评论" tabindex="-1">' +
        '<div class="episode-sheet-head"><div><h2>评论</h2><p>' + esc(String(data.commentTotal || '')) + '</p></div>' +
        '<button type="button" aria-label="关闭评论"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-x" aria-hidden="true"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg></button></div>' +
        '<div class="episode-sheet-body nine-comment-sheet-body"></div></div>'
      commentSheet.addEventListener('click', function (e) {
        if (e.target === commentSheet || e.target.closest('.episode-sheet-head button')) closeCommentSheet()
      })
      document.body.appendChild(commentSheet)
      // 抽屉头部的副标题写实际条数（SSR 已经把总数渲在 .comment-header h2 > span 里）
      var totalEl = commentSection.querySelector('.comment-header h2 span')
      var sub = commentSheet.querySelector('.episode-sheet-head p')
      if (totalEl && sub) sub.textContent = '共 ' + totalEl.textContent.trim() + ' 条'
    }
    if (!commentHome) {
      commentHome = document.createComment('nine-comments-placeholder')
      commentSection.parentNode.insertBefore(commentHome, commentSection)
    }
    commentSheet.querySelector('.nine-comment-sheet-body').appendChild(commentSection)
    commentSheet.hidden = false
    commentSheet.style.display = 'flex'
    var box = commentSheet.querySelector('.episode-sheet')
    if (box) box.focus()
    document.addEventListener('keydown', onCommentSheetKey)
  }
  function closeCommentSheet() {
    if (!commentSheet) return
    commentSheet.style.display = 'none'
    commentSheet.hidden = true
    // 搬回原位：桌面断点下评论区仍然要在正常文档流里。
    if (commentHome && commentHome.parentNode && commentSection) {
      commentHome.parentNode.insertBefore(commentSection, commentHome)
    }
    document.removeEventListener('keydown', onCommentSheetKey)
  }
  function onCommentSheetKey(e) { if (e.key === 'Escape') closeCommentSheet() }
  Array.prototype.forEach.call(document.querySelectorAll('.watch-rail a[href="#watch-comments"]'), function (a) {
    a.addEventListener('click', function (e) {
      if (!immersiveH5() || !commentSection) return // 非沉浸式断点：让原生锚点滚动照常工作
      e.preventDefault()
      openCommentSheet()
    })
  })
  // 视口跨过 650px 断点时（旋转屏幕 / 桌面拖窗口）把抽屉收掉，避免评论区被留在遮罩里，
  // 而桌面版式那边空着一块。
  try {
    var mq = window.matchMedia('(max-width:650px)')
    var onMQ = function () { if (!mq.matches) closeCommentSheet() }
    if (mq.addEventListener) mq.addEventListener('change', onMQ)
    else if (mq.addListener) mq.addListener(onMQ)
  } catch (e) {}

  // ───────────────────────────── 评论区 ─────────────────────────────

  var form = $('nineCommentForm')
  var input = $('nineCommentInput')
  var counter = $('nineCommentCounter')
  var commentMin = form ? Number(form.getAttribute('data-min')) || 3 : 3
  var commentMax = form ? Number(form.getAttribute('data-max')) || 300 : 300

  if (form && input) {
    var submit = form.querySelector('button[type=submit]')
    input.addEventListener('input', function () {
      var len = input.value.trim().length
      if (counter) counter.textContent = len + '/' + commentMax
      if (submit) submit.disabled = len < commentMin || len > commentMax
    })
    form.addEventListener('submit', function (e) {
      e.preventDefault()
      var text = input.value.trim()
      if (text.length < commentMin) { toast('至少写 ' + commentMin + ' 个字'); return }
      if (!ensureLogin()) return
      if (submit) submit.disabled = true
      loadInteract(function (content) {
        content.commentVideo(data.id, text, null, interactionContext()).then(function (res) {
          input.value = ''
          if (counter) counter.textContent = '0/' + commentMax
          // 提交后**立即插进列表**，不必刷新。理由与自洽性见 insertMyComment 上方的注释；
          // toast 同步去掉「审核」字样——列表里都已经出现了，再说「审核通过后展示」反而矛盾。
          insertMyComment(res && res.id, text)
          toast('评论成功')
        }).catch(function () {
          toast('提交失败，请稍后重试')
          if (submit) submit.disabled = false
        })
      })
    })
  }

  // 「查看全部 N 条评论」：从第 2 页起追加，DOM 结构与 SSR 首屏逐字一致
  // （首屏与追加两处结构必须同源，否则版式会漂移）。
  var elMore = $('nineCommentMore')
  var elList = $('nineCommentList')
  // SSR 已渲染第 1 页；首次“查看全部”必须从第 2 页开始，否则只会拉到重复顶层评论。
  var commentPage = 2
  var likedCommentIDs = {}
  var touchedCommentLikes = {}
  // 头像底色不再由本文件自己算 —— 接口下发的 avatar_color 就是**已解析好的**最终色
  // （用户自选色 or 按 user_id 从色板派生，见 pkg/avatarcolor 与 api/video.go）。
  //
  // ⚠️ 改造前这里是一份 6 色硬编码色板 `AVATARS[seed % 6]`，与服务端 SSR 首屏的色板
  // 各写各的；一旦两边不同步，就会出现「首屏 6 条一个色，点『查看全部』翻出来的
  // 同一个人换了色」。删掉副本、只认接口值，那类漂移从根上没了。
  var AVATAR_FALLBACK = '#8C8C8C' // 接口没给色时的中性灰（老响应/异常兜底，正常不会走到）
  // 只放行 #RRGGBB：这个值要拼进 style 属性，含引号就能越界出去。
  // 服务端已用色板白名单兜过一道，这里是纵深防御，不依赖上游。
  var HEX_RE = /^#[0-9A-Fa-f]{6}$/
  function avatarBg(item) {
    var c = String((item && item.avatar_color) || '')
    return HEX_RE.test(c) ? c : AVATAR_FALLBACK
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
    })
  }
  // replyQuoteHTML 一条嵌套回复的引用卡（与 SSR layouts/nine-play.tpl 那行 blockquote 逐字一致）。
  // commentHTML 与「回复提交后的乐观插入」（appendMyReply）共用它 —— 两处各写一份迟早会漂移，
  // 那表现就是「刚回复的那条和刷新后那条长得不一样」。
  function replyQuoteHTML(reply, parentName) {
    var replyName = reply.nickname || reply.username || reply.author || '匿名用户'
    return '<blockquote class="buzz-comment-quote' + (reply.pending ? ' pending' : '') +
      '" data-video-reply-id="' + esc(reply.id) + '"><header><b>' +
      esc(replyName) + ' 回复 ' + esc(parentName) + '</b></header><p>' +
      esc(reply.text || reply.comment_text || '') + '</p></blockquote>'
  }

  // item.pending / reply.pending = 「这条是**你自己**发的、还没过审」——
  // 来源有两处，形态完全一样：服务端 per-uid 下发（ListMyPendingByVideo，不进 hotcache），
  // 以及本页刚提交后的乐观插入（insertMyComment / appendMyReply）。
  // 渲染口径必须与 SSR（layouts/nine-play.tpl）逐字一致：
  //   · 待审评论**不出 footer** —— 它点不了赞也回复不了（服务端只放行 status=1），
  //     渲染出来就是一排「点了报错」的按钮，还会被 visibleCommentIDs 捎进水合请求；
  //   · 待审回复仍复用 .buzz-comment-quote.pending 这个已有样式类，不新造。
  //
  // ⚠️ 2026-09-11 运营验收：去掉「审核中」角标（原来的 PENDING_BADGE 常量已删）——
  //    「用户发布评论后这个审核中可以不展示，这样会提高用户的评论参与度」。
  //    本人看到的自己那条从此**看起来就是已发布**；底层机制一个字没动（仍是 status=0
  //    待审、别人看不见、过审后才对所有人展示）。
  // ⚠️ pending 这个判断**必须留着**：上面那条「不出 footer」的规则还靠它。
  function commentHTML(item) {
    var name = item.nickname || item.username || item.author || '匿名用户'
    // API 正常返回整数，输出边界仍收敛异常缓存/响应类型，避免把赞数当作 HTML。
    var likes = Number(item.likes)
    likes = isFinite(likes) ? Math.max(0, Math.floor(likes)) : 0
    var liked = !!likedCommentIDs[String(item.id)]
    var pending = !!item.pending
    var replies = Array.isArray(item.reply_list) ? item.reply_list : []
    var replyHTML = replies.map(function (reply) {
      return replyQuoteHTML(reply, name)
    }).join('')
    if (replyHTML) replyHTML = '<div class="buzz-comment-quotes">' + replyHTML + '</div>'
    var footHTML = pending ? '' :
      '<footer><button type="button" class="nine-comment-like' + (liked ? ' liked' : '') + '" data-comment-id="' + esc(item.id) + '" aria-pressed="' + (liked ? 'true' : 'false') + '" aria-label="点赞 ' + esc(name) + ' 的评论">' +
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-heart" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"></path></svg>' +
      '<span class="nine-comment-like-count">' + likes + '</span></button>' +
      '<button type="button" class="nine-comment-reply" data-comment-id="' + esc(item.id) + '" data-reply-name="' + esc(name) + '" aria-expanded="false" aria-controls="reply-' + esc(data.id) + '-' + esc(item.id) + '" aria-label="回复 ' + esc(name) + '">' +
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-message-circle" aria-hidden="true"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"></path></svg>回复</button></footer>'
    return '<article class="comment-item"' + (pending ? ' data-pending="1"' : '') + '>' +
      '<span class="comment-avatar" style="background:' + avatarBg(item) + '">' + esc(name.slice(0, 1)) + '</span>' +
      '<div class="comment-main"><header><b>' + esc(name) + '</b>' +
      '<time>' + esc(item.time || item.created_at || '') + '</time></header>' +
      '<p>' + esc(item.text || item.comment_text || '') + '</p>' +
      footHTML + replyHTML + '</div></article>'
  }

  // ── 提交后立即显示自己那条（评论 + 回复），不必刷新 ──
  //
  // 【2026-09-11】评论仍然走审核（status=0），但**提交后立即乐观插入**是自洽的：
  //   · 服务端会 per-uid 下发本人的待审评论（ListMyPendingByVideo，不进任何共享缓存），
  //     SSR 首屏也照样合入（nine_play.go 的 ninePlayMergeMyPending）——
  //     **刷新后本人仍然看得见自己那条**，不存在「插了又消失」；
  //   · 2026-09-11 运营验收已去掉「审核中」角标，本人看到的自己那条看起来就是已发布。
  // 所以「插入 → 刷新 → 那条还在」三者一致，toast 也跟着改成中性的「评论成功 / 回复成功」。
  //
  // ⚠️ 插入的那条**必须 pending:true**：待审评论不出 footer（点不了赞也回复不了，
  //    服务端只放行 status=1），也因此不会被 visibleCommentIDs 捎进水合请求。
  // ⚠️ 审核机制一个字没动：别人（含游客）依旧看不到这条；评论计数（SSR 只算 status=1）
  //    刻意不动，与刷新后保持一致。
  // ⚠️ 不会与「查看全部」重影：服务端只把本人待审并进**第一页**，而那颗按钮固定从第 2 页起拉。
  // 与 /posts/{id}/ 的 modules/nine-comments.js 是同一套解法，两页口径必须一致。

  // withMine 取当前账号的「昵称 + 头像色」。
  // ⚠️ 不能写死「我」：插入时显示「我」、刷新后变成真实昵称，那是把「刷新又消失」
  //    换成了「刷新又改名」，同样自相矛盾。宁可慢 100ms 也不要显示错的名字。
  // NineAuth.me() 内部有 promise 缓存（本页 hydrateWithMe 已经调过一次），这里基本是即时回调；
  // whenNineAuth 那层等待不能省 —— nine-auth 由本文件另一条 require 异步加载。
  // ⚠️ 用 avatar_color_resolved（自选优先、否则按 uid 派生，见 api/account.go），
  //    与评论接口/SSR 下发的颜色同源同算法，刷新前后不会变色。
  function withMine(cb) {
    whenNineAuth(function () {
      if (!window.NineAuth || !window.NineAuth.me) { cb(null); return }
      window.NineAuth.me().then(function (u) { cb(u || null) }).catch(function () { cb(null) })
    })
  }

  // insertMyComment 把刚提交的评论插到列表**顶部** —— 列表按 c.id DESC 排（最新在上，
  // 见 video_public_comment_repository.go），服务端合并待审时也是置顶，方向一致。
  function insertMyComment(id, text) {
    if (!elList) return
    withMine(function (u) {
      var color = String((u && (u.avatar_color_resolved || u.avatar_color)) || '')
      elList.insertAdjacentHTML('afterbegin', commentHTML({
        id: id || '',
        nickname: (u && (u.nickname || u.username)) || '我',
        avatar_color: HEX_RE.test(color) ? color : '',
        // time 直接给「刚刚」：与 SSR 的 nineRelTimeText「<1 分钟 → 刚刚」同档，
        // 刷新前后看到的是同一句话。
        time: '刚刚',
        text: text,
        likes: 0,
        pending: true,
        reply_list: [],
      }))
    })
  }

  // appendMyReply 把刚提交的回复挂到父评论下的 .buzz-comment-quotes 里（没有就现建，
  // 结构与 SSR layouts/nine-play.tpl 逐字一致：容器在 .comment-main 内、footer 之后）。
  // ⚠️ 调用前必须先把回复输入框摘掉，否则 appendChild 出来的容器会落在输入框后面，
  //    与 SSR 的节点次序对不上。
  function appendMyReply(item, parentName, id, text) {
    var main = item && item.querySelector('.comment-main')
    if (!main) return
    withMine(function (u) {
      var quotes = main.querySelector('.buzz-comment-quotes')
      if (!quotes) {
        quotes = document.createElement('div')
        quotes.className = 'buzz-comment-quotes'
        main.appendChild(quotes)
      }
      var rid = String(id || '')
      // 去重：同一条已经在页面上就不再插第二遍（重复提交兜底）。
      if (rid && quotes.querySelector('[data-video-reply-id="' + rid + '"]')) return
      quotes.insertAdjacentHTML('beforeend', replyQuoteHTML({
        id: rid,
        nickname: (u && (u.nickname || u.username)) || '我',
        text: text,
        pending: true,
      }, parentName))
    })
  }

  function paintCommentLike(btn, on, count) {
    btn.setAttribute('aria-pressed', on ? 'true' : 'false')
    btn.classList.toggle('liked', on)
    var n = btn.querySelector('.nine-comment-like-count')
    if (n && count !== undefined) n.textContent = String(Math.max(0, Number(count) || 0))
  }

  // visibleCommentIDs 当前评论列表里所有带 id 的点赞按钮（去重），随水合请求一起发给服务端。
  function visibleCommentIDs() {
    var ids = []
    var seen = {}
    if (!elList) return ids
    Array.prototype.forEach.call(elList.querySelectorAll('.nine-comment-like[data-comment-id]'), function (btn) {
      var id = String(btn.getAttribute('data-comment-id') || '')
      if (!id || seen[id]) return
      seen[id] = true
      ids.push(id)
    })
    return ids
  }

  // hydrateCommentLikes 一次请求校正两样东西：「我赞没赞过」+「一共几个赞」。
  //
  // ⚠️【赞数为什么不能只靠 SSR 直出】播放页首屏评论块整块进 hotcache
  // （nine:play:comments:v2:{id}，Warm 档），赞数是跟着这块缓存一起冻住的。
  // 用户点完赞刷新，服务端直出的还是点赞前那份快照 —— 画面就成了
  // 「心是实心的（个人态由本函数实时水合）、计数却没变」这种自相矛盾。
  // 不选「点赞后失效整块缓存」是因为评论点赞属高频动作，热门作品会被反复打穿缓存；
  // 让真实计数跟着这条**本来就要发**的水合请求回来，零额外往返、也不动缓存。
  // 与 /posts/{id}/ 的 modules/nine-comments.js 是同一套解法，两页口径必须一致。
  function hydrateCommentLikes(content) {
    if (!hasToken() || !content || !content.listMyVideoCommentLikes || !elList) return
    content.listMyVideoCommentLikes(data.id, visibleCommentIDs()).then(function (res) {
      var ids = (res && res.ids) || []
      likedCommentIDs = {}
      ids.forEach(function (id) { likedCommentIDs[String(id)] = true })
      var counts = (res && res.counts) || {}
      Array.prototype.forEach.call(elList.querySelectorAll('.nine-comment-like[data-comment-id]'), function (btn) {
        var id = String(btn.getAttribute('data-comment-id'))
        // 用户本次亲手点过的不动：toggle 响应比这次水合更新，覆盖回去就是「数字自己跳回旧值」。
        if (touchedCommentLikes[id]) return
        // 服务端对请求过的每个 id 都显式回值（0 赞也回 0），键在就照抄；
        // 键不在（「查看全部」之后追加的那批，本就来自未缓存的实时接口）只改选中态。
        var has = Object.prototype.hasOwnProperty.call(counts, id)
        paintCommentLike(btn, !!likedCommentIDs[id], has ? counts[id] : undefined)
      })
    }).catch(function () {})
  }
  loadInteract(hydrateCommentLikes)
  if (elMore && elList) {
    elMore.addEventListener('click', function () {
      elMore.disabled = true
      var url = (data.commentsEndpoint || '') + '?page=' + commentPage + '&size=20'
      fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(function (r) { return r.json() })
        .then(function (res) {
          var list = (res && res.data && (res.data.list || res.data.items)) || []
          if (!list.length) { elMore.parentNode.remove(); return }
          // 去重仍按点赞按钮上的 id 收集（SSR 的 `<article class="comment-item">` 身上没有 id）。
          // 待审评论不渲染点赞按钮、因而不在 known 里 —— 这不构成重影：
          // 服务端只把本人待审并进**第一页**，而本按钮固定从第 2 页起拉，两者不相交。
          var known = {}
          Array.prototype.forEach.call(elList.querySelectorAll('.nine-comment-like[data-comment-id]'), function (b) {
            known[String(b.getAttribute('data-comment-id'))] = true
          })
          list = list.filter(function (item) { return !known[String(item.id)] })
          commentPage += 1
          elList.insertAdjacentHTML('beforeend', list.map(commentHTML).join(''))
          elMore.disabled = false
          elMore.setAttribute('aria-expanded', 'true')
        })
        .catch(function () { elMore.disabled = false; toast('评论加载失败') })
    })
  }
  if (elList) {
    elList.addEventListener('click', function (e) {
      var btn = e.target.closest('.nine-comment-like')
      if (btn) {
        if (!ensureLogin() || btn.disabled) return
        var on = btn.getAttribute('aria-pressed') !== 'true'
        var commentID = String(btn.getAttribute('data-comment-id'))
        touchedCommentLikes[commentID] = true
        var countEl = btn.querySelector('.nine-comment-like-count')
        var oldCount = Number(countEl && countEl.textContent) || 0
        var nextCount = Math.max(0, oldCount + (on ? 1 : -1))
        btn.disabled = true
        paintCommentLike(btn, on, nextCount)
        loadInteract(function (content) {
          if (!content.likeVideoComment) { btn.disabled = false; paintCommentLike(btn, !on, oldCount); return }
          content.likeVideoComment(btn.getAttribute('data-comment-id'), on).then(function (res) {
            btn.disabled = false
            var serverOn = res && typeof res.liked === 'boolean' ? res.liked : on
            var serverCount = res && res.likes !== undefined ? res.likes : nextCount
            likedCommentIDs[commentID] = serverOn
            paintCommentLike(btn, serverOn, serverCount)
          }).catch(function () {
            btn.disabled = false
            paintCommentLike(btn, !on, oldCount)
            toast('评论点赞失败，请稍后重试')
          })
        })
        return
      }
      var reply = e.target.closest('.nine-comment-reply')
      if (!reply) return
      if (!ensureLogin()) return
      var name = reply.getAttribute('data-reply-name')
      if (!name) {
        var item = reply.closest('.comment-item')
        var author = item && item.querySelector('.comment-main > header > b')
        name = author ? author.textContent.trim() : ''
      }
      var item = reply.closest('.comment-item')
      if (!item) return
      var boxID = reply.getAttribute('aria-controls')
      var old = boxID ? document.getElementById(boxID) : null
      Array.prototype.forEach.call(elList.querySelectorAll('.reply-box'), function (box) {
        if (box !== old) box.remove()
      })
      Array.prototype.forEach.call(elList.querySelectorAll('.nine-comment-reply[aria-expanded="true"]'), function (b) {
        if (b !== reply) b.setAttribute('aria-expanded', 'false')
      })
      if (old) {
        old.remove()
        reply.setAttribute('aria-expanded', 'false')
        return
      }
      var box = document.createElement('form')
      box.className = 'reply-box'
      box.id = boxID
      box.innerHTML = '<input type="text" minlength="3" maxlength="200" placeholder="回复 ' + esc(name || '该用户') + '…" aria-label="回复内容">' +
        '<button type="submit">提交回复</button>'
      item.querySelector('.comment-main').appendChild(box)
      reply.setAttribute('aria-expanded', 'true')
      var replyInput = box.querySelector('input')
      var replySubmit = box.querySelector('button')
      box.addEventListener('submit', function (event) {
        event.preventDefault()
        var text = replyInput.value.trim()
        if (text.length < 3) { toast('回复至少写 3 个字'); return }
        if (text.length > 200) { toast('回复最多 200 个字'); return }
        replySubmit.disabled = true
        loadInteract(function (content) {
          content.commentVideo(data.id, text, reply.getAttribute('data-comment-id'), interactionContext()).then(function (res) {
            reply.setAttribute('aria-expanded', 'false')
            // 先摘输入框、再插引用卡：这样 .buzz-comment-quotes 才落在 SSR 的位置上
            //（.comment-main 内 footer 之后），而不是跟在输入框后面。
            box.remove()
            appendMyReply(item, name || '该用户', res && res.id, text)
            toast('回复成功')
          }).catch(function () {
            replySubmit.disabled = false
            toast('回复提交失败，请稍后重试')
          })
        })
      })
      setTimeout(function () { replyInput.focus() }, 0)
    })
  }

  // ───────────────────────────── 收藏 / 分享 / 追更 ─────────────────────────────
  //
  // ⚠️ 产品口径：**本站视频只有「收藏」，没有「点赞」这个功能。**
  //    2026-09-02 之前右侧操作条那颗心挂的是 #nineRailLike、调的是 content.likeVideo
  //    （写 sq_video_like），是彻头彻尾的功能定位错误 —— 这颗按钮在产品定义上一直就是收藏入口。
  //    现在整体改为收藏，图标也从心换成描边星。别再改回去。
  // ⚠️ 图标口径全站固定：**星=收藏，心=点赞/赞同**。本页同屏有三处：右侧操作条（星，收藏）、
  //    抽屉底部（星，收藏）、评论区赞同（心，sq_video_comment_like —— 那是独立的真实功能，不动）。
  //
  // ⚠️ 收藏有**两个入口**：右侧操作条 #nineRailFavorite 与详情抽屉底部 #nineSheetFavorite。
  //    两者共享下面这一份 favoriteOn / favoriteCount，绘制只走 paintFavorite、动作只走
  //    toggleFavorite —— 点任意一个，另一个的选中态与计数立刻跟着变。
  //    历史上这里是两套独立状态（rail 走点赞、抽屉走收藏），才会出现「同一部剧两个按钮各说各话」。
  // ⚠️ 首屏「我收没收藏」**必须靠水合**，不能信模板：播放页整块进共享缓存，
  //    per-uid 状态直出会把一个人的收藏态发给所有人，所以 tpl 里 aria-pressed 恒写死 "false"。
  //    收藏**总数**是全站共享事实，SSR 直出没问题（data-favorite-count）。

  var elRailFav = $('nineRailFavorite')
  var favoriteBusy = false
  var favoriteOn = false
  var favoriteCount = elRailFav ? Math.max(0, parseInt(elRailFav.getAttribute('data-favorite-count'), 10) || 0) : 0
  function formatFavoriteCount(count) {
    count = Math.max(0, parseInt(count, 10) || 0)
    if (count < 10000) return String(count)
    var wan = Math.round(count / 1000) / 10
    return String(wan).replace(/\.0$/, '') + '万'
  }
  // paintFavorite 是两个入口**唯一**的绘制口，一次把 rail 与抽屉底部都刷了。
  // count 省略时只改选中态、计数原样保留 —— 水合就是这么用的（me() 只回吐「我收没收藏」，不回吐总数）。
  var paintFavorite = function (on, count) {
    favoriteOn = !!on
    if (count !== undefined && count !== null) favoriteCount = Math.max(0, parseInt(count, 10) || 0)
    if (elRailFav) {
      elRailFav.setAttribute('aria-pressed', favoriteOn ? 'true' : 'false')
      elRailFav.classList.toggle('active', favoriteOn)
      elRailFav.setAttribute('data-favorite-count', String(favoriteCount))
      var countEl = elRailFav.querySelector('i')
      if (countEl) countEl.textContent = formatFavoriteCount(favoriteCount)
    }
    // 抽屉是延迟建的（第一次展开才 appendChild），拿不到就是还没建 —— 展开时 openSheet 会补刷。
    var sheetBtn = $('nineSheetFavorite')
    if (sheetBtn) {
      sheetBtn.setAttribute('aria-pressed', favoriteOn ? 'true' : 'false')
      sheetBtn.classList.toggle('active', favoriteOn)
      var sheetLabel = sheetBtn.querySelector('span')
      if (sheetLabel) sheetLabel.textContent = favoriteOn ? '已收藏' : '收藏'
    }
  }
  // toggleFavorite 是两个入口**唯一**的动作口，接口固定 content.collectVideo
  // （POST/DELETE /api/videos/:id/collect），与详情页收藏、抽屉底部收藏是同一条 —— 别另造。
  function toggleFavorite() {
    if (favoriteBusy) return
    if (!ensureLogin()) return
    var wasOn = favoriteOn
    var wasCount = favoriteCount
    var next = !wasOn
    favoriteBusy = true
    paintFavorite(next, Math.max(0, wasCount + (next ? 1 : -1)))
    loadInteract(function (content) {
      if (!content.collectVideo) { favoriteBusy = false; paintFavorite(wasOn, wasCount); return }
      content.collectVideo(data.id, next, interactionContext()).then(function (res) {
        favoriteBusy = false
        // 服务端回吐真实总数就以它为准（多端并发收藏时本地 ±1 会越猜越偏）；没回吐则保留乐观值。
        if (res && res.count !== undefined && res.count !== null) paintFavorite(next, res.count)
        toast(next ? '已收藏' : '已取消收藏')
      }).catch(function () {
        favoriteBusy = false
        paintFavorite(wasOn, wasCount) // 回滚：选中态与计数一起退回点击前
        toast('操作失败，请稍后重试')
      })
    })
  }
  if (elRailFav) elRailFav.addEventListener('click', toggleFavorite)

  var elShare = $('nineRailShare')
  if (elShare) {
    elShare.addEventListener('click', function () {
      if (dramaTracker) dramaTracker.action('ep_share')
      var url = window.location.href
      if (navigator.share) { navigator.share({ title: document.title, url: url }).catch(function () {}); return }
      if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(function () { toast('链接已复制') }).catch(function () {})
      }
    })
  }

  // 抽屉底部收藏没有自己的实现：它与右侧操作条是**同一个业务动作的两个入口**，
  // 状态、绘制、请求全部走上面的 favoriteOn / paintFavorite / toggleFavorite。
  // （曾经这里有一套独立的 paintSheetFavorite/toggleSheetFavorite，而 rail 那边走的是点赞 ——
  //   两套状态同屏必然打架，2026-09-02 合并掉，别再拆回去。）

  // ── 追更（服务端订阅 sq_video_subscribe）──
  //
  // ⚠️ 三条铁律，改前先看清楚。**本段在 2026-09-02 被整段重写**：旧版说的是纯本地实现，
  //    那套口径已经作废，别照着旧注释改回去。
  //
  //   1) **发请求**，走 /api/videos/:id/subscribe（POST 追更 / DELETE 取消）。
  //      旧实现只写 localStorage `9pm:follows`，把「追更那一刻的集数」当成「平台最新集数」
  //      存本地 —— 作品之后真更新了也不会变，铃铛的「N 新」永远是个死数（用户实测原话
  //      「像写死的」）。未读数现在由服务端 `episode_count - known_ep` 实时算。
  //      更早还有一次错调 content.collectVideo（收藏接口）的历史：点「追更」实际在加收藏。
  //      两个坑都别再踩：既不要写本地，也不要接错接口。
  //   2) **必须 ensureLogin**。产品决策：未登录不能追更（记录要跟着账号走），
  //      与详情页 modules/nine-detail.js 的 bindSubscribe、与收藏完全同口径。
  //      旧注释写的「不加 ensureLogin，否则会出现详情页能追、播放页要登录的分叉」——
  //      那是本地实现时代的结论，现在两边都要登录，分叉不存在。
  //   3) 初始态从 /api/account/me 的 `subscriptions.video_ids` 水合，**不信模板**：
  //      nine-play.tpl 的 aria-pressed 写死 "false"（播放页是共享缓存，不能带用户态）。
  //
  // ⚠️ 可重入（为「同剧切集就地换源、不整页跳」准备）：追更态只与 **data.id（作品）** 绑定，
  //    与集号无关。切集时这块什么都不用做 —— 别在切集回调里重置或重新拉它。
  var elSubscribe = $('nineSubscribe')
  if (elSubscribe) {
    var subscribeBusy = false
    var paintSubscribe = function (on) {
      elSubscribe.setAttribute('aria-pressed', on ? 'true' : 'false')
      elSubscribe.classList.toggle('active', on)
      var label = elSubscribe.querySelector('.btn-label')
      if (label) label.textContent = on ? '已追更' : '追更'
      var sheetBtn = $('nineSheetSubscribe')
      if (sheetBtn) {
        sheetBtn.setAttribute('aria-pressed', on ? 'true' : 'false')
        sheetBtn.classList.toggle('active', on)
        var sheetLabel = sheetBtn.querySelector('span')
        if (sheetLabel) sheetLabel.textContent = on ? '已追更' : '追更'
      }
    }
    elSubscribe.addEventListener('click', function () {
      if (subscribeBusy) return
      if (!ensureLogin()) return
      var was = elSubscribe.classList.contains('active')
      var next = !was
      subscribeBusy = true
      paintSubscribe(next) // 乐观更新
      // seen_ep 带上当前集号：播放页天然知道「看到第几集」，服务端据此出
      // 「看到第 N 集 / 从第 N+1 集继续看」的文案，省得用户追更后还显示「还没开始看」。
      apiSend(
        '/api/videos/' + encodeURIComponent(String(data.id)) + '/subscribe',
        next ? 'POST' : 'DELETE',
        next ? { seen_ep: parseInt(data.startEp, 10) || 0 } : undefined
      )
        .then(function () {
          subscribeBusy = false
          toast(next ? '已追更，有新集时会在顶部铃铛提醒' : '已取消追更')
        })
        .catch(function (err) {
          subscribeBusy = false
          paintSubscribe(was) // 回滚
          if (!err || err.kind !== 'auth') toast((err && err.msg) || '操作失败，请稍后再试')
        })
    })
  }

  // ─────────────────── 登录态水合：收藏 + 追更（**一次 me() 全包**）───────────────────
  //
  // 播放页此前**完全没有水合**：模板里 #nineRailFav / #nineSubscribe 的 aria-pressed 写死
  // "false"（本页是共享缓存，不能带用户态），于是已收藏/已追更的作品进播放页仍显示未选中，
  // 用户点一下反而变成"取消"。详情页早就有这套（modules/nine-detail.js），播放页漏了。
  //
  // ⚠️ 收藏与追更**必须共用一次 /api/account/me**：me() 内部有 promise 缓存，各写各的
  //    也只会发一次；但写成两处调用，将来有人改成 me(true) 强刷时就变成两次请求了。
  //    统一在这里取一次、分发给两个按钮，意图更明确。
  // ⚠️ 可重入（为「同剧切集就地换源」准备）：收藏与追更都是**作品级**状态，
  //    同一部剧切集时不变 —— 切集回调里不要再调这个函数，也不要重置按钮态。
  //    将来若出现跨作品的就地切换，把 data.id 作为入参传进来即可，逻辑本身不依赖页面生命周期。
  function dropHydrating() {
    if (elRailFav) elRailFav.removeAttribute('data-hydrating')
    if (elSubscribe) elSubscribe.removeAttribute('data-hydrating')
  }
  // whenNineAuth 等 modules/nine-auth 就绪后回调。
  // ⚠️ 这一步不能省：nine-auth 由**本文件另一条 require**（文件头那条）异步加载，
  //    主链回调执行时 window.NineAuth 多半还不存在。早先直接同步判断的写法会让水合
  //    静默走进降级分支 —— 表现就是「已收藏的作品进播放页还是空心」，与改之前一模一样。
  //    等不到（2s 上限，例如模块加载失败）就摘遮罩收工，绝不把按钮永久锁死。
  function whenNineAuth(cb, tries) {
    tries = tries || 0
    if (window.NineAuth && window.NineAuth.me) { cb(); return }
    if (tries > 100) { cb(); return }
    setTimeout(function () { whenNineAuth(cb, tries + 1) }, 20)
  }

  function hydrateUserState() {
    // 未登录：SSR 的默认态就是正确的，**不发请求**（发了必然 401，还会白弹登录框）。
    if (!hasToken()) {
      dropHydrating()
      return
    }
    whenNineAuth(function () { hydrateWithMe() })
  }

  function hydrateWithMe() {
    if (!window.NineAuth || !window.NineAuth.me) {
      dropHydrating()
      return
    }
    window.NineAuth.me().then(function (u) {
      // 无论拿没拿到（会话过期时 u=null），都要摘遮罩，否则按钮永远灰着点不动。
      dropHydrating()
      if (!u) return
      var mine = form && form.querySelector('.comment-avatar.mine')
      if (mine) {
        var mineName = String(u.nickname || u.username || '我')
        mine.textContent = Array.from(mineName)[0] || '我'
        var mineColor = String(u.avatar_color_resolved || u.avatar_color || '')
        if (HEX_RE.test(mineColor)) mine.style.background = mineColor
      }
      // 收藏个人态：只认 favorite_video_ids（sq_video_collect）。
      // like_video_ids 是历史点赞数据，本站视频没有点赞功能，一律不看 —— 一次 paintFavorite
      // 同时把右侧操作条与抽屉底部两个入口都刷成同一个态。
      var favoriteIds = (u.interactions && u.interactions.favorite_video_ids) || []
      paintFavorite(favoriteIds.some(function (x) { return String(x) === String(data.id) }))
      var subIds = (u.subscriptions && u.subscriptions.video_ids) || []
      if (elSubscribe) paintSubscribe(subIds.some(function (x) { return String(x) === String(data.id) }))
    }).catch(dropHydrating)
  }
  hydrateUserState()

  // ───────────────────────────── 相关推荐换一批 ─────────────────────────────

  var elReco = $('nineRecoList')
  var elRecoRefresh = $('nineRecoRefresh')
  if (elReco && elRecoRefresh) {
    var groups = []
    Array.prototype.forEach.call(elReco.children, function (li) {
      var g = Number(li.getAttribute('data-group')) || 0
      if (groups.indexOf(g) < 0) groups.push(g)
    })
    var groupIdx = 0
    elRecoRefresh.addEventListener('click', function () {
      groupIdx = (groupIdx + 1) % groups.length
      var target = groups[groupIdx]
      Array.prototype.forEach.call(elReco.children, function (li) {
        li.hidden = Number(li.getAttribute('data-group')) !== target
      })
      var counterEl = $('nineRecoCounter')
      if (counterEl) counterEl.textContent = (groupIdx + 1) + '/' + groups.length
      elRecoRefresh.setAttribute('aria-label', '换一批相关推荐（共 ' + groups.length + ' 组，当前第 ' + (groupIdx + 1) + ' 组）')
    })
  }

  // 初次不重绘 chips：SSR 已经出好当前分段（含 h5-hide 窗口），
  // renderChips 只在切分段 / 切正倒序时用 —— 首屏重绘等于白扔一次 DOM 写入。
  if (host && data.id) {
    var initialAutoplay = pendingAutoplay
    pendingAutoplay = false
    playbackSession = playback.bind({
      mount: host,
      preserveMount: true,
      stopOnLoad: true,
      autoplay: initialAutoplay,
      load: function () {
        cancelPendingPlay()
        return playback.episode(data.id, curEp())
      },
      error: function () { showError(true, '播放地址暂不可用，请点击重新加载。') },
      validate: function (response) {
        if (!response.streams || !response.streams.main) throw new Error('播放地址为空')
      },
      create: function (response) {
        var streams = response.streams || {}
        if (!streams.main) throw new Error('播放地址为空')
        var n = Number(response.n) || curEp()
        var meta = epAt(n) || {}
        var previous = data.current && Number(data.current.n) === n ? data.current : {}
        var src = { n: n, title: response.title || '', src: streams.main, srcHevc: streams.hevc || '', cdn: response.cdn || {}, videoId: meta.videoId || previous.videoId, mediaId: meta.mediaId || previous.mediaId }
        showError(false)
        if (!instance) {
          data.current = src
          activePlaybackKey = String(data.id || '') + ':' + String(n)
          mountPlayer()
        } else applyEpSource(n, src)
        return {
          get media() { return mediaOf() },
          play: function () { return requestPlay({ fallbackMuted: true, fromPlayback: true }) },
          destroy: function () {
            cancelPendingPlay()
            var el = mediaOf()
            if (el) { try { el.pause() } catch (_) {} }
            var plug = instance && instance.plugins && (instance.plugins.hlsjsplugin || instance.plugins.HlsJsPlugin)
            if (plug && plug.hls) { plug.hls.destroy(); plug.hls = null }
            if (plug) plug._cdnHeader = null
            if (instance && instance.config) instance.config.url = ''
            if (el) { el.removeAttribute('src'); el.load() }
            hevcFallbackSrc = ''
            if (data.current) { data.current.src = ''; data.current.srcHevc = ''; data.current.cdn = {} }
          },
        }
      },
    })
  }
})
