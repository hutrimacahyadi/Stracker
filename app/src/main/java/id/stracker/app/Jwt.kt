package id.stracker.app

import android.util.Base64
import android.webkit.CookieManager
import org.json.JSONObject
import java.net.URLDecoder

object Jwt {
    /** exp (detik) dari JWT, 0 kalau tidak ada exp, null kalau bukan JWT. */
    fun exp(token: String): Long? = try {
        val part = token.split('.')[1]
        val json = String(Base64.decode(part, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP), Charsets.UTF_8)
        JSONObject(json).optLong("exp", 0L)
    } catch (e: Exception) { null }

    fun valid(token: String): Boolean {
        val e = exp(token) ?: return false
        return e == 0L || e > System.currentTimeMillis() / 1000
    }

    /** Login Google menyimpan token di cookie HttpOnly sb_social_access_token (CookieManager bisa membacanya). */
    fun cookieToken(): Pair<String, Long>? {
        val cm = CookieManager.getInstance()
        for (u in listOf("https://stockbit.com/", "https://www.stockbit.com/")) {
            val raw = cm.getCookie(u) ?: continue
            for (part in raw.split(";")) {
                val kv = part.trim()
                if (!kv.startsWith("sb_social_access_token=")) continue
                val v = try { URLDecoder.decode(kv.substringAfter('='), "UTF-8") } catch (e: Exception) { continue }
                if (valid(v)) return v to (exp(v) ?: 0L)
            }
        }
        return null
    }
}
