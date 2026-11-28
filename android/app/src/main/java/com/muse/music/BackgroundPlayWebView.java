package com.muse.music;

import android.content.Context;
import android.util.AttributeSet;
import android.view.View;
import com.getcapacitor.CapacitorWebView;

/**
 * Custom CapacitorWebView that prevents Android Chromium from pausing background
 * audio/YouTube streams when MainActivity moves to the background or screen turns off.
 */
public class BackgroundPlayWebView extends CapacitorWebView {

    public BackgroundPlayWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    @Override
    protected void onVisibilityChanged(View changedView, int visibility) {
        if (visibility != View.VISIBLE && MainActivity.shouldKeepWebViewPlaying()) {
            super.onVisibilityChanged(changedView, View.VISIBLE);
            return;
        }
        super.onVisibilityChanged(changedView, visibility);
    }

    @Override
    public void onWindowVisibilityChanged(int visibility) {
        if (visibility != View.VISIBLE && MainActivity.shouldKeepWebViewPlaying()) {
            super.onWindowVisibilityChanged(View.VISIBLE);
            return;
        }
        super.onWindowVisibilityChanged(visibility);
    }
}
