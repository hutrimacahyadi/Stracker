package id.stracker.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import androidx.work.*
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.TimeUnit

/** Pengambilan data tanpa halaman web, dipakai penyegaran berkala dan Mode Live. */
object Fetcher {
    private fun get(path: String, token: String): JSONObject {
        val c = URL(Config.UPSTREAM_API + path).openConnection() as HttpURLConnection
        c.connectTimeout = 8000; c.readTimeout = 8000
        c.setRequestProperty("Authorization", "Bearer $token")
        c.setRequestProperty("Origin", "https://stockbit.com")
        c.setRequestProperty("Referer", "https://stockbit.com/")
        return try { JSONObject(c.inputStream.bufferedReader().use { it.readText() }).getJSONObject("data") } finally { c.disconnect() }
    }

    fun quote(sym: String, token: String): Pair<Double, Double?>? = try {
        val d = get("/company-price-feed/v2/orderbook/companies/$sym", token)
            val close = d.getDouble("close")
            val prev = d.optDouble("previous")
            val pct = if (prev > 0) (close - prev) / prev * 100 else d.optDouble("percentage").takeIf { !it.isNaN() }
        if (close > 0) close to pct else null
    } catch (e: Exception) { null }

    private fun rp(v: Double): String {
        val a = Math.abs(v)
        val (d, u) = when { a >= 1e12 -> 1e12 to " T"; a >= 1e9 -> 1e9 to " M"; else -> 1e6 to " jt" }
        return "Rp" + String.format(Locale("id"), "%.1f", a / d) + u
    }

    /** HAKA/HAKI dari 80 transaksi terbaru. */
    private fun flow(sym: String, token: String, out: JSONObject) {
        try {
            val d = get("/order-trade/running-trade?symbols=$sym&sort=DESC&limit=80&order_by=RUNNING_TRADE_ORDER_BY_TIME", token)
            val a = d.getJSONArray("running_trade")
            fun num(x: String) = x.replace(",", "").toDoubleOrNull() ?: 0.0
            var haka = 0.0; var haki = 0.0
            val line = ArrayList<Double>()
            for (i in 0 until a.length()) {
                val r = a.getJSONObject(i)
                val price = num(r.optString("price"))
                if (price <= 0) continue
                line.add(price)
                val value = r.optJSONObject("value")?.optDouble("raw")?.takeIf { !it.isNaN() } ?: (price * num(r.optString("lot")) * 100)
                when (r.optString("action").lowercase()) { "buy" -> haka += value; "sell" -> haki += value }
            }
            if (haka + haki <= 0) return
            out.put("pct", Math.round(haka / (haka + haki) * 100).toInt()).put("haka", rp(haka)).put("haki", rp(haki))
                .put("net", (if (haka >= haki) "+" else "−") + rp(haka - haki)).put("up", haka >= haki)
                .put("line", JSONArray(line.reversed())).put("at", a.getJSONObject(0).optString("time").take(5))
        } catch (e: Exception) { /* pakai data lama */ }
    }

