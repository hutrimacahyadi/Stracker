package id.stracker.app

import android.content.Intent
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.PopupMenu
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
    private lateinit var hostLabel: TextView
    private lateinit var lockIcon: ImageView
    private lateinit var loading: View
    private lateinit var errorView: View
    private val popups = ArrayList<WebView>()
    private val handler = Handler(Looper.getMainLooper())
    @Volatile private var seenToken: Pair<String, Long>? = null
    private var finished = false
    private var resetPending = false
    private val bearer = Regex("^Bearer\\s+(\\S+)$", RegexOption.IGNORE_CASE)

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    // Palet mengikuti tema sistem (terang/gelap) dan warna merek Stracker.
    private val night get() = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    private val cBg get() = if (night) 0xFF14161A.toInt() else 0xFFFFFFFF.toInt()
    private val cText get() = if (night) 0xFFE8EAEE.toInt() else 0xFF15181D.toInt()
    private val cMuted get() = if (night) 0xFF8B93A1.toInt() else 0xFF6B7380.toInt()
    private val cLine get() = if (night) 0xFF2C3038.toInt() else 0xFFE2E5EA.toInt()
    private val cBrand = 0xFF22D3A6.toInt()
    private val cOk get() = if (night) 0xFF3ECF82.toInt() else 0xFF14894A.toInt()
    private val cBad = 0xFFD23B3B.toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(cBg) }

        fun iconBtn(res: Int, desc: String, onClick: (View) -> Unit) = ImageButton(this).apply {
            setImageResource(res)
            contentDescription = desc
            imageTintList = ColorStateList.valueOf(cText)
            val tv = TypedValue()
            if (theme.resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, tv, true)) setBackgroundResource(tv.resourceId)
            else setBackgroundColor(Color.TRANSPARENT)
            setOnClickListener { onClick(it) }
        }

        // Kepala: tutup | judul + domain asli halaman yang sedang dibuka | menu
        val top = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(4), 0, dp(4), 0); setBackgroundColor(cBg)
        }
        top.addView(iconBtn(R.drawable.ic_close, "Tutup") { cancel() }, LinearLayout.LayoutParams(dp(48), dp(56)))
        val titles = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_VERTICAL }
        titles.addView(TextView(this).apply {
            text = "Masuk ke Stockbit"; textSize = 17f; setTextColor(cText); typeface = android.graphics.Typeface.DEFAULT_BOLD
        })
        val hostRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        lockIcon = ImageView(this).apply { setImageResource(R.drawable.ic_lock); imageTintList = ColorStateList.valueOf(cOk) }
        hostLabel = TextView(this).apply { text = "stockbit.com"; textSize = 12f; setTextColor(cMuted); maxLines = 1 }
        hostRow.addView(lockIcon, LinearLayout.LayoutParams(dp(12), dp(12)))
        hostRow.addView(hostLabel, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(5) })
        titles.addView(hostRow)
        top.addView(titles, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        top.addView(iconBtn(R.drawable.ic_more, "Menu") { showMenu(it) }, LinearLayout.LayoutParams(dp(48), dp(56)))

        bar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            progressTintList = ColorStateList.valueOf(cBrand)
            progressBackgroundTintList = ColorStateList.valueOf(cLine)
        }
        host = FrameLayout(this)
        root.addView(top)
        root.addView(bar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)))
        root.addView(host, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)

        main = newWebView()
        host.addView(main, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        buildOverlays()
        handler.postDelayed({ loading.visibility = View.GONE }, 12000)   // jaring pengaman: overlay tidak boleh menutup halaman selamanya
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

        override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
            if (view === main) errorView.visibility = View.GONE
            updateHost(view)
        }

        override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
            if (view === main && request?.isForMainFrame == true) {
                loading.visibility = View.GONE
                errorView.visibility = View.VISIBLE
            }
        }

        override fun onPageFinished(view: WebView?, url: String?) {
            updateHost(view)
            if (resetPending && url != null && Config.STOCKBIT_URL.containsMatchIn(url)) {
                resetPending = false
                val v = view ?: return
                v.evaluateJavascript("try{localStorage.clear();sessionStorage.clear()}catch(e){}") { v.loadUrl(Config.LOGIN_URL) }
                return
            }
            if (view === main && !resetPending && errorView.visibility != View.VISIBLE) loading.visibility = View.GONE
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
        updateHost(null)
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
        errorView.visibility = View.GONE
        loading.visibility = View.VISIBLE
        CookieManager.getInstance().removeAllCookies { main.loadUrl(Config.SB_HOME) }
    }

    /** Tampilkan domain asli halaman teratas (utama atau popup Google) supaya pengguna bisa memastikan sedang di situs resmi. */
    private fun updateHost(v: WebView?) {
        val top = popups.lastOrNull() ?: main
        if (v != null && v !== top) return
        val url = top.url ?: ""
        val h = try { Uri.parse(url).host } catch (e: Exception) { null }
        hostLabel.text = h ?: "stockbit.com"
        lockIcon.imageTintList = ColorStateList.valueOf(if (url.startsWith("https://")) cOk else cBad)
    }

    private fun showMenu(anchor: View) {
        PopupMenu(this, anchor).apply {
            menu.add(0, 1, 0, "Muat ulang")
            menu.add(0, 2, 1, "Ganti akun (reset sesi)")
            menu.add(0, 3, 2, "Tutup")
            setOnMenuItemClickListener {
                when (it.itemId) {
                    1 -> main.reload()
                    2 -> resetSession()
                    3 -> cancel()
                }
                true
            }
        }.show()
    }

    private fun centered(vararg views: View) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER
        setBackgroundColor(cBg); setPadding(dp(32), dp(32), dp(32), dp(32)); isClickable = true
        views.forEach { addView(it) }
    }

    private fun label(t: String, sp: Float, color: Int, bold: Boolean = false, top: Int = 0) = TextView(this).apply {
        text = t; textSize = sp; setTextColor(color); gravity = Gravity.CENTER
        if (bold) typeface = android.graphics.Typeface.DEFAULT_BOLD
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(top) }
    }

    /** Layar pemuatan bermerek + layar gagal terhubung (dengan tombol coba lagi), menutupi WebView sampai halaman siap. */
    private fun buildOverlays() {
        val logo = ImageView(this).apply { setImageResource(R.mipmap.ic_launcher) }
        val spin = ProgressBar(this).apply { indeterminateTintList = ColorStateList.valueOf(cBrand) }
        loading = centered(
            logo.also { it.layoutParams = LinearLayout.LayoutParams(dp(72), dp(72)) },
            spin.also { it.layoutParams = LinearLayout.LayoutParams(dp(28), dp(28)).apply { topMargin = dp(24) } },
            label("Membuka halaman login resmi Stockbit…", 13f, cMuted, top = 14),
        )
        val retry = Button(this).apply {
            text = "Coba lagi"; isAllCaps = false; setTextColor(0xFF06201A.toInt()); textSize = 15f
            typeface = android.graphics.Typeface.DEFAULT_BOLD
            background = GradientDrawable().apply { cornerRadius = dp(26).toFloat(); setColor(cBrand) }
            setPadding(dp(28), 0, dp(28), 0)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(48)).apply { topMargin = dp(20) }
            setOnClickListener { errorView.visibility = View.GONE; loading.visibility = View.VISIBLE; main.reload() }
        }
        errorView = centered(
            label("Halaman login tidak terbuka", 17f, cText, bold = true),
            label("Periksa koneksi internetmu, lalu coba lagi.", 13f, cMuted, top = 8),
            retry,
        ).apply { visibility = View.GONE }
        host.addView(loading, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        host.addView(errorView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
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
