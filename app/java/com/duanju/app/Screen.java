package com.duanju.app;

import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Base class for a tab page. */
public abstract class Screen extends FrameLayout {

    protected final MainActivity host;

    public Screen(MainActivity host) {
        super(host);
        this.host = host;
        setBackgroundColor(Ui.color(host, R.color.bg));
        setClickable(true);
    }

    public void onShow() {}

    /** Forces a reload even if the screen already has content (used after a domain change). */
    public void forceRefresh() {
        onRefresh();
    }

    protected LinearLayout toolbar(String title, boolean refresh, boolean search) {
        LinearLayout bar = Ui.row(host);
        bar.setPadding(Ui.dp(host, 16), 0, Ui.dp(host, 8), 0);
        bar.setBackgroundColor(Ui.color(host, R.color.bg));

        LinearLayout titles = Ui.column(host);
        TextView t = Ui.text(host, title, 20, Ui.color(host, R.color.text), true);
        t.setTypeface(Typeface.create("sans-serif-black", Typeface.BOLD));
        titles.addView(t);
        TextView sub = Ui.text(host, "AI 短剧 · 在线观看", 10, Ui.color(host, R.color.sub), false);
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        sp.topMargin = Ui.dp(host, 2);
        titles.addView(sub, sp);
        bar.addView(titles, new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        if (refresh) bar.addView(iconButton(R.drawable.ic_refresh, v -> onRefresh()));
        if (search) bar.addView(iconButton(R.drawable.ic_search, v -> host.goSearch()));
        return bar;
    }

    protected void onRefresh() {}

    protected View iconButton(int res, View.OnClickListener click) {
        ImageView icon = Ui.icon(host, res, 20, Ui.color(host, R.color.text2));
        FrameLayout wrap = new FrameLayout(host);
        wrap.setBackground(Ui.round(host, Color.TRANSPARENT, 22));
        int size = Ui.dp(host, 40);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(Ui.dp(host, 22), Ui.dp(host, 22));
        lp.gravity = Gravity.CENTER;
        wrap.addView(icon, lp);
        wrap.setLayoutParams(new LinearLayout.LayoutParams(size, size));
        wrap.setOnClickListener(click);
        wrap.setClickable(true);
        wrap.setFocusable(true);
        return wrap;
    }

    protected View loadingView() {
        LinearLayout box = Ui.column(host);
        box.setGravity(Gravity.CENTER);
        android.widget.ProgressBar pb = new android.widget.ProgressBar(host);
        pb.setIndeterminate(true);
        box.addView(pb, new LinearLayout.LayoutParams(Ui.dp(host, 34), Ui.dp(host, 34)));
        TextView t = Ui.text(host, host.getString(R.string.loading), 12, Ui.color(host, R.color.sub), false);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = Ui.dp(host, 12);
        box.addView(t, lp);
        return box;
    }

    protected View errorView(String msg, Runnable retry) {
        LinearLayout box = Ui.column(host);
        box.setGravity(Gravity.CENTER);
        box.setPadding(Ui.dp(host, 30), Ui.dp(host, 60), Ui.dp(host, 30), Ui.dp(host, 60));
        TextView t = Ui.text(host, msg == null ? host.getString(R.string.net_error) : msg,
                13, Ui.color(host, R.color.sub), false);
        t.setGravity(Gravity.CENTER);
        box.addView(t);
        TextView b = Ui.button(host, host.getString(R.string.retry), true);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = Ui.dp(host, 16);
        lp.gravity = Gravity.CENTER_HORIZONTAL;
        box.addView(b, lp);
        b.setOnClickListener(v -> retry.run());
        return box;
    }

    protected static void runAsync(Runnable r) {
        new Thread(r, "duanju-net").start();
    }
}
