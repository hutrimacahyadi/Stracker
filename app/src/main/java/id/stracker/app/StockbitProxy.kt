package id.stracker.app

import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * Padanan rules.json + izin host ekstensi: shim JS menulis ulang request exodus.api.stockbit.com
 * menjadi https://appassets.androidplatform.net/__sb/... (same-origin, tanpa CORS). Di sini request
 * diteruskan ke Stockbit dengan Origin/Referer yang benar dan cookie sesi dari CookieManager.
 * Hanya GET ke satu host tetap, jadi tidak bisa dipakai sebagai proxy bebas.
 */
object StockbitProxy {
    private const val PREFIX = "/__sb/"
    private val PASS = listOf("authorization", "accept", "accept-language")

    fun handle(req: WebResourceRequest, ua: String): WebResourceResponse? {
        if (req.url.host != Config.APP_HOST) return null          // hanya dari halaman aplikasi sendiri
        val path = req.url.encodedPath ?: return null
        if (!path.startsWith(PREFIX)) return null
        if (req.method != "GET") return reply(405, "Method Not Allowed", """{"error":"proxy: hanya GET"}""")
        val query = req.url.encodedQuery?.let { "?$it" } ?: ""
        val target = Config.UPSTREAM_API + path.removePrefix("/__sb") + query
        return try {
            val conn = (URL(target).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 15000
                readTimeout = 25000
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", ua)
                setRequestProperty("Origin", "https://stockbit.com")
                setRequestProperty("Referer", "https://stockbit.com/")
                for ((k, v) in req.requestHeaders) if (k.lowercase() in PASS) setRequestProperty(k, v)
                CookieManager.getInstance().getCookie(Config.UPSTREAM_API)?.let { setRequestProperty("Cookie", it) }
            }
            val code = conn.responseCode
            conn.headerFields?.get("Set-Cookie")?.forEach { CookieManager.getInstance().setCookie(Config.UPSTREAM_API, it) }
            val ctype = conn.contentType ?: "application/json"
            val mime = ctype.substringBefore(';').trim().ifEmpty { "application/json" }
            val enc = Regex("charset=([\\w-]+)", RegexOption.IGNORE_CASE).find(ctype)?.groupValues?.get(1) ?: "utf-8"
            val body = (if (code >= 400) conn.errorStream else conn.inputStream) ?: ByteArrayInputStream(ByteArray(0))
            // WebResourceResponse menolak status 3xx; redirect sudah diikuti, jadi sisanya dianggap galat gateway.
            val status = if (code in 300..399) 502 else code
            val reason = conn.responseMessage?.takeIf { it.isNotBlank() } ?: "OK"
            WebResourceResponse(mime, enc, status, reason, mapOf("Cache-Control" to "no-store"), body)
        } catch (e: Exception) {
            reply(504, "Gateway Timeout", """{"error":"proxy: ${e.javaClass.simpleName}"}""")
        }
    }

    private fun reply(code: Int, reason: String, json: String) = WebResourceResponse(
        "application/json", "utf-8", code, reason, mapOf("Cache-Control" to "no-store"),
        ByteArrayInputStream(json.toByteArray(Charsets.UTF_8)),
    )
}
