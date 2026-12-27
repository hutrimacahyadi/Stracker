package id.stracker.app

import android.appwidget.AppWidgetManager
import android.content.Context
import android.graphics.Color
import android.os.SystemClock
import android.widget.RemoteViews
import org.json.JSONArray
import java.util.Locale

private fun tone(p: Double) = Color.parseColor(if (p >= 0) "#2FD3A0" else "#FF6B6B")
private fun pc(p: Double) = String.format(Locale("id"), "%+.2f%%", p)
private val ROWS = intArrayOf(R.id.r1, R.id.r2, R.id.r3, R.id.r4, R.id.r5, R.id.r6)

private fun fill(ctx: Context, v: RemoteViews, list: JSONArray, req: Int) = ROWS.forEachIndexed { i, id ->
    val m = list.optJSONObject(i)
    v.setViewVisibility(id, if (m == null) android.view.View.INVISIBLE else android.view.View.VISIBLE)
    if (m == null) return@forEachIndexed
    val s = m.optString("sym")
    val price = if (req < 30) " ${m.optString("price")}" else ""   // grid IHSG lebih sempit
    v.setTextViewText(id, "$s$price  ${pc(m.optDouble("pct"))}")
    v.setTextColor(id, tone(m.optDouble("pct")))
    v.setOnClickPendingIntent(id, Notifier.openApp(ctx, req + i, s))
}

private class Ids(val row: Int, val logo: Int, val code: Int, val name: Int, val line: Int, val price: Int, val chg: Int)

private val STOCKS = listOf(
    Ids(R.id.row1, R.id.logo1, R.id.code1, R.id.name1, R.id.line1, R.id.price1, R.id.chg1),
    Ids(R.id.row2, R.id.logo2, R.id.code2, R.id.name2, R.id.line2, R.id.price2, R.id.chg2),
)

class WatchWidget : BaseWidget() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        val o = Store.load(context)
        val v = RemoteViews(context.packageName, R.layout.widget_watch)
        val rows = o.optJSONArray("rows") ?: JSONArray()
        STOCKS.forEachIndexed { i, id ->
            val m = rows.optJSONObject(i)
            v.setViewVisibility(id.row, if (m == null) android.view.View.INVISIBLE else android.view.View.VISIBLE)
            if (m == null) return@forEachIndexed
            val s = m.optString("sym")
            val pct = m.optDouble("pct")
            v.setImageViewBitmap(id.logo, Notifier.badge(s, Color.parseColor("#2A3A5C")))
            v.setTextViewText(id.code, s)
            v.setTextViewText(id.name, m.optString("name"))
            v.setImageViewBitmap(id.line, TapeWidget.spark(m.optJSONArray("line") ?: JSONArray(), tone(pct), m.optDouble("prev")))
            v.setTextViewText(id.price, m.optString("price"))
            v.setTextViewText(id.chg, "${m.optString("chg")} (${pc(pct)})")
            v.setTextColor(id.chg, tone(pct))
            v.setOnClickPendingIntent(id.row, Notifier.openApp(context, 20 + i, s))
        }
        // Penghitung "berapa lama sejak data diambil", berjalan sendiri tanpa update widget
        val at = o.optLong("rowsTime")
        val age = if (at > 0) System.currentTimeMillis() - at else 0L
        v.setChronometer(R.id.lAgo, SystemClock.elapsedRealtime() - age, "%s lalu", at > 0)
        refreshButton(context, v, R.id.lRefresh)
        v.setOnClickPendingIntent(R.id.lGear, Notifier.openApp(context, 2, null))
        v.setOnClickPendingIntent(R.id.lMore, Notifier.openApp(context, 2, null))
        appWidgetIds.forEach { appWidgetManager.updateAppWidget(it, v) }
    }
}

class IhsgWidget : BaseWidget() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        val o = Store.load(context)
        val v = RemoteViews(context.packageName, R.layout.widget_ihsg)
        val chg = o.optDouble("ihsgChg", 0.0)
        v.setTextViewText(R.id.lTitle, if (o.has("ihsg")) "IHSG ${o.optString("ihsg")}  ${pc(chg)}" else "IHSG")
        v.setTextColor(R.id.lTitle, tone(chg))
        v.setTextViewText(R.id.lAt, "${o.optString("ihsgAt")}  ⟳")
        v.setInt(R.id.wRoot, "setBackgroundResource", if (chg >= 0) R.drawable.widget_bg_up else R.drawable.widget_bg_down)
        v.setImageViewBitmap(R.id.lLine, TapeWidget.spark(o.optJSONArray("ihsgLine") ?: JSONArray(), tone(chg)))
        val movers = JSONArray()
        for (key in listOf("movers", "losers")) {
            val a = o.optJSONArray(key) ?: continue
            for (i in 0 until a.length()) movers.put(a.get(i))
        }
        fill(context, v, movers, 30)
        refreshButton(context, v, R.id.lAt)
        v.setOnClickPendingIntent(R.id.lTitle, Notifier.openApp(context, 2, "IHSG"))
        appWidgetIds.forEach { appWidgetManager.updateAppWidget(it, v) }
    }
}
