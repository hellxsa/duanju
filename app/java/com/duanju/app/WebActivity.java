package com.duanju.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

/** WebView 兜底页：用于登录、网页播放器和未适配的站点页面。 */
public class WebActivity extends Activity {

    public static void open(Context c, String url, String title) {
        Intent i = new Intent(c, WebActivity.class);
        i.putExtra("url", url);
        i.putExtra("title", title);
        c.startActivity(i);
    }

    private WebView web;
    private FrameLayout fullscreen;
    private View customView;
    private WebChromeClient.CustomViewCallback callback;
    private LinearLayout main;
    private ProgressBar progress;
    private TextView titleView;
    private String url;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        SiteApi.init(this);
        url = getIntent().getStringExtra("url");
        String title = getIntent().getStringExtra("title");
        if (url == null || url.isEmpty()) {
            finish();
            return;
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        main = Ui.column(this);
        main.setFitsSystemWindows(true);

        LinearLayout bar = Ui.row(this);
        bar.setBackgroundColor(Ui.color(this, R.color.bg));
        bar.setPadding(Ui.dp(this, 8), 0, Ui.dp(this, 8), 0);

        FrameLayout back = new FrameLayout(this);
        ImageView backIcon = Ui.icon(this, R.drawable.ic_back, 20, Ui.color(this, R.color.text2));
        FrameLayout.LayoutParams blp = new FrameLayout.LayoutParams(Ui.dp(this, 20), Ui.dp(this, 20));
        blp.gravity = Gravity.CENTER;
        back.addView(backIcon, blp);
        back.setLayoutParams(new LinearLayout.LayoutParams(Ui.dp(this, 40), Ui.dp(this, 40)));
        back.setOnClickListener(v -> onBackPressed());
        bar.addView(back);

        titleView = Ui.text(this, title == null ? "网页" : title, 14,
                Ui.color(this, R.color.text), true);
        titleView.setMaxLines(1);
        titleView.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        tlp.leftMargin = Ui.dp(this, 6);
        bar.addView(titleView, tlp);

        FrameLayout refresh = new FrameLayout(this);
        ImageView refreshIcon = Ui.icon(this, R.drawable.ic_refresh, 19, Ui.color(this, R.color.text2));
        FrameLayout.LayoutParams rlp = new FrameLayout.LayoutParams(Ui.dp(this, 19), Ui.dp(this, 19));
        rlp.gravity = Gravity.CENTER;
        refresh.addView(refreshIcon, rlp);
        refresh.setLayoutParams(new LinearLayout.LayoutParams(Ui.dp(this, 40), Ui.dp(this, 40)));
        refresh.setOnClickListener(v -> web.reload());
        bar.addView(refresh);

        FrameLayout more = new FrameLayout(this);
        ImageView moreIcon = Ui.icon(this, R.drawable.ic_more, 20, Ui.color(this, R.color.text2));
        FrameLayout.LayoutParams mlp = new FrameLayout.LayoutParams(Ui.dp(this, 20), Ui.dp(this, 20));
        mlp.gravity = Gravity.CENTER;
        more.addView(moreIcon, mlp);
        more.setLayoutParams(new LinearLayout.LayoutParams(Ui.dp(this, 40), Ui.dp(this, 40)));
        more.setOnClickListener(v -> showMenu());
        bar.addView(more);

        main.addView(bar, Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 52)));

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setProgressTintList(android.content.res.ColorStateList.valueOf(
                Ui.color(this, R.color.accent)));
        main.addView(progress, Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 2)));

        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        main.addView(web, Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        root.addView(main, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        fullscreen = new FrameLayout(this);
        fullscreen.setBackgroundColor(Color.BLACK);
        fullscreen.setVisibility(View.GONE);
        root.addView(fullscreen, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        setContentView(root);
        configureWeb();
        web.loadUrl(url);
    }

    private void configureWeb() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadsImagesAutomatically(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setUserAgentString(Http.UA);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setAllowFileAccess(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl().toString());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String u) {
                return handleUrl(u);
            }

            @Override
            public void onPageFinished(WebView view, String u) {
                progress.setVisibility(View.GONE);
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progress.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
                progress.setProgress(newProgress);
            }

            @Override
            public void onReceivedTitle(WebView view, String t) {
                if (t != null && !t.isEmpty() && titleView != null) {
                    titleView.setText(t);
                }
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback cb) {
                if (customView != null) {
                    cb.onCustomViewHidden();
                    return;
                }
                customView = view;
                callback = cb;
                fullscreen.addView(view, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                fullscreen.setVisibility(View.VISIBLE);
                main.setVisibility(View.GONE);
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                immersive();
            }

            @Override
            public void onHideCustomView() {
                exitFullscreen();
            }
        });
    }

    private boolean handleUrl(String u) {
        if (u == null) return false;
        if (u.startsWith("http://") || u.startsWith("https://") || u.startsWith("about:")) {
            return false;
        }
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u)));
        } catch (Exception ignored) {}
        return true;
    }

    private void exitFullscreen() {
        if (customView == null) return;
        fullscreen.removeView(customView);
        customView = null;
        if (callback != null) {
            callback.onCustomViewHidden();
            callback = null;
        }
        fullscreen.setVisibility(View.GONE);
        main.setVisibility(View.VISIBLE);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private void showMenu() {
        new AlertDialog.Builder(this, R.style.DialogTheme)
                .setItems(new String[]{"在浏览器中打开", "刷新页面", "复制链接"}, (d, which) -> {
                    if (which == 0) {
                        try {
                            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(web.getUrl())));
                        } catch (Exception e) {
                            Ui.toast(this, "没有可用的浏览器");
                        }
                    } else if (which == 1) {
                        web.reload();
                    } else {
                        android.content.ClipboardManager cm =
                                (android.content.ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                        if (cm != null) {
                            cm.setPrimaryClip(android.content.ClipData.newPlainText("url", web.getUrl()));
                            Ui.toast(this, "链接已复制");
                        }
                    }
                })
                .show();
    }

    private void immersive() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public void onBackPressed() {
        if (customView != null) {
            exitFullscreen();
            return;
        }
        if (web != null && web.canGoBack()) {
            web.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            try {
                web.loadUrl("about:blank");
                web.removeAllViews();
                web.destroy();
            } catch (Exception ignored) {}
            web = null;
        }
        super.onDestroy();
    }
}
