package id.stracker.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.widget.Toast
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import org.json.JSONObject

class MainActivity : AppCompatActivity() {
    private companion object { const val BOOT_TIMEOUT_MS = 20_000L }

    private lateinit var web: WebView
    private lateinit var assetServer: AssetServer
    private var ua = ""
    private var otaName: String? = null              // versi OTA sesi ini; null = isi APK
    private var trial = false                        // true sampai halaman memanggil appReady()
    private val watchdog = Handler(Looper.getMainLooper())
    private val giveUp = Runnable { rollbackUpdate() }
    private var chooserCb: ValueCallback<Array<Uri>>? = null

    private val loginLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        if (r.resultCode == RESULT_OK) {
            prefs().edit().putBoolean("freshLogin", false).apply()
            val d = r.data
            val o = JSONObject().put("done", true).put("exp", d?.getLongExtra("exp", 0L) ?: 0L)
            d?.getStringExtra("token")?.let { o.put("token", it) }
            js("window.__sn&&window.__sn.onLogin(${JSONObject.quote(o.toString())})")
        }
    }
    private val chooserLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        chooserCb?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data))
        chooserCb = null
    }
    private val notifPerm = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        otaName = OtaUpdater.start(this)
        trial = OtaUpdater.isTrial(this, otaName)
        assetServer = AssetServer(this, OtaUpdater.dir(this, otaName))
        web = WebView(this)
        setContentView(web)
        ua = Config.chromeUa(web)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            userAgentString = ua
            setSupportMultipleWindows(true)      // window.open / target=_blank dialihkan ke browser (lihat onCreateWindow)
            setSupportZoom(false)
        }
        web.addJavascriptInterface(Bridge(this), "StrackerNative")
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                val r = request ?: return null
                return StockbitProxy.handle(r, ua) ?: assetServer.handle(r)
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val u = request?.url ?: return true
                if (u.host == Config.APP_HOST) return false
                openExternal(u)
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onCreateWindow(view: WebView?, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message?): Boolean {
                val msg = resultMsg ?: return false
                val tmp = WebView(this@MainActivity)
                var handled = false
                fun go(u: Uri?) {
                    if (handled || u == null) return
                    handled = true
                    openExternal(u)
                    Handler(Looper.getMainLooper()).post { tmp.destroy() }
                }
                tmp.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean { go(request?.url); return true }
                    override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) { go(url?.let { Uri.parse(it) }) }
                }
                (msg.obj as WebView.WebViewTransport).webView = tmp
                msg.sendToTarget()
                return true
            }

            override fun onShowFileChooser(webView: WebView?, filePathCallback: ValueCallback<Array<Uri>>?, params: FileChooserParams?): Boolean {
                chooserCb?.onReceiveValue(null)
                chooserCb = filePathCallback
                val intent = try { params?.createIntent() } catch (e: Exception) { null }
                    ?: Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                return try { chooserLauncher.launch(intent); true } catch (e: Exception) {
                    chooserCb?.onReceiveValue(null); chooserCb = null; false
                }
            }
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                web.evaluateJavascript("!!(window.strackerBack && window.strackerBack())") { if (it != "true") finish() }
            }
        })
        web.loadUrl(Config.APP_URL)
        OtaUpdater.check(this) { ver ->
            runOnUiThread { Toast.makeText(this, "Pembaruan ($ver) siap. Tutup lalu buka lagi aplikasi.", Toast.LENGTH_LONG).show() }
        }
        askNotificationOnce()
        RefreshWorker.schedule(this)
    }

    /** Dipanggil halaman setelah app.js selesai boot. */
    fun appReady() {
        watchdog.removeCallbacks(giveUp)
        trial = false
        otaName?.let { OtaUpdater.confirm(this, it) }
        openFromIntent()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        openFromIntent()
    }

    private fun openFromIntent() {
        val sym = intent.getStringExtra("sym")?.takeIf { it.matches(Regex("[A-Z]{4}")) } ?: return
        intent.removeExtra("sym")
        js("window.strackerOpen&&window.strackerOpen('$sym')")
    }

    private fun rollbackUpdate() {
        val name = otaName ?: return
        if (!trial) return
        trial = false
        OtaUpdater.rollback(this, name)
        Toast.makeText(this, "Pembaruan gagal dibuka. Kembali ke versi sebelumnya.", Toast.LENGTH_LONG).show()
        recreate()
    }

    // Hitung mundur hanya saat aplikasi terlihat: WebView di latar belakang bisa sangat lambat
    override fun onResume() {
        super.onResume()
        if (trial) watchdog.postDelayed(giveUp, BOOT_TIMEOUT_MS)
    }

    override fun onPause() {
        watchdog.removeCallbacks(giveUp)
        super.onPause()
    }

    private fun askNotificationOnce() {
        if (Build.VERSION.SDK_INT < 33) return
        val prefs = getSharedPreferences("stracker", MODE_PRIVATE)
        if (prefs.getBoolean("notifAsked", false)) return
        prefs.edit().putBoolean("notifAsked", true).apply()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            notifPerm.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private fun js(code: String) { web.evaluateJavascript(code, null) }

    private fun openExternal(u: Uri) {
        if (u.scheme != "https" && u.scheme != "http") return
        try { startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (e: Exception) { /* tidak ada browser */ }
    }

    private fun prefs() = getSharedPreferences("stracker", MODE_PRIVATE)

    /** Sign out: hapus semua cookie WebView. Login berikutnya dibuka "fresh" (localStorage Stockbit ikut dibersihkan). */
    fun applyBars(bg: String, lightBars: Boolean) {
        val c = try { Color.parseColor(bg) } catch (e: Exception) { return }
        window.statusBarColor = c
        window.navigationBarColor = c
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = lightBars
            isAppearanceLightNavigationBars = lightBars
        }
    }

    fun clearSession() {
        val cm = CookieManager.getInstance()
        stopService(Intent(this, LiveService::class.java))
        Store.clearToken(this)
        cm.removeAllCookies(null)
        cm.flush()
        prefs().edit().putBoolean("freshLogin", true).apply()
    }

    fun startLogin() {
        val fresh = prefs().getBoolean("freshLogin", false)
        loginLauncher.launch(Intent(this, LoginActivity::class.java).putExtra("fresh", fresh))
    }

    fun startRenew(id: String, before: String) {
        SessionRenewer(this, before) { res ->
            js("window.__sn&&window.__sn.resolve(${JSONObject.quote(id)},${JSONObject.quote(res.toString())})")
        }.start()
    }

    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }

    fun sendUpdateStatus(json: String) {
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('st-update',{detail:$json}))", null)
    }
}
