define(['services/http', 'modules/utils'], function (http, utils) {
  // 地址只属于当前请求，只合并在途请求，不缓存已返回的签名 URL。
  var identity = identityValue()
  var generation = 0
  var listeners = []
  var identityTimer = null
  var queued = new Map()
  var batches = 0
  var flushTimer = null
  var pending = new Map()

  // 原生 Cookie 是 HttpOnly，公开登录标记仅用于作废客户端状态，不充当鉴权。
  function identityValue() {
    var markers = String(document.cookie || '').split(';').map(function (value) { return value.trim() })
      .filter(function (value) { return /^(?:_USER_LOGGED_|_dx_trace_uid)=/.test(value) }).sort().join(';')
    return String(utils.get_token() || '') + '|' + markers
  }

  function changed(force) {
    var next = identityValue()
    if (next === identity && force !== true) return
    identity = next
    generation++
    queued.forEach(function (entry) { entry.reject(new Error('登录状态已变化')) })
    queued.clear()
    pending.clear()
    listeners.slice().forEach(function (fn) { fn() })
  }

  function onIdentityChange(fn) {
    changed()
    listeners.push(fn)
    if (!identityTimer) identityTimer = setInterval(changed, 1000)
    return function () {
      listeners = listeners.filter(function (value) { return value !== fn })
      if (!listeners.length && identityTimer) {
        clearInterval(identityTimer)
        identityTimer = null
      }
    }
  }
  document.addEventListener('nine:login', function () { changed(!String(utils.get_token() || '')) })
  document.addEventListener('nine:logout', function () { changed(!String(utils.get_token() || '')) })
  window.addEventListener('edge:authchange', changed)
  window.addEventListener('storage', changed)
  window.addEventListener('focus', changed)
  window.addEventListener('pageshow', changed)

  function idString(id) {
    var value = String(id == null ? '' : id)
    if (!/^[1-9]\d*$/.test(value) || value.length > 19 || (value.length === 19 && value > '9223372036854775807')) throw new Error('无效的媒体编号')
    return value
  }

  function request(url, data) {
    changed()
    var version = generation
    return http({
      url: url, method: 'POST', contentType: 'application/json',
      data: JSON.stringify(data || {}), timeout: 10000, cache: false,
      useToken: true, _options: { showError: false, showLogin: false },
    }).then(function (payload) {
      changed()
      if (version !== generation) throw new Error('登录状态已变化')
      if (!payload || payload.manifest_method !== 'GET') throw new Error('播放参数无效')
      return payload
    })
  }

  function video(id) { return request('/api/videos/' + idString(id) + '/playback') }
  function episode(id, ep) { return request('/api/videos/' + idString(id) + '/episodes/' + idString(ep) + '/playback') }
  function post(id) { return request('/api/posts/' + idString(id) + '/playback') }

  function flush() {
    flushTimer = null
    changed()
    while (batches < 2 && queued.size) {
      var entries = Array.from(queued.values()).slice(0, 20)
      entries.forEach(function (entry) { queued.delete(entry.id) })
      sendBatch(entries)
    }
  }

  function sendBatch(entries) {
    batches++
    request('/api/media/playback/previews', { ids: entries.map(function (entry) { return entry.id }) })
      .then(function (payload) {
        var items = new Map()
        ;(Array.isArray(payload.items) ? payload.items : []).forEach(function (item) { items.set(String(item.id), item.url) })
        entries.forEach(function (entry) {
          var url = items.get(entry.id)
          if (!url) { entry.reject(new Error('预览暂不可用')); return }
          entry.resolve({ url: url, cdn: payload.cdn, timestamp: payload.timestamp, manifest_method: payload.manifest_method })
        })
      }, function (error) { entries.forEach(function (entry) { entry.reject(error) }) })
      .then(cleanup, function (error) {
        entries.forEach(function (entry) { entry.reject(error) })
        cleanup()
      })
    function cleanup() {
        batches--
        entries.forEach(function (entry) { if (pending.get(entry.id) === entry) pending.delete(entry.id) })
        flush()
    }
  }

  function preview(id) {
    changed()
    id = idString(id)
    var old = pending.get(id)
    if (old) return old.promise
    if (queued.size >= 100) return Promise.reject(new Error('预览请求繁忙'))
    var entry = { id: id }
    entry.promise = new Promise(function (resolve, reject) { entry.resolve = resolve; entry.reject = reject })
    pending.set(id, entry)
    queued.set(id, entry)
    if (!flushTimer) flushTimer = setTimeout(flush, 25)
    return entry.promise
  }

  function cdnHeader(cdn) {
    cdn = cdn || {}
    return {
      m3u8Enabled: !!cdn.m3u8Enabled, otherEnabled: !!cdn.otherEnabled,
      authKey: cdn.authKey || '', authValue: cdn.authValue || '', app: cdn.app || '',
    }
  }

  function xhrSetup(cdn) {
    cdn = cdnHeader(cdn)
    return function (xhr, url) {
      var hit = (cdn.m3u8Enabled && /\.m3u8(?:[?#]|$)/i.test(url)) ||
        (cdn.otherEnabled && /\.(?:ts|m4s|key)(?:[?#]|$)/i.test(url))
      if (!hit || !cdn.authKey || !cdn.authValue || !cdn.app) return
      if (!xhr.readyState) xhr.open('GET', url, true)
      xhr.setRequestHeader(cdn.authKey, cdn.authValue)
      xhr.setRequestHeader('x-cdn-app', cdn.app)
    }
  }

  // 主播放与正文共用生命周期。短暂停保留缓冲，续播到期才重新 POST。
  function bind(options) {
    var current = null
    var sequence = 0
    var sourceVersion = 0
    var disposed = false
    var loading = false
    var awaitingMetadata = false
    var readyCurrent = null
    var replacing = false
    var needsPrepare = false
    var failed = false
    var wantedPlay = !!options.autoplay
    var position = 0
    var pauseAt = null
    var expiresAt = 0
    var pauseTimes = new Map()
    var ignoredPauses = new Set()
    var acceptedPlay = null
    var pendingFatal = false
    var automaticRetries = 0
    var errorCleanup = null
    var mount = options.mount

    function media() { return current && (current.media || current.video) }
    function failLoad(version) {
      if (disposed || version !== sequence) return
      loading = awaitingMetadata = false
      readyCurrent = null
      failed = true
      pauseMedia()
      showError()
    }
    function clearError() {
      if (errorCleanup) errorCleanup()
      errorCleanup = null
    }
    function destroy() {
      replacing = true
      sourceVersion++
      if (current && current.destroy) { try { current.destroy() } catch (_) {} }
      current = null
      readyCurrent = null
      pauseTimes.clear()
      ignoredPauses.clear()
      acceptedPlay = null
      replacing = false
    }
    function remember() {
      var el = media()
      // 新源尚未恢复到目标进度时，不能用它的初始 0 秒覆盖待恢复位置。
      if (el && !awaitingMetadata) position = Number(el.currentTime) || 0
    }
    function selectMedia(event) {
      var previous = media()
      if (options.selectMedia) options.selectMedia(event)
      var selected = media()
      if (selected && selected !== previous) {
        // 正文各视频独立保存当前位置，切换目标不能沿用另一段视频的进度。
        position = Number(selected.currentTime) || 0
        if (selected.paused && !pauseTimes.has(selected)) pauseTimes.set(selected, Date.now())
        pauseAt = pauseTimes.has(selected) ? pauseTimes.get(selected) : null
        acceptedPlay = null
      }
    }
    // pause 事件可能异步派发；只忽略本次程序 pause 对应的一次事件，外层 pause 仍可撤回起播。
    function pauseMedia() {
      var elements = current && current.medias || [media()]
      elements.forEach(function (el) {
        if (el && el.pause && !el.paused) {
          ignoredPauses.add(el)
          el.pause()
        }
      })
    }
    function refreshDue() {
      var now = Date.now()
      return (expiresAt > 0 && now >= expiresAt - 60000) ||
        (pauseAt !== null && now - pauseAt > 300000)
    }
    function retry() {
      automaticRetries = 0
      wantedPlay = true
      return reload({ preserveCurrent: true })
    }
    function showError() {
      if (disposed || mount.isConnected === false) return
      clearError()
      if (options.error) { errorCleanup = options.error(retry, !!current) || null; return }
      if (!current) mount.textContent = ''
      var button = document.createElement('button')
      button.type = 'button'
      button.textContent = '播放暂不可用，点击重试'
      button.addEventListener('click', retry)
      mount.appendChild(button)
      errorCleanup = function () { button.remove() }
    }
    function playMedia() {
      var el = media()
      if (!el || !wantedPlay || document.hidden || loading || failed || needsPrepare) return
      // 自己调用 play 已通过到期检查，随后原生 play 事件不能再次重取同一响应。
      var attempt = { media: el, at: Date.now() }
      if (el.paused) acceptedPlay = attempt
      function settled() {
        // 只清理本次尝试，不能让较早的拒播清掉后一次播放的放行标记。
        if (acceptedPlay === attempt) acceptedPlay = null
      }
      try {
        var result = current.play ? current.play() : el.play()
        if (result && result.then) result.then(settled, settled)
        else if (el.paused) settled()
      } catch (_) { settled() }
    }
    function restore() {
      var el = media()
      if (!el || loading || failed || needsPrepare) return
      if (position > 0) {
        try { el.currentTime = position } catch (_) {}
      }
      playMedia()
    }
    function reload(state) {
      state = state || {}
      remember()
      if (state.position !== undefined) position = Math.max(0, Number(state.position) || 0)
      if (state.play !== undefined) wantedPlay = !!state.play
      if (state.resetRetries) automaticRetries = 0
      if (disposed) return Promise.resolve()
      if (document.hidden) { needsPrepare = true; return Promise.resolve() }
      loading = true
      awaitingMetadata = false
      readyCurrent = null
      failed = false
      needsPrepare = false
      pendingFatal = false
      clearError()
      if (options.stopOnLoad && !state.preserveCurrent) destroy()
      else pauseMedia()
      var version = ++sequence
      return Promise.resolve().then(function () {
        if (disposed || version !== sequence || document.hidden) return
        return options.load()
      }).then(function (payload) {
        if (disposed || version !== sequence || document.hidden || mount.isConnected === false) return
        // 新响应必须先验证可用；失败保留旧 video 的暂停画面，但绝不继续旧流。
        if (options.validate) options.validate(payload)
        destroy()
        if (!options.preserveMount) mount.textContent = ''
        var instanceVersion = sourceVersion
        replacing = true
        try {
          current = options.create(payload, { fatal: function () {
            if (instanceVersion === sourceVersion && !disposed) fatal()
          } })
        } finally { replacing = false }
        if (!current) throw new Error('播放器初始化失败')
        var expiry = Number(payload.timestamp)
        expiresAt = Number.isFinite(expiry) && expiry > 0 ? expiry * 1000 : 0
        pauseAt = null
        ignoredPauses.clear()
        acceptedPlay = null
        var el = media()
        ;(current.medias || [el]).forEach(function (element) {
          if (element && element.paused) pauseTimes.set(element, Date.now())
        })
        function ready(event) {
          if (version !== sequence || instanceVersion !== sourceVersion || disposed || document.hidden) return
          var selected = media()
          if (!selected || selected.readyState < 1 || (event && event.target !== selected)) return
          loading = awaitingMetadata = false
          readyCurrent = null
          restore()
        }
        if (el) {
          if (el.paused) pauseAt = Date.now()
          if (el.readyState >= 1) ready()
          else {
            awaitingMetadata = true
            readyCurrent = ready
            ;(current.medias || [el]).forEach(function (element) {
              if (element) element.addEventListener('loadedmetadata', ready, { once: true })
            })
          }
        } else { loading = false }
      }).catch(function () {
        if (disposed || version !== sequence) return
        if (!state.preserveCurrent) destroy()
        failLoad(version)
      })
    }
    function fatal() {
      if (disposed || failed || (loading && !awaitingMetadata)) return
      if (document.hidden) { pendingFatal = true; return }
      remember()
      destroy()
      if (automaticRetries++ < 1) reload()
      else failLoad(sequence)
    }
    function requestPlay() {
      if (disposed) return
      wantedPlay = true
      if (loading) {
        if (awaitingMetadata && readyCurrent && media() && media().readyState >= 1) readyCurrent()
        return
      }
      if (!current || needsPrepare || failed || refreshDue()) {
        if (failed) automaticRetries = 0
        return reload({ preserveCurrent: true })
      }
      playMedia()
    }
    function onPlay(event) {
      if (!event.target || event.target.tagName !== 'VIDEO' || replacing) return
      selectMedia(event)
      var el = media()
      if (event.target !== el) return
      if (acceptedPlay && acceptedPlay.media === el) {
        var acceptedAt = acceptedPlay.at
        acceptedPlay = null
        // 一次程序play的放行不能跨过长暂停；真正的后续native继续仍须检查刷新。
        if (Date.now() - acceptedAt <= 300000) {
          if (!wantedPlay || loading || failed || needsPrepare || document.hidden) { pauseMedia(); return }
          pauseAt = null
          pauseTimes.delete(el)
          return
        }
      }
      wantedPlay = true
      if (loading && awaitingMetadata && readyCurrent && el.readyState >= 1 && !document.hidden) {
        pauseAt = null
        pauseTimes.delete(el)
        readyCurrent()
        return
      }
      if (loading || document.hidden) { pauseMedia(); return }
      if (failed || needsPrepare || refreshDue()) {
        if (failed) automaticRetries = 0
        reload({ preserveCurrent: true })
        return
      }
      pauseAt = null
      pauseTimes.delete(el)
    }
    function onPause(event) {
      if (replacing) return
      if (ignoredPauses.has(event.target)) { ignoredPauses.delete(event.target); return }
      if (!event.target || event.target.tagName !== 'VIDEO') return
      selectMedia(event)
      if (event.target !== media()) return
      acceptedPlay = null
      wantedPlay = false
      if (!awaitingMetadata) position = Number(event.target.currentTime) || 0
      if (!pauseTimes.has(event.target)) pauseTimes.set(event.target, Date.now())
      pauseAt = pauseTimes.get(event.target)
    }
    function onClick(event) {
      var target = event.target
      if (!target || !target.closest || !target.closest('video,xg-play,xg-start,xg-replay,.xgplayer-play,.xgplayer-start,.xgplayer-replay')) return
      selectMedia(event)
      var el = media()
      // 正在播放时的点击交由原控件暂停；只在显式继续前拦截刷新。
      if (!loading && !failed && el && !el.paused) return
      if (!loading && !failed && !needsPrepare && !refreshDue()) return
      event.preventDefault()
      event.stopImmediatePropagation()
      requestPlay()
    }
    function onVisible() {
      changed()
      if (document.hidden) {
        // 切标签保留就绪实例、缓冲和原意图；只作废未完成的初始化/刷新。
        if (loading) {
          sequence++
          loading = false
          if (awaitingMetadata) destroy()
          awaitingMetadata = false
          needsPrepare = true
        }
        return
      }
      if (disposed || loading || failed) return
      if (needsPrepare) { reload({ preserveCurrent: true }); return }
      if (pendingFatal) { pendingFatal = false; fatal(); return }
      var el = media()
      if (el && wantedPlay && !el.paused && refreshDue()) reload({ preserveCurrent: true })
    }
    function onPageShow(event) {
      changed()
      if (event.persisted && !disposed && !loading) reload()
    }
    function onPageHide(event) {
      remember()
      sequence++
      loading = awaitingMetadata = false
      needsPrepare = true
      clearError()
      destroy()
      if (!event.persisted) dispose()
    }
    var unsubscribe = onIdentityChange(function () {
      position = 0
      wantedPlay = false
      pauseAt = null
      expiresAt = 0
      automaticRetries = 0
      failed = pendingFatal = false
      sequence++
      loading = awaitingMetadata = false
      needsPrepare = true
      clearError()
      destroy()
      if (!document.hidden) reload()
    })
    function dispose() {
      if (disposed) return
      disposed = true
      sequence++
      clearError()
      destroy()
      unsubscribe()
      mount.removeEventListener('play', onPlay, true)
      mount.removeEventListener('pause', onPause, true)
      mount.removeEventListener('click', onClick, true)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pageshow', onPageShow)
      window.removeEventListener('pagehide', onPageHide)
    }
    mount.addEventListener('play', onPlay, true)
    mount.addEventListener('pause', onPause, true)
    mount.addEventListener('click', onClick, true)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('pagehide', onPageHide)
    reload()
    return {
      reload: reload, destroy: dispose, fatal: fatal,
      needsRefresh: function () { return !loading && (needsPrepare || failed || refreshDue()) },
      isLoading: function () { return loading },
      setPlayIntent: function (value) { wantedPlay = !!value },
      play: requestPlay,
      canPlay: function () { return wantedPlay && !disposed && !loading && !failed && !needsPrepare && !document.hidden },
      pause: function () {
        wantedPlay = false
        if (pauseAt === null) pauseAt = Date.now()
        if (media()) pauseTimes.set(media(), pauseAt)
        pauseMedia()
      },
    }
  }

  return { video: video, episode: episode, post: post, preview: preview, cdnHeader: cdnHeader, xhrSetup: xhrSetup, bind: bind, onIdentityChange: onIdentityChange }
})
