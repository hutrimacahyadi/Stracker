package id.stracker.app

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import org.json.JSONObject

/**
 * Padanan renewSession() di background.js: buka stockbit.com di WebView tak terlihat (1x1 px) supaya halaman
 * Stockbit memperbarui token, tunggu sampai token berubah (maks. 25 detik), lalu tutup.
 * Hasil: {token, exp, cookie}. "cookie" true kalau ada token valid di cookie sesi (login Google).
 */
class SessionRenewer(private val act: Activity, private val before: String, private val onDone: (JSONObject) -> Unit) {
    private val handler = Handler(Looper.getMainLooper())
    private var wv: WebView? = null
    private var finished = false
    private val started = System.currentTimeMillis()

    fun start() {
        val w = WebView(act)
        WebSetup.forLogin(w)
        w.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val s = request?.url?.scheme ?: return true
                return !(s == "https" || s == "http" || s == "about")
            }
        }
        w.alpha = 0f
        act.findViewById<ViewGroup>(android.R.id.content).addView(w, FrameLayout.LayoutParams(1, 1))
        wv = w
        w.loadUrl(Config.SB_HOME)
        handler.postDelayed(tick, 1500)
    }

    private val tick = object : Runnable {
        override fun run() {
            if (finished) return
            val w = wv ?: return
            w.evaluateJavascript(TokenJs.READ) { raw ->
                if (finished) return@evaluateJavascript
                val js = TokenJs.parse(raw)?.takeIf { Jwt.valid(it.first) }
                val timedOut = System.currentTimeMillis() - started > 25000
                if ((js != null && js.first != before) || timedOut) finish(js)
            }
            handler.postDelayed(this, 1000)
        }
    }

    private fun finish(js: Pair<String, Long>?) {
        if (finished) return
        finished = true
        handler.removeCallbacksAndMessages(null)
        android.webkit.CookieManager.getInstance().flush()
        val out = JSONObject().put("cookie", Jwt.cookieToken() != null)
        if (js != null) out.put("token", js.first).put("exp", js.second)
        wv?.let { (it.parent as? ViewGroup)?.removeView(it); it.destroy() }
        wv = null
        onDone(out)
    }
}
