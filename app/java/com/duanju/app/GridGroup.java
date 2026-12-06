package com.duanju.app;

import android.content.Context;
import android.view.View;
import android.view.ViewGroup;

/** A simple fixed-column grid that measures its own height (works inside ScrollView). */
public class GridGroup extends ViewGroup {

    private final int cols;
    private final int gap;
    private final int rowGap;

    public GridGroup(Context c, int cols) {
        this(c, cols, 10, 16);
    }

    public GridGroup(Context c, int cols, int gapDp, int rowGapDp) {
        super(c);
        this.cols = cols;
        this.gap = Ui.dp(c, gapDp);
        this.rowGap = Ui.dp(c, rowGapDp);
    }

    @Override
    protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
        int width = MeasureSpec.getSize(widthMeasureSpec);
        int childW = cols <= 1 ? width : (width - gap * (cols - 1)) / cols;
        int rows = (getChildCount() + cols - 1) / cols;
        int[] rowH = new int[Math.max(rows, 1)];
        for (int i = 0; i < getChildCount(); i++) {
            View child = getChildAt(i);
            if (child.getVisibility() == GONE) continue;
            child.measure(MeasureSpec.makeMeasureSpec(childW, MeasureSpec.EXACTLY),
                    MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
            int r = i / cols;
            rowH[r] = Math.max(rowH[r], child.getMeasuredHeight());
        }
        int total = 0;
        for (int r = 0; r < rows; r++) {
            total += rowH[r];
            if (r < rows - 1) total += rowGap;
        }
        setMeasuredDimension(width, total);
    }

    @Override
    protected void onLayout(boolean changed, int l, int t, int r, int b) {
        int width = r - l;
        int childW = cols <= 1 ? width : (width - gap * (cols - 1)) / cols;
        int x = 0;
        int y = 0;
        int rowMax = 0;
        int col = 0;
        for (int i = 0; i < getChildCount(); i++) {
            View child = getChildAt(i);
            if (child.getVisibility() == GONE) continue;
            int h = child.getMeasuredHeight();
            child.layout(x, y, x + childW, y + h);
            rowMax = Math.max(rowMax, h);
            col++;
            if (col == cols) {
                col = 0;
                x = 0;
                y += rowMax + rowGap;
                rowMax = 0;
            } else {
                x += childW + gap;
            }
        }
    }
}
