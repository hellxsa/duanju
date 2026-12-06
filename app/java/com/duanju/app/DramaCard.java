package com.duanju.app;

import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** A poster card used in every grid. */
public class DramaCard extends LinearLayout {

    public DramaCard(Context c, final Models.Drama d, int widthPx) {
        super(c);
        setOrientation(VERTICAL);
        setLayoutParams(new ViewGroup.LayoutParams(widthPx, ViewGroup.LayoutParams.WRAP_CONTENT));

        FrameLayout holder = new FrameLayout(c);
        int posterH = Math.round(widthPx * 1.42f);
        holder.setLayoutParams(new LinearLayout.LayoutParams(widthPx, posterH));

        ImageView img = new ImageView(c);
        img.setScaleType(ImageView.ScaleType.CENTER_CROP);
        img.setBackgroundResource(R.drawable.bg_poster);
        img.setClipToOutline(true);
        holder.addView(img, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        ImageLoader.get(c).load(d.cover, img, widthPx, posterH);

        if (!d.score.isEmpty()) {
            TextView score = Ui.text(c, d.score, 10, Color.parseColor("#1A1200"), true);
            score.setBackground(Ui.round(c, Ui.color(c, R.color.accent), 6));
            score.setPadding(Ui.dp(c, 5), Ui.dp(c, 2), Ui.dp(c, 5), Ui.dp(c, 2));
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.gravity = Gravity.TOP | Gravity.END;
            lp.topMargin = Ui.dp(c, 6);
            lp.rightMargin = Ui.dp(c, 6);
            holder.addView(score, lp);
        }

        if (!d.eps.isEmpty()) {
            TextView eps = Ui.text(c, d.eps, 9, Color.WHITE, false);
            eps.setBackground(Ui.round(c, Color.parseColor("#B3000000"), 6));
            eps.setPadding(Ui.dp(c, 5), Ui.dp(c, 2), Ui.dp(c, 5), Ui.dp(c, 2));
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.gravity = Gravity.BOTTOM | Gravity.START;
            lp.leftMargin = Ui.dp(c, 6);
            lp.bottomMargin = Ui.dp(c, 6);
            holder.addView(eps, lp);
        }

        addView(holder);

        TextView title = Ui.text(c, d.title, 13, Ui.color(c, R.color.text), true);
        title.setMaxLines(2);
        title.setEllipsize(android.text.TextUtils.TruncateAt.END);
        title.setLineSpacing(Ui.dp(c, 2), 1f);
        LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tlp.topMargin = Ui.dp(c, 7);
        addView(title, tlp);

        String meta = d.metaLine();
        if (!meta.isEmpty()) {
            TextView m = Ui.text(c, meta, 10, Ui.color(c, R.color.sub), false);
            m.setMaxLines(1);
            m.setEllipsize(android.text.TextUtils.TruncateAt.END);
            LinearLayout.LayoutParams mlp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            mlp.topMargin = Ui.dp(c, 3);
            addView(m, mlp);
        }

        setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                openDetail(v.getContext(), d);
            }
        });

        setOnLongClickListener(new OnLongClickListener() {
            @Override
            public boolean onLongClick(View v) {
                try {
                    android.content.ClipboardManager cm =
                            (android.content.ClipboardManager) v.getContext()
                                    .getSystemService(Context.CLIPBOARD_SERVICE);
                    if (cm != null && d.title != null && !d.title.isEmpty()) {
                        cm.setPrimaryClip(android.content.ClipData.newPlainText("title", d.title));
                        Ui.toast(v.getContext(), "已复制剧名");
                    }
                } catch (Exception ignored) {}
                return true;
            }
        });
    }

    public static void openDetail(Context c, Models.Drama d) {
        Intent i = new Intent(c, DetailActivity.class);
        i.putExtra("id", d.id);
        i.putExtra("title", d.title);
        i.putExtra("cover", d.cover);
        c.startActivity(i);
    }
}
