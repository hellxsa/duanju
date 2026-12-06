package com.duanju.app;

import android.content.Context;
import android.view.View;
import android.view.ViewGroup;

/** Wrapping row layout for chips and tags. */
public class FlowLayout extends ViewGroup {

    private final int gap;
    private final int lineGap;

    public FlowLayout(Context c) {
        this(c, 8, 8);
    }

    public FlowLayout(Context c, int gapDp, int lineGapDp) {
        super(c);
        this.gap = Ui.dp(c, gapDp);
        this.lineGap = Ui.dp(c, lineGapDp);
    }

    @Override
    protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
        int width = MeasureSpec.getSize(widthMeasureSpec);
        int x = 0, y = 0, lineH = 0;
        for (int i = 0; i < getChildCount(); i++) {
            View child = getChildAt(i);
            if (child.getVisibility() == GONE) continue;
            child.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.AT_MOST),
                    MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
            int cw = child.getMeasuredWidth();
            int ch = child.getMeasuredHeight();
            if (x > 0 && x + cw > width) {
                x = 0;
                y += lineH + lineGap;
                lineH = 0;
            }
            x += cw + gap;
            lineH = Math.max(lineH, ch);
        }
        setMeasuredDimension(width, y + lineH);
    }

    @Override
    protected void onLayout(boolean changed, int l, int t, int r, int b) {
        int width = r - l;
        int x = 0, y = 0, lineH = 0;
        for (int i = 0; i < getChildCount(); i++) {
            View child = getChildAt(i);
            if (child.getVisibility() == GONE) continue;
            int cw = child.getMeasuredWidth();
            int ch = child.getMeasuredHeight();
            if (x > 0 && x + cw > width) {
                x = 0;
                y += lineH + lineGap;
                lineH = 0;
            }
            child.layout(x, y, x + cw, y + ch);
            x += cw + gap;
            lineH = Math.max(lineH, ch);
        }
    }
}
