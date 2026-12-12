package com.rasf3d.platform;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

public final class MainActivity extends Activity {
    private static final int INK = 0xff11132a;
    private static final int VIOLET = 0xff6d48f5;
    private static final int MINT = 0xff76edce;
    private static final int TYPE_PRIMARY = 1;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        ScrollView screen = new ScrollView(this);
        screen.setBackgroundColor(INK);
        screen.setFillViewport(true);
        LinearLayout content = new LinearLayout(this);
        content.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(26), dp(44), dp(26), dp(36));
        content.setGravity(Gravity.CENTER_VERTICAL);
        screen.addView(content);

        ImageView logo = new ImageView(this);
        logo.setImageResource(com.rasf3d.platform.R.drawable.rasf_logo);
        logo.setContentDescription(getString(R.string.app_name));
        LinearLayout.LayoutParams imageSize = new LinearLayout.LayoutParams(dp(90), dp(90));
        imageSize.bottomMargin = dp(18);
        content.addView(logo, imageSize);

        content.addView(label(getString(R.string.app_name), 19, MINT, true));
        content.addView(label(getString(R.string.headline), 38, Color.WHITE, true));
        TextView detail = label(getString(R.string.subtitle), 16, 0xffdbd8eb, false);
        detail.setPadding(0, dp(10), 0, dp(22));
        content.addView(detail);
        content.addView(action(R.string.print, "quote", TYPE_PRIMARY));
        content.addView(action(R.string.store, "store", 0));
        content.addView(action(R.string.orders, "orders", 0));
        setContentView(screen);
    }

    private int dp(int size) {
        return Math.round(size * getResources().getDisplayMetrics().density);
    }

    private TextView label(String text, int size, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(size);
        view.setTextColor(color);
        if (bold) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        return view;
    }

    private Button action(int labelId, String route, int type) {
        Button button = new Button(this);
        button.setText(labelId);
        button.setTextSize(16);
        button.setTextColor(Color.WHITE);
        button.setAllCaps(false);
        button.setGravity(Gravity.CENTER);
        GradientDrawable background = new GradientDrawable();
        background.setColor(type == TYPE_PRIMARY ? VIOLET : 0xff252641);
        background.setCornerRadius(dp(12));
        button.setBackground(background);
        button.setBackgroundTintList(ColorStateList.valueOf(type == TYPE_PRIMARY ? VIOLET : 0xff252641));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, dp(54));
        params.topMargin = dp(10);
        button.setLayoutParams(params);
        button.setOnClickListener(view -> open(route));
        return button;
    }

    private void open(String route) {
        if (BuildConfig.SITE_URL.isEmpty()) {
            Toast.makeText(this, R.string.not_configured, Toast.LENGTH_LONG).show();
            return;
        }
        Uri uri = Uri.parse(BuildConfig.SITE_URL).buildUpon().fragment(route).build();
        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
        Bundle customTab = new Bundle();
        customTab.putBinder("android.support.customtabs.extra.SESSION", null);
        intent.putExtras(customTab);
        intent.putExtra("android.support.customtabs.extra.TOOLBAR_COLOR", INK);
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException error) {
            Toast.makeText(this, R.string.no_browser, Toast.LENGTH_LONG).show();
        }
    }
}
