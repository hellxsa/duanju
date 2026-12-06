define(["services/http", "modules/utils"], function (http, utils) {
  function post(url, data, _options) {
    return http({
      url: url,
      method: "post",
      data: data || {},
      _options: _options || {},
    });
  }

  function normalizeId(id) {
    return id === undefined || id === null ? "1" : String(id);
  }

  function normalizeDirection(direction) {
    return direction === "prev" ? "prev" : "next";
  }

  function getContextIds(context) {
    if (!context || !Array.isArray(context.ids)) return [];
    return context.ids
      .map(function (id) {
        return String(id);
      })
      .filter(Boolean);
  }

  function getAdjacentId(currentId, direction, context) {
    currentId = normalizeId(currentId);
    direction = normalizeDirection(direction);

    var ids = getContextIds(context);
    var offset = direction === "prev" ? -1 : 1;
    if (ids.length) {
      var index = ids.indexOf(currentId);
      if (index > -1) {
        return ids[index + offset] || null;
      }
    }
    return null;
  }

  function normalizeListContext(context) {
    context = context || {};
    if (!Array.isArray(context.ids)) context.ids = [];
    if (!context.pageSize) context.pageSize = 20;
    if (!context.page) context.page = 1;
    if (!context.loadedMinPage) context.loadedMinPage = context.page;
    if (!context.loadedMaxPage) context.loadedMaxPage = context.page;
    if (!context.total) context.total = context.ids.length;
    return context;
  }

  function buildListRequest(context, page) {
    context = normalizeListContext(context);
    var source = String(context.source || "")
      .replace(/^\/+/, "")
      .replace(/^api\//, "");
    var segments = source
      .split("/")
      .filter(Boolean)
      .map(function (seg) {
        return encodeURIComponent(seg);
      });
    var url = "/api/" + segments.join("/");
    var data = { page: page, size: context.pageSize };
    var query = context.query || {};
    Object.keys(query).forEach(function (key) {
      if (
        query[key] !== undefined &&
        query[key] !== null &&
        query[key] !== ""
      ) {
        data[key] = query[key];
      }
    });
    return { url: url, data: data };
  }

  function fetchListPage(context, page) {
    var req = buildListRequest(context, page);
    return http({
      url: req.url,
      method: "GET",
      useToken: false,
      data: req.data,
    }).then(function (data) {
      data = data || {};
      var items = data.items || [];
      return {
        ids: items
          .map(function (item) {
            return item && item.id !== undefined && item.id !== null
              ? String(item.id)
              : "";
          })
          .filter(Boolean),
      };
    });
  }

  function extendContextForAdjacent(context, currentId, direction) {
    context = normalizeListContext(context);
    currentId = normalizeId(currentId);
    direction = normalizeDirection(direction);

    if (!context.source) {
      return Promise.resolve(getAdjacentId(currentId, direction, context));
    }

    var ids = getContextIds(context);
    var index = ids.indexOf(currentId);
    var offset = direction === "prev" ? -1 : 1;

    if (index > -1 && ids[index + offset]) {
      return Promise.resolve(ids[index + offset]);
    }

    var pageSize = context.pageSize || 20;
    var total = parseInt(context.total, 10) || 0;
    var loadedMin = context.loadedMinPage || context.page || 1;
    var loadedMax = context.loadedMaxPage || context.page || 1;

    if (direction === "next") {
      if (loadedMax * pageSize >= total) return Promise.resolve(null);
      var nextPage = loadedMax + 1;
      return fetchListPage(context, nextPage)
        .then(function (res) {
          if (!res.ids || !res.ids.length) return null;
          context.ids = ids.concat(res.ids);
          context.loadedMaxPage = nextPage;
          if (index > -1) return context.ids[index + offset] || null;
          return res.ids[0];
        })
        .catch(function () {
          return null;
        });
    }

    if (loadedMin <= 1) return Promise.resolve(null);
    var prevPage = loadedMin - 1;
    return fetchListPage(context, prevPage)
      .then(function (res) {
        if (!res.ids || !res.ids.length) return null;
        var prependLen = res.ids.length;
        context.ids = res.ids.concat(ids);
        context.loadedMinPage = prevPage;
        if (index === 0) return context.ids[prependLen - 1] || null;
        if (index > -1) return context.ids[index + prependLen + offset] || null;
        return res.ids[res.ids.length - 1];
      })
      .catch(function () {
        return null;
      });
  }

  function formatCompactCount(n) {
    n = parseInt(n, 10) || 0;
    if (n >= 10000) return (n / 10000).toFixed(1) + "w";
    if (n >= 1000) return (n / 1000).toFixed(1) + "k";
    return String(n);
  }

  function formatVideoCollectCount(n) {
    n = parseInt(n, 10) || 0;
    if (n >= 1000) return (n / 10000).toFixed(1) + "w";
    return String(n);
  }

  function formatViews(hot) {
    hot = parseInt(hot, 10) || 0;
    if (hot >= 10000) return (hot / 10000).toFixed(1) + "w";
    if (hot > 0) return String(hot);
    return "0";
  }

  function tagLabels(tags) {
    if (!Array.isArray(tags)) return [];
    return tags
      .map(function (t) {
        t = String(t || "").trim();
        if (!t) return "";
        return t.charAt(0) === "#" ? t : "#" + t;
      })
      .filter(Boolean);
  }

  function computeIndexText(id, context) {
    context = normalizeListContext(context);
    var ids = getContextIds(context);
    if (!ids.length) return "1/1";
    var index = ids.indexOf(normalizeId(id));
    if (index < 0) return "1/1";
    var total = parseInt(context.total, 10) || ids.length;
    return (
      index + 1 + (context.loadedMinPage - 1) * context.pageSize + "/" + total
    );
  }

  function buildRichText(data) {
    var title = data.title || "";
    var desc = data.desc || "";
    var content = data.content || "";
    var cover = data.cover || "";
    // 优先用带 slug 链接的 tag_links(可跳转 /tag/slug); 缺失时回退纯文字标签。
    var tags =
      Array.isArray(data.tag_links) && data.tag_links.length
        ? data.tag_links
        : tagLabels(data.tags);
    var richText = [];
    if (title) richText.push({ type: "heading", text: title });
    if (content && /<[a-z][\s\S]*>/i.test(content)) {
      richText.push({ type: "html", html: content });
    } else if (desc) {
      richText.push({ type: "text", text: desc });
    } else if (content) {
      richText.push({ type: "text", text: content });
    }
    if (cover) richText.push({ type: "image", src: cover, alt: title });
    if (tags.length) richText.push({ type: "tags", items: tags });
    richText.push({
      type: "meta",
      time: data.publish_time || data.created_at || "",
      views: formatViews(data.counts && data.counts.hot),
    });
    return richText;
  }

  function mapPostApiToCommunityDetail(data, context) {
    data = data || {};
    var author = data.author || {};
    var counts = data.counts || {};
    var name = String(author.name || "匿名").trim() || "匿名";
    var avatar = name.charAt(0) || "?";
    var id = normalizeId(data.id);
    var tags = tagLabels(data.tags);
    return {
      id: id,
      title: data.title || "",
      videoTitle: data.title || "",
      author: name,
      authorId:
        author.id !== undefined && author.id !== null ? String(author.id) : "",
      avatar: avatar,
      coverSrc: data.cover || "",
      posterSrc: data.cover || "",
      videoSrc: data.video_url || "",
      previewSrc: data.video_url || "",
      // enc 防爬播放链(移植 dx-127): video_api=player3 降级接口(前端拼 /{t}),
      // videoKey/Iv=player2.url.enc 解密密钥; 播放器优先走 api 解出明文 m3u8 喂 hls.js。
      videoApi: data.video_api || "",
      videoKey: data.video_key || "",
      videoIv: data.video_iv || "",
      description: data.desc || "",
      tags: tags,
      likes: formatCompactCount(counts.like),
      commentsCount: formatCompactCount(counts.comment),
      collects: formatCompactCount(counts.collect),
      shares: "分享",
      views: formatViews(counts.hot),
      time: data.publish_time || data.created_at || "",
      indexText: computeIndexText(id, context),
      richText: buildRichText(data),
      comments: [],
      liked: !!(data.interaction && data.interaction.liked),
      collected: !!(data.interaction && data.interaction.collected),
      following: !!(data.author && data.author.is_following),
    };
  }

  function optionalAuthHeaders() {
    var token = utils.get_token && utils.get_token();
    if (!token) return {};
    return { Authorization: "Bearer " + token };
  }

  function authedHttp(config) {
    return utils.checkLogin().then(function () {
      return http(
        Object.assign({}, config, {
          useToken: false,
          headers: Object.assign(
            {},
            config.headers || {},
            optionalAuthHeaders(),
          ),
        }),
      );
    });
  }

  function mapCommentItem(item) {
    item = item || {};
    var name =
      String(item.nickname || item.author || "匿名用户").trim() || "匿名用户";
    return {
      id: String(item.id || ""),
      author: name,
      avatar: name.charAt(0) || "评",
      text: item.text || "",
      time: item.created_at || "",
    };
  }

  function loadPostComments(postId, page, size) {
    return http({
      url: "/api/posts/" + encodeURIComponent(postId) + "/comments",
      method: "GET",
      useToken: false,
      data: { page: page || 1, size: size || 30 },
    }).then(function (data) {
      var items = (data && data.items) || [];
      return items.map(mapCommentItem);
    });
  }

  function loadPostDetail(id, context) {
    id = normalizeId(id);
    return Promise.all([
      http({
        url: "/api/posts/" + encodeURIComponent(id),
        method: "GET",
        useToken: false,
        headers: optionalAuthHeaders(),
      }),
      loadPostComments(id, 1, 30),
    ]).then(function (results) {
      var detail = mapPostApiToCommunityDetail(results[0], context);
      detail.comments = results[1] || [];
      return detail;
    });
  }

  function likePost(postId, on) {
    return authedHttp({
      url: "/api/posts/" + encodeURIComponent(postId) + "/like",
      method: on ? "POST" : "DELETE",
    });
  }

  function collectPost(postId, on) {
    return authedHttp({
      url: "/api/posts/" + encodeURIComponent(postId) + "/collect",
      method: on ? "POST" : "DELETE",
    });
  }

  // 公共设备与会话字段取自 SDK。获取失败或超过 200ms 时继续业务请求。
  function videoInteraction(config, context) {
    var data = Object.assign({}, config.data || {});
    context = context || {};
    data.episode = Math.max(1, parseInt(context.episode, 10) || 1);
    data.recommend_trace_id = context.recommend_trace_id || "";
    config.data = data;
    function submit() {
      // Gin 的表单解析不读取 DELETE body，取消操作的埋点上下文放查询串。
      if (String(config.method).toUpperCase() === "DELETE") {
        var query = Object.keys(data).map(function (key) { return encodeURIComponent(key) + "=" + encodeURIComponent(data[key]); }).join("&");
        config.url += (config.url.indexOf("?") < 0 ? "?" : "&") + query;
        config.data = {};
      }
      return authedHttp(config);
    }
    var sdk = typeof window !== "undefined" && window.WebSDK;
    if (!sdk || !sdk.getCommonFields) return submit();
    var timer;
    var common;
    try { common = sdk.getCommonFields(); } catch (e) { return submit(); }
    return Promise.race([
      Promise.resolve(common).catch(function () { return null; }),
      new Promise(function (resolve) { timer = setTimeout(function () { resolve(null); }, 200); }),
    ]).then(function (fields) {
      clearTimeout(timer);
      if (fields && fields.sid && fields.device_id) data.tracking_common = JSON.stringify(fields);
      return submit();
    });
  }

  function likeVideo(videoId, on, context) {
    return videoInteraction({
      url: "/api/videos/" + encodeURIComponent(videoId) + "/like",
      method: on ? "POST" : "DELETE",
    }, context);
  }

  function collectVideo(videoId, on, context) {
    return videoInteraction({
      url: "/api/videos/" + encodeURIComponent(videoId) + "/collect",
      method: on ? "POST" : "DELETE",
    }, context);
  }

  function collectNovel(novelId, on) {
    return authedHttp({
      url: "/api/novels/" + encodeURIComponent(novelId) + "/collect",
      method: on ? "POST" : "DELETE",
    });
  }

  function followUser(userId, on) {
    return authedHttp({
      url: "/api/users/" + encodeURIComponent(userId) + "/follow",
      method: on ? "POST" : "DELETE",
    });
  }

  function commentPost(postId, text) {
    return authedHttp({
      url: "/api/posts/" + encodeURIComponent(postId) + "/comments",
      method: "POST",
      data: { text: text },
      _options: { showError: true },
    });
  }

  function commentVideo(videoId, text, replyId, context) {
    var data = { text: text };
    if (replyId) data.reply_id = replyId;
    return videoInteraction({
      url: "/api/videos/" + encodeURIComponent(videoId) + "/comments",
      method: "POST",
      data: data,
      _options: { showError: true },
    }, context);
  }

  function viewPost(postId) {
    return http({
      url: "/api/posts/" + encodeURIComponent(postId) + "/visit",
      method: "POST",
      useToken: false,
    }).catch(function () {});
  }

  function collectComic(comicId, on) {
    return authedHttp({
      url: "/api/comics/" + encodeURIComponent(comicId) + "/collect",
      method: on ? "POST" : "DELETE",
    });
  }

  function likeVideoComment(commentId, on) {
    return authedHttp({
      url: "/api/video-comments/" + encodeURIComponent(commentId) + "/like",
      method: on ? "POST" : "DELETE",
    });
  }

  // listMyVideoCommentLikes 播放页评论区水合：一次取回「我赞过哪些」+ 这批评论的**真实赞数**。
  // commentIds 传当前列表里可见的评论 id（数组或逗号串）；传了才会有 counts 字段。
  // ⚠️ 计数必须靠水合而不能只信 SSR：播放页首屏评论块整块进 hotcache
  //    （nine:play:comments:v2:{id}），赞数被冻在缓存里，点赞后刷新会出现
  //    「心是实心的、计数却没变」的自相矛盾。详见 api/video.go ListMyVideoCommentLikes。
  // ⚠️ `_options.showLogin:false` **不能删**：这是页面自发的水合请求，用户没点过任何东西。
  //    services/http 的默认 401 处理是 `feedback.requireLogin()`（播放页把它改指到了
  //    nine 登录弹窗），会话在服务端失效、而 _USER_LOGGED_ cookie 还在时，
  //    用户只是在看剧/切分集，登录框就自己糊到脸上 —— 这正是「切换分集误弹登录弹窗」的
  //    第二条来源。showError 同理：水合失败不该弹错误条打断观看。
  //    真正需要登录的动作（点赞/收藏/评论/追更）都**不带**这两个开关，照常弹框，别一起改。
  function listMyVideoCommentLikes(videoId, commentIds) {
    var ids = Array.isArray(commentIds) ? commentIds.join(",") : commentIds || "";
    return authedHttp({
      url: "/api/videos/" + encodeURIComponent(videoId) + "/comment-likes",
      method: "GET",
      data: ids ? { ids: ids } : {},
      _options: { showLogin: false, showError: false },
    });
  }

  // 播放量埋点：纯 fire-and-forget 的旁路上报，失败对用户没有任何意义。
  // 关掉 showLogin/showError 是防御性的 —— 端点现在是公开的（router 的 public 组），
  // 但它挂着 watch 限流桶，且哪天被挪进 authed 组就会 401；默认开关会让一次埋点失败
  // 变成一个登录弹窗或一条错误提示，把正在看剧的人打断。
  function recordVideoPlay(videoId) {
    return post("/api/videos/" + encodeURIComponent(videoId) + "/play", {}, {
      showLogin: false,
      showError: false,
    }).catch(function () {});
  }

  function loadVideoComments(videoId, page, size) {
    return http({
      url: "/api/videos/" + encodeURIComponent(videoId) + "/comments",
      method: "GET",
      useToken: false,
      data: { page: page || 1, size: size || 30 },
    }).then(function (data) {
      var items = (data && data.items) || [];
      return items.map(mapCommentItem);
    });
  }

  function mapVideoApiToDetail(data, context) {
    data = data || {};
    var author = data.author || {};
    var counts = data.counts || {};
    var name = String(author.name || "匿名").trim() || "匿名";
    var id = normalizeId(data.id);
    var tags = tagLabels(data.tags);
    var cover = data.cover || "";
    var preview = data.preview_url || data.video_url || "";
    return {
      id: id,
      title: data.title || "",
      author: name,
      authorId:
        author.id !== undefined && author.id !== null ? String(author.id) : "",
      videoType:
        data.video_type !== undefined && data.video_type !== null
          ? data.video_type
          : 1,
      avatar: name.charAt(0) || "?",
      coverSrc: cover,
      posterSrc: cover,
      videoSrc: data.video_url || preview,
      previewSrc: preview, // preview = preview_url || video_url(均已 .v1, 预览播放器接 v1-manifest 解码器)
      videoApi: data.video_api || "",
      videoKey: data.video_key || "",
      videoIv: data.video_iv || "",
      description: data.description || "",
      tags: tags,
      // tag_links: [{name,url}] 带 slug 链接(可跳转); 缺失时详情页回退纯文本 tags。
      tagLinks: Array.isArray(data.tag_links) ? data.tag_links : [],
      // breadcrumb: [{name,url}] 分类层级(一级[+二级]); swiper 切到此视频时更新面包屑分类级。
      breadcrumb: Array.isArray(data.breadcrumb) ? data.breadcrumb : [],
      likes: formatCompactCount(counts.like),
      commentsCount: formatCompactCount(counts.comment),
      collects: formatVideoCollectCount(counts.collect),
      likesNum: parseInt(counts.like, 10) || 0,
      collectsNum: parseInt(counts.collect, 10) || 0,
      shares: "分享",
      views: formatViews(counts.hot),
      time: data.created_at || "",
      comments: [],
      liked: !!(data.interaction && data.interaction.liked),
      collected: !!(data.interaction && data.interaction.collected),
      following: !!author.is_following,
    };
  }

  function loadVideoDetail(id, context) {
    id = normalizeId(id);
    return Promise.all([
      http({
        url: "/api/videos/" + encodeURIComponent(id),
        method: "GET",
        useToken: false,
        headers: optionalAuthHeaders(),
      }),
      loadVideoComments(id, 1, 30),
    ]).then(function (results) {
      var detail = mapVideoApiToDetail(results[0], context);
      detail.comments = results[1] || [];
      return detail;
    });
  }

  return {
    listFeed: function (params) {
      return post("/w2.php/contents/list", params || {});
    },
    loadDetail: function (params) {
      params = params || {};
      return loadVideoDetail(params.id, params.context || params.sourceContext);
    },
    loadCommunityDetail: function (params) {
      params = params || {};
      return loadPostDetail(params.id, params.context || params.sourceContext);
    },
    loadAdjacentCommunityDetail: function (params) {
      params = params || {};
      var ctx = normalizeListContext(params.context || params.sourceContext);
      return extendContextForAdjacent(ctx, params.id, params.direction).then(
        function (adjacentId) {
          if (!adjacentId) return null;
          return loadPostDetail(adjacentId, ctx);
        },
      );
    },
    loadAdjacentDetail: function (params) {
      params = params || {};
      var ctx = normalizeListContext(params.context || params.sourceContext);
      return extendContextForAdjacent(ctx, params.id, params.direction).then(
        function (adjacentId) {
          if (!adjacentId) return null;
          return loadVideoDetail(adjacentId, ctx);
        },
      );
    },
    loadPostComments: loadPostComments,
    loadVideoComments: loadVideoComments,
    likePost: likePost,
    collectPost: collectPost,
    likeVideo: likeVideo,
    collectVideo: collectVideo,
    collectNovel: collectNovel,
    collectComic: collectComic,
    recordVideoPlay: recordVideoPlay,
    likeVideoComment: likeVideoComment,
    listMyVideoCommentLikes: listMyVideoCommentLikes,
    followUser: followUser,
    commentPost: commentPost,
    commentVideo: commentVideo,
    viewPost: viewPost,
    loadComments: function (cid) {
      return loadPostComments(cid);
    },
    like: function (cid) {
      return likePost(cid, true);
    },
    collect: function (cid) {
      return collectPost(cid, true);
    },
    comment: function (cid, text) {
      return commentPost(cid, text);
    },
    view: function (cid) {
      return viewPost(cid);
    },
  };
});
