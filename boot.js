// nine-boot.js — 9pm 主题各 SSR 页面的统一前端入口（除播放页外全站 nine-*.tpl 共用）。
//
// DOM 全部由服务端渲染，本文件只做渐进增强：封面懒加载解密 + 各页交互接管。
// 每个交互模块都自带「找不到自己的 DOM 就直接 return」的守卫，所以一份入口跑全站，
// 首页的轮播模块在详情页是零成本的空转。
//
// ⚠️ paths/shim 必须含 zui（+gsap）：依赖链 services/content → modules/utils →
//    modules/feedback → zui(需 jquery)。漏配会让 requirejs 回调**整体不执行** ——
//    页面照常渲染、控制台只有一行 `Script error for "zui"`，但本页所有交互静默失效
//    （dx158 2026-08-08 实测：选集分段/评论展开/评分 hover 全挂）。照抄，别精简。
//    ——本主题自己的模块都用 fetch，不依赖 jQuery/zui；这份配置是给
//      services/content 那条链路（播放页 + 将来复用）兜底的。
requirejs.config({
  urlArgs: 'v=' + js_assets_version,
  baseUrl: public_path + '/js',
  paths: { gsap: 'lib/gsap', jquery: 'lib/jquery', zui: 'lib/zui' },
  shim: { zui: ['jquery'] },
})

requirejs([
  'plugins/lazyload',
  'modules/video-card-preview',
  'modules/nine-auth',
  'modules/nine-shell',
  'modules/nine-hero',
  'modules/nine-announce',
  'modules/nine-list',
  'modules/nine-detail',
  'modules/nine-comments',
  'modules/nine-reader',
  'modules/nine-post-video',
  'modules/nine-tag-boards',
  'modules/nine-a2hs',
], function (lazyload, preview, auth, shell, hero, announce, list, detail, comments, reader, postVideo, tagBoards, a2hs) {
  'use strict'

  // 暴露给「加载更多 / 片段替换 / 轮播换屏」场景：append 后重新触发解密
  // （load_image 每次重扫 img[data-src]）。
  window.nineLazyload = lazyload
  lazyload.load_image('data-src')

  // ⚠️ requirejs 依赖数组与回调形参**按位对应**，新增依赖必须同步加形参
  //    （错位 = 拿到别的模块，表现是「某一页所有交互静默失效」）。
  //
  // 逐个 try/catch：某一页的 DOM 与预期不符时只废掉那一块，不至于把整页交互带走。
  // 出错必打 console.error —— 静默吞异常的表现就是用户口中的「点了没反应」。
  var mods = [
    ['nine-auth', auth],      // 必须最先：登录弹窗 / toast / 401 钩子是其它模块的底座
    ['nine-shell', shell],
    ['nine-hero', hero],
    ['nine-announce', announce],
    ['nine-list', list],
    ['nine-detail', detail],
    ['nine-comments', comments],
    ['nine-reader', reader],
    // ⚠️ nine-report 已于 2026-09-10 整个删除：/report/ 的投诉表单被运营下线，
    //    该模块的 init() 首行就是 querySelector('.report-form')，已无任何消费方。
    //    表单本来也没有服务端受理端点（preventDefault + 本地渲染摘要，零网络请求）。
    ['nine-post-video', postVideo],
    // 标签总览 /tags/ 的 H5 分类 tab。只在该页有 DOM，其余页面 init() 首行就 return。
    ['nine-tag-boards', tagBoards],
    // H5「添加到主屏幕」引导条。放最后：它只依赖 store 与自己的 DOM，不给别的模块当底座；
    // 开关关闭时模板整块不渲染，init() 首行就 return，其余页面零成本空转。
    ['nine-a2hs', a2hs],
  ]
  mods.forEach(function (pair) {
    try {
      pair[1].init()
    } catch (e) {
      if (window.console && console.error) console.error('[nine-boot] ' + pair[0] + ' init failed:', e)
    }
  })
})

// ── 视频卡片曝光 / 点击上报（本站 /api/videos/rec-events，首页推荐分的 CTR 数据源）──
// 单独一条 require：不动上面依赖数组与形参的按位对应（同 pages/nine-play.js 顶部外壳那条的写法）。
// ⚠️ 中转页（/portal/、/go-home/，layout 用 gtag-transfer 的那两个）**不加载**：
//    它们挂在中转域名上，nginx 只放行少数路径，这个接口在那里会被 444。
//    在 require **之前**判掉 —— 连模块文件都不下载；判据与模块内 isTransferPage 同口径
//    （body 类名 portal-page / go-home + 路径双保险），模块 init() 里另有一道兜底。
;(function () {
  var b = document.body
  var transfer = (b && b.classList && (b.classList.contains('portal-page') || b.classList.contains('go-home'))) ||
    /^\/(?:portal|go-home)(?:\/|$)/.test(window.location.pathname || '')
  if (transfer) return
  requirejs(['modules/video-rec-track'], function (recTrack) {
    try {
      recTrack.init()
    } catch (e) {
      if (window.console && console.error) console.error('[nine-boot] video-rec-track init failed:', e)
    }
  })
})()

// 公开互链保留 SSR，实时求改编与阅读弹层只做渐进增强。
requirejs(['modules/nine-story-links'], function (storyLinks) { storyLinks.init() })
