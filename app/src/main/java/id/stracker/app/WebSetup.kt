package id.stracker.app

import android.annotation.SuppressLint
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature

object WebSetup {
    /** Setelan WebView untuk halaman Stockbit/Google (login dan pembaruan sesi). */
    @SuppressLint("SetJavaScriptEnabled", "RequiresFeature")
    fun forLogin(wv: WebView): String {
        val ua = Config.chromeUa(wv)
        wv.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            userAgentString = ua
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(true)          // popup Google Sign-In harus punya jendela anak yang sungguhan
            allowFileAccess = false
            allowContentAccess = false
            setSupportZoom(false)
            mediaPlaybackRequiresUserGesture = true
        }
        // WebView menambah header X-Requested-With: <package>; header ini ikut dipakai Google untuk mendeteksi WebView.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
            WebSettingsCompat.setRequestedWithHeaderOriginAllowList(wv.settings, emptySet())
        }
        val cm = CookieManager.getInstance()
        cm.setAcceptCookie(true)
        cm.setAcceptThirdPartyCookies(wv, true)
        return ua
    }
}
