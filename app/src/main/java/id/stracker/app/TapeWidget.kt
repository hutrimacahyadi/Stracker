package id.stracker.app

import android.appwidget.AppWidgetManager
import android.content.Context
import android.widget.RemoteViews
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Shader
import android.graphics.Paint
import android.graphics.Path
import org.json.JSONArray
import java.util.Locale
import org.json.JSONObject

/** Widget layar utama. Menampilkan data terakhir yang dikirim aplikasi, lengkap dengan jamnya. */
class TapeWidget : BaseWidget() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) =
        render(context, appWidgetManager, appWidgetIds)

    companion object {
        private fun color(up: Boolean) = Color.parseColor(if (up) "#2FD3A0" else "#FF6B6B")
        private fun percent(p: Double) = String.format(Locale("id"), "%+.2f%%", p)

        fun spark(a: JSONArray, c: Int, base: Double = Double.NaN): Bitmap {
            val w = 600; val h = 100
            val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            val v = List(a.length()) { a.getDouble(it).toFloat() }
            if (v.size < 2) return bmp
            val ref = base.toFloat().takeIf { !it.isNaN() }
            val all = if (ref == null) v else v + ref
            val lo = all.minOf { it }; val span = (all.maxOf { it } - lo).takeIf { it > 0f } ?: 1f
            val path = Path()
            v.forEachIndexed { i, p ->
                val x = i * w / (v.size - 1f); val y = h - 6 - (p - lo) / span * (h - 12)
                if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
            val canvas = Canvas(bmp)
            if (ref != null) {
                // garis putus-putus = harga penutupan sebelumnya
                val y = h - 6 - (ref - lo) / span * (h - 12)
                val dash = Paint().apply { color = 0x66FFFFFF; strokeWidth = 4f }
                var x = 0f
                while (x < w) { canvas.drawLine(x, y, x + 24f, y, dash); x += 44f }
            }
            val area = Path(path).apply { lineTo(w.toFloat(), h.toFloat()); lineTo(0f, h.toFloat()); close() }
            canvas.drawPath(area, Paint().apply { shader = LinearGradient(0f, 0f, 0f, h.toFloat(), (c and 0x00FFFFFF) or 0x66000000, c and 0x00FFFFFF, Shader.TileMode.CLAMP) })
            canvas.drawPath(path, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = c; style = Paint.Style.STROKE; strokeWidth = 5f })
            return bmp
        }
    }

    private fun render(ctx: Context, mgr: AppWidgetManager, ids: IntArray) {
            val o = Store.load(ctx)
            val sym = o.optString("sym")
            val v = RemoteViews(ctx.packageName, R.layout.widget_tape)
            if (sym.isNotEmpty()) {
                v.setTextViewText(R.id.wSym, sym)
                v.setTextViewText(R.id.wAt, "Harga ${o.optString("priceAt", o.optString("at"))} · HAKA/HAKI ${o.optString("at")} · ketuk untuk segarkan")
                v.setTextViewText(R.id.wPrice, o.optString("price"))
                val chg = o.optDouble("chg")
                v.setTextViewText(R.id.wChg, if (chg.isNaN()) "" else percent(chg))
                if (!chg.isNaN()) v.setTextColor(R.id.wChg, color(chg >= 0))
                v.setInt(R.id.wRoot, "setBackgroundResource", if (chg.isNaN() || chg >= 0) R.drawable.widget_bg_up else R.drawable.widget_bg_down)
                v.setImageViewBitmap(R.id.wLine, spark(o.optJSONArray("line") ?: JSONArray(), color(chg.isNaN() || chg >= 0)))
                v.setProgressBar(R.id.wBar, 100, o.optInt("pct"), false)
                v.setTextViewText(R.id.wHaka, "HAKA ${o.optInt("pct")}% · ${o.optString("haka")}")
                v.setTextViewText(R.id.wHaki, "HAKI ${100 - o.optInt("pct")}% · ${o.optString("haki")}")
                v.setTextViewText(R.id.wNet, "Net ${o.optString("net")}")
                v.setTextColor(R.id.wNet, color(o.optBoolean("up")))
            }
            v.setOnClickPendingIntent(R.id.wRoot, Notifier.openApp(ctx, 1, sym.ifEmpty { null }))
            refreshButton(ctx, v, R.id.wAt)
            val live = o.optBoolean("live")
            v.setTextViewText(R.id.wLive, if (live) "■ Stop" else "▶ Live")
            v.setOnClickPendingIntent(R.id.wLive, LiveService.toggle(ctx, live))
            ids.forEach { mgr.updateAppWidget(it, v) }
        }
}
