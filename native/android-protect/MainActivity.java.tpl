package __PACKAGE__;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Message;
import android.util.Log;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.InputStreamReader;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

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
    // Sites that embedded frames were opened on. A frame may move around inside these, but a frame that tries to
    // jump to some other site (ad redirects, "you won" game pages) is stopped.
    private static final Set<String> frameHosts = ConcurrentHashMap.newKeySet();

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (ADBLOCK) loadAdHosts();
        WebView wv = bridge.getWebView();
        wv.getSettings().setJavaScriptCanOpenWindowsAutomatically(false);
        // Pop-ups are asked for as new windows, and every new window is refused, so they never show and never
        // reach the phone's browser.
        wv.getSettings().setSupportMultipleWindows(true);
        wv.setWebChromeClient(new BridgeWebChromeClient(bridge) {
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                Log.i(TAG, "blocked pop-up window");
                return false;
            }
        });

        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                String h = u.getHost();
                if (h != null && !request.isForMainFrame() && "GET".equalsIgnoreCase(request.getMethod())) {
                    String acc = request.getRequestHeaders() == null ? null : request.getRequestHeaders().get("Accept");
                    if (acc != null && acc.startsWith("text/html")) frameHosts.add(h.toLowerCase());   // a page opening inside a frame
                }
                if (ADBLOCK) {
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
                    // inside an embedded page: never hand off to other apps, and never jump to a new site
                    if (!web) return true;
                    String h = u.getHost() == null ? "" : u.getHost().toLowerCase();
                    if (allowedHost(h) || frameHosts.contains(h) || sameSite(h)) return false;
                    if (ADBLOCK && isAd(h)) return true;
                    if (request.isRedirect()) return false;   // a server forwarding the frame's own page
                    Log.i(TAG, "blocked frame jumping to another site: " + u);
                    return true;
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

    // same site as a frame that is already open (e.g. www.example.com vs player.example.com)
    private static boolean sameSite(String host) {
        String base = site(host);
        for (String f : frameHosts) if (site(f).equals(base)) return true;
        return false;
    }
    private static String site(String h) {
        String[] p = h.split("\\.");
        if (p.length <= 2) return h;
        String last2 = p[p.length - 2] + "." + p[p.length - 1];
        // two-part endings like com.au / co.uk
        if (p[p.length - 2].length() <= 3 && p[p.length - 1].length() == 2 && p.length >= 3) return p[p.length - 3] + "." + last2;
        return last2;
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
