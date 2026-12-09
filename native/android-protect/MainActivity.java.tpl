package __PACKAGE__;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.InputStreamReader;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/**
 * Self-Development School app with built-in protection (added by native/android-protect/apply.js at build time):
 *  - Ad blocker: requests to known ad / tracker servers are answered with nothing, in every frame.
 *  - Pop-ups: no page can open a pop-up or new window.
 *  - Redirects: nothing can move the app away from your site. Your site's own links to other sites
 *    are sent through a private channel ("AscentNative") that only your site can use, and open in the browser.
 */
public class MainActivity extends BridgeActivity {
    private static final String TAG = "AscentProtect";
    private static final String APP_ORIGIN = "__ORIGIN__";
    private static final String APP_HOST = "__HOST__";
    private static final String[] ALLOWED_SUFFIXES = new String[] { __ALLOWED__ };
    private static final boolean ADBLOCK = __ADBLOCK__;
    private static volatile Set<String> adHosts = Collections.emptySet();

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (ADBLOCK) loadAdHosts();
        WebView wv = bridge.getWebView();
        wv.getSettings().setJavaScriptCanOpenWindowsAutomatically(false);
        wv.getSettings().setSupportMultipleWindows(false);

        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (ADBLOCK) {
                    Uri u = request.getUrl();
                    String h = u.getHost();
                    if (h != null && isAd(h.toLowerCase())) {
                        return new WebResourceResponse("text/plain", "utf-8", 204, "No Content", Collections.<String, String>emptyMap(), new ByteArrayInputStream(new byte[0]));
                    }
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase();
                boolean web = scheme.equals("http") || scheme.equals("https");
                if (!request.isForMainFrame()) {
                    // inside an embedded page: it may move around within its own frame, but never hand off to other apps
                    return !web;
                }
                if (web && allowedHost(u.getHost())) return super.shouldOverrideUrlLoading(view, request);
                Log.i(TAG, "blocked jump away from the app: " + u);
                return true;
            }
        });

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            Set<String> rules = new HashSet<>();
            rules.add(APP_ORIGIN);
            WebViewCompat.addWebMessageListener(wv, "AscentNative", rules, (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                if (!isMainFrame || message == null || message.getData() == null) return;
                Uri u = Uri.parse(message.getData());
                String s = u.getScheme() == null ? "" : u.getScheme().toLowerCase();
                if (!s.equals("https") && !s.equals("http")) return;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE));
                } catch (Exception e) {
                    Log.w(TAG, "could not open " + u, e);
                }
            });
        }
    }

    private static boolean allowedHost(String host) {
        if (host == null) return false;
        host = host.toLowerCase();
        if (host.equals(APP_HOST)) return true;
        for (String s : ALLOWED_SUFFIXES) if (host.equals(s) || host.endsWith("." + s)) return true;
        return false;
    }

    private static boolean isAd(String host) {
        Set<String> set = adHosts;
        if (set.isEmpty() || allowedHost(host)) return false;
        String h = host;
        while (true) {
            if (set.contains(h)) return true;
            int i = h.indexOf('.');
            if (i < 0 || h.indexOf('.', i + 1) < 0) return false;   // stop at the registrable part
            h = h.substring(i + 1);
        }
    }

    private void loadAdHosts() {
        new Thread(() -> {
            Set<String> s = new HashSet<>();
            try (BufferedReader r = new BufferedReader(new InputStreamReader(getAssets().open("adhosts.txt"), "UTF-8"))) {
                String line;
                while ((line = r.readLine()) != null) {
                    line = line.trim();
                    if (!line.isEmpty()) s.add(line);
                }
            } catch (Exception e) {
                Log.w(TAG, "ad list missing", e);
            }
            adHosts = s;
            Log.i(TAG, "ad blocker loaded " + s.size() + " servers");
        }).start();
    }
}
