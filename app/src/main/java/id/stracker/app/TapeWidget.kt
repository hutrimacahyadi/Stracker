package id.stracker.app

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.widget.RemoteViews
import org.json.JSONObject

/** Widget layar utama. Menampilkan data terakhir yang dikirim aplikasi, lengkap dengan jamnya. */
class TapeWidget : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) = render(ctx, mgr, ids)

    companion object {
        private fun prefs(ctx: Context) = ctx.getSharedPreferences("widget", Context.MODE_PRIVATE)

        fun save(ctx: Context, json: String) {
            prefs(ctx).edit().putString("data", json).apply()
            val mgr = AppWidgetManager.getInstance(ctx)
            render(ctx, mgr, mgr.getAppWidgetIds(ComponentName(ctx, TapeWidget::class.java)))
        }

        private fun render(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
            val o = try { JSONObject(prefs(ctx).getString("data", null) ?: "{}") } catch (e: Exception) { JSONObject() }
            val sym = o.optString("sym")
            val v = RemoteViews(ctx.packageName, R.layout.widget_tape)
            if (sym.isNotEmpty()) {
                v.setTextViewText(R.id.wSym, "$sym  ${o.optString("price")}")
                v.setTextViewText(R.id.wAt, o.optString("at"))
                v.setTextViewText(R.id.wHaka, "HAKA ${o.optInt("pct")}% · ${o.optString("haka")}")
                v.setTextViewText(R.id.wHaki, "HAKI ${100 - o.optInt("pct")}% · ${o.optString("haki")}")
                v.setProgressBar(R.id.wBar, 100, o.optInt("pct"), false)
            }
            v.setOnClickPendingIntent(R.id.wRoot, Notifier.openApp(ctx, 1, sym.ifEmpty { null }))
            ids.forEach { mgr.updateAppWidget(it, v) }
        }
    }
}