    /** full = sertakan watchlist. Mengembalikan false kalau tidak ada satu pun data yang berhasil diambil. */
    fun refresh(ctx: Context, full: Boolean, tape: Boolean): Boolean {
        val token = Store.load(ctx).optString("token")
        if (token.isEmpty()) return false
        val now = SimpleDateFormat("HH:mm", Locale.US).format(Date())
        val day = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
        val data = Store.load(ctx)
        val out = JSONObject()
        fun price(p: Double) = String.format(Locale("id"), if (p % 1 == 0.0) "%,.0f" else "%,.2f", p)

        data.optString("sym").takeIf { it.isNotEmpty() }?.let { s ->
            quote(s, token)?.let { (p, pct) -> out.put("price", price(p)).put("chg", pct ?: JSONObject.NULL).put("priceAt", now) }
        }
        val watch = (if (full) data.optJSONArray("watch") else null) ?: JSONArray()
        val rows = JSONArray()
        for (i in 0 until minOf(watch.length(), 2)) {
            val s = watch.getString(i)
            try {
                val d = get("/company-price-feed/v2/orderbook/companies/$s", token)
                val close = d.getDouble("close")
                val prev = d.optDouble("previous").takeIf { it > 0 } ?: close
                val trades = JSONObject().also { flow(s, token, it) }
                rows.put(JSONObject().put("sym", s).put("name", d.optString("name")).put("price", price(close))
                    .put("chg", (if (close >= prev) "+" else "−") + price(Math.abs(close - prev)))
                    .put("pct", (close - prev) / prev * 100).put("prev", prev)
                    .put("line", trades.optJSONArray("line") ?: JSONArray()))
            } catch (e: Exception) { /* lewati saham ini */ }
        }
        if (rows.length() > 0) out.put("rows", rows).put("rowsTime", System.currentTimeMillis())
        quote("IHSG", token)?.let { (p, pct) ->
            val line = if (data.optString("day") == day) data.optJSONArray("ihsgLine") ?: JSONArray() else JSONArray()
            if (full) line.put(p)
            out.put("ihsg", price(p)).put("ihsgChg", pct ?: 0.0).put("ihsgAt", now).put("ihsgLine", line).put("day", day)
        }
        if (tape) data.optString("sym").takeIf { it.isNotEmpty() }?.let { flow(it, token, out) }
        val ok = out.length() > 0
        if (ok) Store.save(ctx, out)
        return ok
    }
}

/** Penyegaran widget saat aplikasi tertutup. Android membatasi paling cepat 15 menit. */
class RefreshWorker(ctx: Context, p: WorkerParameters) : Worker(ctx, p) {
    override fun doWork(): Result {
        Fetcher.refresh(applicationContext, full = true, tape = false)
        return Result.success()
    }

    companion object {
        private val online get() = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

        fun schedule(ctx: Context) = WorkManager.getInstance(ctx).enqueueUniquePeriodicWork(
            "widget", ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<RefreshWorker>(15, TimeUnit.MINUTES).setConstraints(online).build(),
        )

        fun now(ctx: Context) = WorkManager.getInstance(ctx).enqueueUniqueWork(
            "widget-now", ExistingWorkPolicy.KEEP, OneTimeWorkRequestBuilder<RefreshWorker>().setConstraints(online).build(),
        )
    }
}

/** Satu penyimpanan untuk ketiga widget. */
object Store {
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("widget", Context.MODE_PRIVATE)
    fun load(ctx: Context) = try { JSONObject(prefs(ctx).getString("data", null) ?: "{}") } catch (e: Exception) { JSONObject() }

    @Synchronized
    fun save(ctx: Context, inc: JSONObject) {
        val all = load(ctx)
        inc.keys().forEach { all.put(it, inc.get(it)) }
        prefs(ctx).edit().putString("data", all.toString()).apply()
        val mgr = AppWidgetManager.getInstance(ctx)
        for (c in listOf(TapeWidget::class.java, WatchWidget::class.java, IhsgWidget::class.java)) {
            val ids = mgr.getAppWidgetIds(ComponentName(ctx, c))
            if (ids.isNotEmpty()) c.getDeclaredConstructor().newInstance().onUpdate(ctx, mgr, ids)
        }
    }

    fun clearToken(ctx: Context) = save(ctx, JSONObject().put("token", ""))
}

abstract class BaseWidget : AppWidgetProvider() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action == REFRESH) RefreshWorker.now(ctx) else super.onReceive(ctx, intent)
    }

    protected fun refreshButton(ctx: Context, v: RemoteViews, id: Int) = v.setOnClickPendingIntent(
        id, PendingIntent.getBroadcast(ctx, 0, Intent(ctx, javaClass).setAction(REFRESH), PendingIntent.FLAG_IMMUTABLE),
    )

    companion object { private const val REFRESH = "id.stracker.app.REFRESH" }
}
