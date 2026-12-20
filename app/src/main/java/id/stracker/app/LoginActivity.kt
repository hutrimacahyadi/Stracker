package id.stracker.app

import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity

/**
 * Login Stockbit di WebView (termasuk "Masuk dengan Google"), ala Omnidex-WebView:
 *  - UA dibuat seperti Chrome Mobile + header X-Requested-With dimatikan (lihat WebSetup), supaya Google tidak menolak.
 *  - Popup (window.open) dari Google Sign-In dibuka sebagai WebView anak yang tetap terhubung ke opener.
 *  - Cookie pihak ketiga aktif dan disimpan; sesi bertahan di CookieManager.
 *  - Selesai hanya kalau halaman utama sudah di stockbit.com di luar jalur login DAN ada token valid
 *    (localStorage "at", header Authorization, atau cookie sb_social_access_token).
 */
class LoginActivity : AppCompatActivity() {
    private lateinit var host: FrameLayout
    private lateinit var main: WebView
    private lateinit var bar: ProgressBar
    private val popups = ArrayList<WebView>()
    private val handler = Handler(Looper.getMainLooper())
    @Volatile private var seenToken: Pair<String, Long>? = null
    private var finished = false
    private var resetPending = false
    private val bearer = Regex("^Bearer\\s+(\\S+)$", RegexOption.IGNORE_CASE)

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val top = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(14), dp(4), dp(6), dp(4))
        }
        top.addView(TextView(this).apply { text = "Login Stockbit"; textSize = 16f }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        fun btn(label: String, onClick: () -> Unit) = Button(this, null, android.R.attr.borderlessButtonStyle).apply {
            text = label; isAllCaps = false; setOnClickListener { onClick() }
        }
        top.addView(btn("Reset") { resetSession() })
        top.addView(btn("Muat ulang") { main.reload() })
        top.addView(btn("Tutup") { cancel() })
        bar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100 }
        host = FrameLayout(this)
        root.addView(top)
        root.addView(bar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)))
        root.addView(host, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)

        main = newWebView()
        host.addView(main, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        // "fresh" = habis Sign out: bersihkan cookie + localStorage Stockbit dulu supaya token lama tidak terbaca lagi.
        if (intent.getBooleanExtra("fresh", false)) resetSession()
        else main.loadUrl(intent.getStringExtra("url") ?: Config.LOGIN_URL)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    popups.isNotEmpty() -> closePopup(popups.last())
                    main.canGoBack() -> main.goBack()
                    else -> cancel()
                }
            }
        })
        handler.postDelayed(poller, 1000)
    }

    private fun newWebView(): WebView {
        val wv = WebView(this)
        wv.setBackgroundColor(Color.TRANSPARENT)
        WebSetup.forLogin(wv)
        wv.webViewClient = client
        wv.webChromeClient = chrome
        return wv
    }

    private val client = object : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
            val r = request ?: return null
            val h = r.url.host ?: return null
            if (h == "stockbit.com" || h.endsWith(".stockbit.com")) {
                val a = r.requestHeaders["Authorization"] ?: r.requestHeaders["authorization"]
                val t = a?.let { bearer.find(it)?.groupValues?.get(1) }
                if (t != null && !resetPending && Jwt.valid(t)) seenToken = t to (Jwt.exp(t) ?: 0L)
            }
            return null
        }

        override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
            val s = request?.url?.scheme ?: return true
            return !(s == "https" || s == "http" || s == "about")   // blokir intent:, market:, dsb.
        }

        override fun onPageFinished(view: WebView?, url: String?) {
            if (resetPending && url != null && Config.STOCKBIT_URL.containsMatchIn(url)) {
                resetPending = false
                val v = view ?: return
                v.evaluateJavascript("try{localStorage.clear();sessionStorage.clear()}catch(e){}") { v.loadUrl(Config.LOGIN_URL) }
            }
        }
    }

    private val chrome = object : WebChromeClient() {
        override fun onProgressChanged(view: WebView?, newProgress: Int) {
            bar.progress = newProgress
            bar.visibility = if (newProgress >= 100) android.view.View.GONE else android.view.View.VISIBLE
        }

        override fun onCreateWindow(view: WebView?, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message?): Boolean {
            val msg = resultMsg ?: return false
            val child = newWebView()
            host.addView(child, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            popups.add(child)
            (msg.obj as WebView.WebViewTransport).webView = child
            msg.sendToTarget()
            return true
        }

        override fun onCloseWindow(window: WebView?) { window?.let { closePopup(it) } }
    }

    private fun closePopup(w: WebView) {
        popups.remove(w)
        host.removeView(w)
        w.destroy()
    }

    private val poller = object : Runnable {
        override fun run() {
            if (finished) return
            check()
            handler.postDelayed(this, 1000)
        }
    }

    private fun check() {
        if (resetPending) return   // sedang membersihkan sesi lama; jangan anggap token lama sebagai login baru
        val url = main.url ?: return
        if (!Config.STOCKBIT_URL.containsMatchIn(url) || Config.LOGIN_PATH.containsMatchIn(url)) return
        main.evaluateJavascript(TokenJs.READ) { raw ->
            if (finished) return@evaluateJavascript
            val tok = listOfNotNull(TokenJs.parse(raw), seenToken).firstOrNull { Jwt.valid(it.first) }
            if (tok != null || Jwt.cookieToken() != null) done(tok)   // login Google: token hanya di cookie, tok bisa null
        }
    }

    private fun done(tok: Pair<String, Long>?) {
        if (finished) return
        finished = true
        CookieManager.getInstance().flush()
        setResult(RESULT_OK, Intent().putExtra("token", tok?.first).putExtra("exp", tok?.second ?: 0L))
        finish()
    }

    private fun cancel() {
        finished = true
        setResult(RESULT_CANCELED)
        finish()
    }

    /** Hapus cookie + localStorage Stockbit di WebView (ganti akun / sesi macet), lalu buka halaman login lagi. */
    private fun resetSession() {
        seenToken = null
        resetPending = true
        CookieManager.getInstance().removeAllCookies { main.loadUrl(Config.SB_HOME) }
    }

    override fun onDestroy() {
        finished = true
        handler.removeCallbacksAndMessages(null)
        for (p in popups.toList()) { host.removeView(p); p.destroy() }
        popups.clear()
        host.removeAllViews()
        main.destroy()
        super.onDestroy()
    }
}
