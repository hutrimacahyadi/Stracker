package id.stracker.app

import android.content.Context
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.io.IOException

/** Menyajikan assets/www di https://appassets.androidplatform.net/ supaya ES module dan crypto.subtle (butuh secure context) jalan. */
class AssetServer(private val ctx: Context) {
    private val mimes = mapOf(
        "html" to "text/html", "js" to "text/javascript", "mjs" to "text/javascript", "css" to "text/css",
        "json" to "application/json", "png" to "image/png", "svg" to "image/svg+xml", "ico" to "image/x-icon",
        "webp" to "image/webp", "jpg" to "image/jpeg", "woff2" to "font/woff2", "woff" to "font/woff", "txt" to "text/plain",
    )

    fun handle(req: WebResourceRequest): WebResourceResponse? {
        if (req.url.host != Config.APP_HOST) return null
        var p = (req.url.encodedPath ?: "/").trimStart('/')
        if (p.isEmpty()) p = "app.html"
        if (p.contains("..") || p.startsWith("__sb/")) return notFound()
        return try {
            val ext = p.substringAfterLast('.', "").lowercase()
            WebResourceResponse(mimes[ext] ?: "application/octet-stream", "utf-8", 200, "OK",
                mapOf("Cache-Control" to "no-cache"), ctx.assets.open("www/$p"))
        } catch (e: IOException) { notFound() }
    }

    private fun notFound() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
}
