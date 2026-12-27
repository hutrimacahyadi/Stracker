package id.stracker.app

import android.content.Intent
import android.net.Uri
import android.util.Base64
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject

/**
 * Jembatan JS -> native, hanya dipasang di WebView aplikasi (origin appassets.androidplatform.net),
 * tidak pernah di WebView login. Semua metode dipanggil dari thread JavaBridge, bukan thread UI.
 */
class Bridge(private val act: MainActivity) {
    private val sbHost = Regex("^(?:[^.]+\\.)*stockbit\\.com$")

    @JavascriptInterface fun openLogin() = act.runOnUiThread { act.startLogin() }

    // Selaraskan warna status bar / bar navigasi dengan tema aplikasi (Sistem/Terang/Gelap dipilih di Pengaturan)
    @JavascriptInterface fun setBars(bg: String, light: Boolean) = act.runOnUiThread { act.applyBars(bg, light) }

    // Tanda versi ini sehat; tanpa panggilan ini, OTA baru digulung balik
    @JavascriptInterface fun appReady() = act.runOnUiThread { act.appReady() }

    @JavascriptInterface fun setWidget(json: String) {
        val data = org.json.JSONObject(json)
        Store.save(act, data)
        if (data.has("watch")) RefreshWorker.now(act)   // nama, grafik, dan perubahan diambil native
    }

    @JavascriptInterface fun checkUpdate() = OtaUpdater.query(act) { r -> act.runOnUiThread { act.sendUpdateStatus(r.toString()) } }

    // Activity dibuat ulang: AssetServer baru memakai versi OTA yang sudah diunduh
    @JavascriptInterface fun applyUpdate() = act.runOnUiThread { act.recreate() }

    @JavascriptInterface fun clearSession() = act.runOnUiThread { act.clearSession() }

    @JavascriptInterface fun renew(id: String, before: String) = act.runOnUiThread { act.startRenew(id, before) }

    @JavascriptInterface fun getCookies(filter: String): String {
        val f = try { JSONObject(filter) } catch (e: Exception) { JSONObject() }
        val want = f.optString("name", "")
        val cm = CookieManager.getInstance()
        val seen = HashSet<String>()
        val out = JSONArray()
        for (u in listOf("https://stockbit.com/", "https://www.stockbit.com/", Config.UPSTREAM_API + "/")) {
            val raw = cm.getCookie(u) ?: continue
            for (part in raw.split(";")) {
                val kv = part.trim()
                val i = kv.indexOf('=')
                if (i <= 0) continue
                val n = kv.substring(0, i)
                if (want.isNotEmpty() && n != want) continue
                if (!seen.add(n)) continue
                // CookieManager hanya memberi name=value; atribut lain tidak tersedia di Android.
                out.put(JSONObject().put("name", n).put("value", kv.substring(i + 1)).put("domain", ".stockbit.com")
                    .put("path", "/").put("secure", true).put("httpOnly", false).put("hostOnly", false))
            }
        }
        return out.toString()
    }

    @JavascriptInterface fun setCookie(detailsJson: String): Boolean {
        return try {
            val d = JSONObject(detailsJson)
            val host = Uri.parse(d.optString("url")).host ?: return false
            if (!sbHost.matches(host)) return false
            val name = d.optString("name"); if (name.isEmpty()) return false
            val sb = StringBuilder("$name=${d.optString("value")}; Path=${d.optString("path", "/").ifEmpty { "/" }}")
            if (d.has("domain")) sb.append("; Domain=").append(d.optString("domain"))
            if (d.optBoolean("secure", true)) sb.append("; Secure")
            if (d.optBoolean("httpOnly", false)) sb.append("; HttpOnly")
            if (d.has("expirationDate")) {
                val left = (d.optDouble("expirationDate") - System.currentTimeMillis() / 1000.0).toLong()
                if (left <= 0) return false
                sb.append("; Max-Age=").append(left)
            }
            val ss = d.optString("sameSite", "")
            if (ss == "no_restriction") sb.append("; SameSite=None") else if (ss == "lax") sb.append("; SameSite=Lax") else if (ss == "strict") sb.append("; SameSite=Strict")
            CookieManager.getInstance().setCookie(d.optString("url"), sb.toString())
            CookieManager.getInstance().flush()
            true
        } catch (e: Exception) { false }
    }

    @JavascriptInterface fun postNotification(id: String, title: String, message: String) = Notifier.show(act, id, title, message)

    @JavascriptInterface fun openExternal(url: String) {
        val u = Uri.parse(url)
        if (u.scheme != "https" && u.scheme != "http") return
        act.runOnUiThread { try { act.startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (e: Exception) { /* tidak ada aplikasi */ } }
    }

    @JavascriptInterface fun saveFile(name: String, mime: String, b64: String): Boolean {
        val bytes = try { Base64.decode(b64, Base64.DEFAULT) } catch (e: Exception) { return false }
        val where = Downloads.save(act, name, mime, bytes)
        act.runOnUiThread {
            Toast.makeText(act, if (where != null) "Tersimpan: $where" else "Gagal menyimpan file", Toast.LENGTH_LONG).show()
        }
        return where != null
    }
}
