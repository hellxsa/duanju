package com.duanju.app;

import android.graphics.Color;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

/** 搜索页。 */
public class SearchScreen extends Screen {

    private static final String[] HOT = {"逆袭", "豪门", "甜宠", "悬疑", "古装", "校园", "都市", "复仇"};

    private EditText input;
    private FrameLayout body;
    private final List<Models.Drama> results = new ArrayList<>();
    private String query = "";
    private String nextUrl = "";
    private int count = -1;
    private int seq;
    private boolean loading;

    public SearchScreen(MainActivity host) {
        super(host);
        LinearLayout root = Ui.column(host);

        LinearLayout bar = Ui.row(host);
        bar.setPadding(Ui.dp(host, 16), Ui.dp(host, 10), Ui.dp(host, 12), Ui.dp(host, 6));

        input = new EditText(host);
        input.setSingleLine(true);
        input.setTextSize(13);
        input.setTextColor(Ui.color(host, R.color.text));
        input.setHintTextColor(Ui.color(host, R.color.sub));
        input.setHint(host.getString(R.string.search_hint));
        input.setBackgroundResource(R.drawable.bg_chip);
        input.setPadding(Ui.dp(host, 14), Ui.dp(host, 9), Ui.dp(host, 14), Ui.dp(host, 9));
        input.setInputType(InputType.TYPE_CLASS_TEXT);
        input.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
        bar.addView(input, new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView go = Ui.button(host, "搜索", true);
        go.setTextSize(12);
        go.setPadding(Ui.dp(host, 14), Ui.dp(host, 8), Ui.dp(host, 14), Ui.dp(host, 8));
        LinearLayout.LayoutParams glp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        glp.leftMargin = Ui.dp(host, 8);
        bar.addView(go, glp);
        go.setOnClickListener(v -> submit());

        input.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_SEARCH) {
                submit();
                return true;
            }
            return false;
        });

        root.addView(bar, Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        body = new FrameLayout(host);
        root.addView(body, Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        addView(root, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        showSuggestions();
    }

    @Override
    public void onShow() {
        if (results.isEmpty() && query.isEmpty()) showSuggestions();
    }

    @Override
    protected void onRefresh() {
        results.clear();
        query = "";
        nextUrl = "";
        count = -1;
        input.setText("");
        showSuggestions();
    }

    private void submit() {
        String q = input.getText().toString().trim();
        if (q.isEmpty()) {
            Ui.toast(host, "请输入关键词");
            return;
        }
        InputMethodManager imm = (InputMethodManager) host.getSystemService(android.content.Context.INPUT_METHOD_SERVICE);
        if (imm != null) imm.hideSoftInputFromWindow(input.getWindowToken(), 0);
        query = q;
        results.clear();
        nextUrl = "";
        count = -1;
        doLoad(false);
    }

    private void doLoad(final boolean append) {
        if (loading) return;
        loading = true;
        final int mySeq = ++seq;
        if (!append) {
            body.removeAllViews();
            body.addView(loadingView(), new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
        final int page = append ? 2 : 1;
        runAsync(() -> {
            try {
                SiteApi.setSearchNext(nextUrl);
                String html = SiteApi.search(query, page);
                List<Models.Drama> cards = Html.cards(html);
                String next = Html.nextPage(html);
                int total = Html.searchCount(html);
                post(() -> {
                    if (mySeq != seq) return;
                    loading = false;
                    if (!append) results.clear();
                    results.addAll(cards);
                    nextUrl = next;
                    if (total >= 0) count = total;
                    buildResults();
                });
            } catch (Exception e) {
                post(() -> {
                    if (mySeq != seq) return;
                    loading = false;
                    if (!append) {
                        body.removeAllViews();
                        body.addView(errorView(null, () -> doLoad(false)), new FrameLayout.LayoutParams(
                                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                    } else {
                        Ui.toast(host, "加载失败，请稍后再试");
                    }
                });
            }
        });
    }

    private void showSuggestions() {
        body.removeAllViews();
        ScrollView sv = new ScrollView(host);
        sv.setVerticalScrollBarEnabled(false);
        LinearLayout content = Ui.column(host);
        content.setPadding(Ui.dp(host, 16), Ui.dp(host, 10), Ui.dp(host, 16), Ui.dp(host, 30));

        TextView hotTitle = Ui.text(host, "热门搜索", 15, Ui.color(host, R.color.text), true);
        content.addView(hotTitle);
        content.addView(Ui.spacer(host, 12));

        FlowLayout flow = new FlowLayout(host);
        for (String k : HOT) {
            TextView chip = Ui.text(host, k, 12, Ui.color(host, R.color.text2), false);
            chip.setBackgroundResource(R.drawable.bg_chip);
            chip.setPadding(Ui.dp(host, 14), Ui.dp(host, 8), Ui.dp(host, 14), Ui.dp(host, 8));
            chip.setClickable(true);
            chip.setOnClickListener(v -> {
                input.setText(k);
                input.setSelection(k.length());
                submit();
            });
            flow.addView(chip);
        }
        content.addView(flow);

        content.addView(Ui.spacer(host, 28));
        TextView tip = Ui.text(host, "输入剧名、题材或标签，搜索全站短剧。\n长按结果卡片可复制剧名。", 12,
                Ui.color(host, R.color.sub), false);
        tip.setLineSpacing(Ui.dp(host, 4), 1f);
        content.addView(tip);

        sv.addView(content);
        body.addView(sv, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void buildResults() {
        body.removeAllViews();
        ScrollView sv = new ScrollView(host);
        sv.setVerticalScrollBarEnabled(false);
        LinearLayout content = Ui.column(host);
        content.setPadding(Ui.dp(host, 16), Ui.dp(host, 6), Ui.dp(host, 16), Ui.dp(host, 28));

        String label = "“" + query + "”";
        if (count >= 0) label += " · 共 " + count + " 个结果";
        content.addView(Ui.text(host, label, 11, Ui.color(host, R.color.sub), false));
        content.addView(Ui.spacer(host, 12));

        if (results.isEmpty()) {
            LinearLayout empty = Ui.column(host);
            empty.setGravity(Gravity.CENTER);
            empty.setPadding(0, Ui.dp(host, 60), 0, Ui.dp(host, 60));
            empty.addView(Ui.text(host, "没有找到相关内容，换个关键词试试", 13,
                    Ui.color(host, R.color.sub), false));
            content.addView(empty);
        } else {
            GridGroup grid = new GridGroup(host, 3);
            int gap = Ui.dp(host, 10);
            int cardW = (Ui.screenWidth(host) - Ui.dp(host, 32) - gap * 2) / 3;
            for (Models.Drama d : results) grid.addView(new DramaCard(host, d, cardW));
            content.addView(grid);
            if (nextUrl != null && !nextUrl.isEmpty()) {
                content.addView(Ui.spacer(host, 20));
                TextView more = Ui.button(host, "加载更多", false);
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                content.addView(more, lp);
                more.setOnClickListener(v -> doLoad(true));
            }
        }

        sv.addView(content);
        body.addView(sv, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }
}
