package com.nsca.driver.wip;

import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.graphics.drawable.StateListDrawable;
import android.view.Gravity;
import android.widget.Button;
import android.widget.FrameLayout;

/** Shared task/profile camera controls; capture and save behavior stays in the activities. */
final class CameraCaptureControls {
    private CameraCaptureControls() {}
    static int dp(Context context,int value) {
        return Math.round(value*context.getResources().getDisplayMetrics().density);
    }
    static Button action(Context context,FrameLayout parent,String label,int gravity,int width,Runnable action) {
        Button button=new Button(context);button.setText(label);button.setAllCaps(false);
        button.setTextSize(14);button.setPadding(dp(context,6),0,dp(context,6),0);button.setMaxLines(2);
        parent.addView(button,new FrameLayout.LayoutParams(dp(context,width),dp(context,64),gravity));
        button.setOnClickListener(view->action.run());return button;
    }
    static Button shutter(Context context,FrameLayout parent,Runnable capture) {
        Button button=new Button(context);button.setText("");button.setContentDescription("Take photo");
        button.setAllCaps(false);button.setTextColor(Color.BLACK);button.setTextSize(14);
        button.setPadding(0,0,0,0);button.setMinimumWidth(0);button.setMinimumHeight(0);
        button.setBackgroundTintList(null);
        StateListDrawable background=new StateListDrawable();
        background.addState(new int[]{-android.R.attr.state_enabled},circle(context,0xff7d8590,0xff9ba3ad));
        background.addState(new int[]{android.R.attr.state_pressed},circle(context,0xffcbd5e1,Color.WHITE));
        background.addState(new int[]{android.R.attr.state_focused},circle(context,Color.WHITE,0xff65b5ff));
        background.addState(new int[]{},circle(context,Color.WHITE,Color.WHITE));
        button.setBackground(background);
        parent.addView(button,new FrameLayout.LayoutParams(dp(context,80),dp(context,80),Gravity.CENTER));
        button.setOnClickListener(view->capture.run());return button;
    }
    private static Drawable circle(Context context,int fill,int ring) {
        GradientDrawable outer=new GradientDrawable();outer.setShape(GradientDrawable.OVAL);
        outer.setColor(Color.BLACK);outer.setStroke(dp(context,3),ring);
        GradientDrawable inner=new GradientDrawable();inner.setShape(GradientDrawable.OVAL);inner.setColor(fill);
        LayerDrawable layers=new LayerDrawable(new Drawable[]{outer,inner});int gap=dp(context,9);
        layers.setLayerInset(1,gap,gap,gap,gap);return layers;
    }
}
