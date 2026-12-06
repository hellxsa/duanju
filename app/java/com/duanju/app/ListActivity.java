package com.duanju.app;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.List;

/** Generic paginated drama list, used by home "更多" links such as /updates/. */
public class ListActivity extends Activity {

    public static void open(android.content.Context c, String path, String title) {
        android.content.Intent i = new android.content.Intent(c, ListActivity.class);
        i.putExtra("path", path);
        i.putExtra("title", title);
        c.startActivity(i);
    }

    private String path;
    private String title;
    private FrameLayout body;
    private int page = 1;
    private int totalPages = 1;
    private int seq;
    private boolean loading;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        SiteApi.init(this);
        path = getIntent().getStringExtra("path");
        title = getIntent().getStringExtra("title");
        if (path == null || path.isEmpty()) {
            finish();
            return;
        }
        if (title == null || title.isEmpty()) title = "更多";

        LinearLayout root = Ui.column(this);
        root.setBackgroundColor(Ui.color(this, R.color.bg));
        root.setFitsSystemWindows(true);

        LinearLayout bar = Ui.row(this);
        bar.setPadding(Ui.dp(this, 10), 0, Ui.dp(this, 10), 0);
        bar.setBackgroundColor(Ui.color(this, R.color.bg));
        bar.addView(iconButton(R.drawable.ic_back, v -> finish()));
        TextView t = Ui.text(this, title, 16, Ui.color(this, R.color.text), true);
        t.setMaxLines(1);
        t.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        tlp.leftMargin = Ui.dp(this, 6);
        bar.addView(t, tlp);
        bar.addView(iconButton(R.drawable.ic_refresh, v -> load()));
        root.addView(bar, Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 54)));

        body = new FrameLayout(this);
        root.addView(body, Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);
        load();
    }

    private View iconButton(int res, View.OnClickListener click) {
        ImageView icon = Ui.icon(this, res, 20, Ui.color(this, R.color.text2));
        FrameLayout wrap = new FrameLayout(this);
        int size = Ui.dp(this, 40);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(Ui.dp(this, 22), Ui.dp(this, 22));
        lp.gravity = Gravity.CENTER;
        wrap.addView(icon, lp);
        wrap.setLayoutParams(new LinearLayout.LayoutParams(size, size));
        wrap.setOnClickListener(click);
        wrap.setClickable(true);
        wrap.setFocusable(true);
        return wrap;
    }

    private void load() {
        if (loading) return;
        loading = true;
        final int mySeq = ++seq;
        body.removeAllViews();
        body.addView(loadingView(), new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        final int wantedPage = page;
        new Thread(() -> {
            try {
                String html = SiteApi.category(path, wantedPage);
                List<Models.Drama> cards = Html.cards(html);
                int pages = Html.firstInt(html, "data-pages=\"(\\d+)\"", 1);
                runOnUiThread(() -> {
                    if (mySeq != seq || isFinishing()) return;
                    loading = false;
                    totalPages = Math.max(pages, 1);
                    build(cards);
                });
            } catch (Exception e) {
                runOnUiThread(() -> {
                    if (mySeq != seq || isFinishing()) return;
                    loading = false;
                    body.removeAllViews();
                    body.addView(errorView(), new FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                });
            }
        }, "list-net").start();
    }

    private View loadingView() {
        LinearLayout box = Ui.column(this);
        box.setGravity(Gravity.CENTER);
        android.widget.ProgressBar pb = new android.widget.ProgressBar(this);
        box.addView(pb, new LinearLayout.LayoutParams(Ui.dp(this, 32), Ui.dp(this, 32)));
        TextView t = Ui.text(this, getString(R.string.loading), 12, Ui.color(this, R.color.sub), false);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = Ui.dp(this, 10);
        box.addView(t, lp);
        return box;
    }

    private View errorView() {
        LinearLayout box = Ui.column(this);
        box.setGravity(Gravity.CENTER);
        box.setPadding(Ui.dp(this, 30), 0, Ui.dp(this, 30), 0);
        box.addView(Ui.text(this, getString(R.string.net_error), 13, Ui.color(this, R.color.sub), false));
        TextView retry = Ui.button(this, getString(R.string.retry), true);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = Ui.dp(this, 14);
        lp.gravity = Gravity.CENTER_HORIZONTAL;
        box.addView(retry, lp);
        retry.setOnClickListener(v -> load());
        return box;
    }

    private void build(List<Models.Drama> cards) {
        body.removeAllViews();
        ScrollView sv = new ScrollView(this);
        sv.setVerticalScrollBarEnabled(false);
        LinearLayout content = Ui.column(this);
        content.setPadding(Ui.dp(this, 16), Ui.dp(this, 6), Ui.dp(this, 16), Ui.dp(this, 26));

        content.addView(Ui.text(this, title + " · 第 " + page + " / " + totalPages + " 页", 11,
                Ui.color(this, R.color.sub), false));
        content.addView(Ui.spacer(this, 12));

        if (cards.isEmpty()) {
            LinearLayout empty = Ui.column(this);
            empty.setGravity(Gravity.CENTER);
            empty.setPadding(0, Ui.dp(this, 60), 0, Ui.dp(this, 60));
            empty.addView(Ui.text(this, getString(R.string.empty), 13,
                    Ui.color(this, R.color.sub), false));
            content.addView(empty);
        } else {
            GridGroup grid = new GridGroup(this, 3);
            int gap = Ui.dp(this, 10);
            int cardW = (Ui.screenWidth(this) - Ui.dp(this, 32) - gap * 2) / 3;
            for (Models.Drama d : cards) grid.addView(new DramaCard(this, d, cardW));
            content.addView(grid);
            content.addView(Ui.spacer(this, 22));
            content.addView(pager());
        }

        sv.addView(content);
        body.addView(sv, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private View pager() {
        LinearLayout row = Ui.row(this);
        row.setGravity(Gravity.CENTER);

        TextView prev = Ui.button(this, "上一页", false);
        TextView next = Ui.button(this, "下一页", false);
        TextView status = Ui.text(this, page + " / " + totalPages, 12,
                Ui.color(this, R.color.text2), true);

        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        slp.leftMargin = Ui.dp(this, 16);
        slp.rightMargin = Ui.dp(this, 16);

        prev.setAlpha(page > 1 ? 1f : 0.35f);
        next.setAlpha(page < totalPages ? 1f : 0.35f);
        prev.setOnClickListener(v -> {
            if (loading) return;
            if (page > 1) {
                page--;
                load();
            }
        });
        next.setOnClickListener(v -> {
            if (loading) return;
            if (page < totalPages) {
                page++;
                load();
            }
        });
        row.addView(prev);
        row.addView(status, slp);
        row.addView(next);
        return row;
    }
}
