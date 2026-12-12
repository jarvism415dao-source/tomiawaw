package com.kopikita.mobile;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

public final class MainActivity extends Activity {
    private static final String APP_URL = "https://jarvism415dao-source.github.io/tomiawaw/";
    private static final String APP_HOST = "jarvism415dao-source.github.io";

    private WebView webView;
    private View errorPanel;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.rgb(246, 247, 244));
        getWindow().setNavigationBarColor(Color.rgb(246, 247, 244));
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);

        FrameLayout root = new FrameLayout(this);
        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(246, 247, 244));
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        webView.addJavascriptInterface(new NativeBridge(), "KopiKitaAndroid");
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("kopikita".equals(uri.getScheme()) && "auth-callback".equals(uri.getHost())) {
                    openInviteCallback(uri);
                    return true;
                }
                if (("http".equals(uri.getScheme()) || "https".equals(uri.getScheme()))
                        && APP_HOST.equals(uri.getHost())) {
                    return false;
                }
                if ("http".equals(uri.getScheme()) || "https".equals(uri.getScheme())) {
                    openExternalLink(uri);
                    return true;
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                errorPanel.setVisibility(View.GONE);
                webView.setVisibility(View.VISIBLE);
            }

            @Override
            public void onReceivedError(
                    WebView view,
                    WebResourceRequest request,
                    android.webkit.WebResourceError error
            ) {
                if (request.isForMainFrame()) showConnectionError();
            }
        });

        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
        errorPanel = createErrorPanel();
        errorPanel.setVisibility(View.GONE);
        root.addView(errorPanel, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
        setContentView(root);

        Uri callback = getIntent().getData();
        if (isInviteCallback(callback)) {
            openInviteCallback(callback);
        } else {
            webView.loadUrl(APP_URL);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        Uri callback = intent.getData();
        if (isInviteCallback(callback)) openInviteCallback(callback);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    private boolean isInviteCallback(Uri uri) {
        return uri != null
                && "kopikita".equals(uri.getScheme())
                && "auth-callback".equals(uri.getHost());
    }

    private void openInviteCallback(Uri callback) {
        Uri.Builder target = Uri.parse(APP_URL).buildUpon();
        if (callback.getEncodedQuery() != null) {
            target.encodedQuery(callback.getEncodedQuery());
        }
        if (callback.getEncodedFragment() != null) {
            target.encodedFragment(callback.getEncodedFragment());
        }
        errorPanel.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
        webView.loadUrl(target.build().toString());
    }

    private void openExternalLink(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (android.content.ActivityNotFoundException ignored) {
            showConnectionError();
        }
    }

    private View createErrorPanel() {
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setPadding(32, 32, 32, 32);
        panel.setBackgroundColor(Color.rgb(246, 247, 244));

        TextView title = new TextView(this);
        title.setText("Tidak dapat terhubung");
        title.setTextColor(Color.rgb(33, 45, 37));
        title.setTextSize(22);
        title.setGravity(Gravity.CENTER);
        panel.addView(title);

        TextView description = new TextView(this);
        description.setText("Periksa koneksi internet, lalu coba muat KopiKita kembali.");
        description.setTextColor(Color.rgb(98, 109, 101));
        description.setTextSize(16);
        description.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams descriptionParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        descriptionParams.topMargin = 12;
        panel.addView(description, descriptionParams);

        Button retry = new Button(this);
        retry.setText("Coba lagi");
        retry.setOnClickListener(view -> webView.loadUrl(APP_URL));
        LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        retryParams.topMargin = 16;
        panel.addView(retry, retryParams);
        return panel;
    }

    private void showConnectionError() {
        webView.setVisibility(View.GONE);
        errorPanel.setVisibility(View.VISIBLE);
    }

    private static final class NativeBridge {
        @JavascriptInterface
        public boolean isNativeApp() {
            return true;
        }
    }
}
