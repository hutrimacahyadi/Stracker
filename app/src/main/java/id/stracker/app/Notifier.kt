package id.stracker.app

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import java.io.File

object Notifier {
    private const val CH = "stracker-alerts-v2"   // id baru: tingkat penting channel lama tidak bisa diubah

    fun openApp(ctx: Context, req: Int, sym: String?): PendingIntent = PendingIntent.getActivity(
        ctx, req, Intent(ctx, MainActivity::class.java).putExtra("sym", sym)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    /** Lingkaran berisi kode saham, merah untuk peringatan fade. */
    private fun badge(sym: String, color: Int): Bitmap {
        val bmp = Bitmap.createBitmap(128, 128, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = color }
        c.drawCircle(64f, 64f, 64f, p)
        p.color = Color.WHITE; p.textSize = 36f; p.textAlign = Paint.Align.CENTER; p.typeface = Typeface.DEFAULT_BOLD
        c.drawText(sym, 64f, 77f, p)
        return bmp
    }

    fun show(ctx: Context, id: String, title: String, text: String) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.deleteNotificationChannel("stracker-alerts")
        nm.createNotificationChannel(NotificationChannel(CH, "Peringatan saham", NotificationManager.IMPORTANCE_HIGH))
        val code = Regex("\\b[A-Z]{4}\\b")
        val sym = (code.find(title) ?: code.find(text))?.value
        val color = Color.parseColor(if (id.startsWith("fade")) "#D23B3B" else "#0F9D76")
        val lines = text.split('\n')
        val style = if (lines.size > 1) NotificationCompat.InboxStyle().also { s -> lines.forEach { s.addLine(it) } }
            else NotificationCompat.BigTextStyle().bigText(text)
        val b = NotificationCompat.Builder(ctx, CH)
            .setSmallIcon(R.drawable.ic_stat).setColor(color)
            .setContentTitle(title).setContentText(lines.first()).setStyle(style)
            .setPriority(NotificationCompat.PRIORITY_HIGH).setAutoCancel(true)
            .setContentIntent(openApp(ctx, id.hashCode(), sym))
        if (sym != null) b.setLargeIcon(badge(sym, color)).addAction(0, "Analisis $sym", openApp(ctx, id.hashCode(), sym))
        try { NotificationManagerCompat.from(ctx).notify(id.hashCode(), b.build()) } catch (e: SecurityException) { /* izin dicabut */ }
    }
}

object Downloads {
    /** Simpan ke folder Download. Mengembalikan lokasi untuk ditampilkan, atau null kalau gagal. */
    fun save(ctx: Context, name: String, mime: String, bytes: ByteArray): String? {
        val safe = name.replace(Regex("[^A-Za-z0-9._ -]"), "_").take(120).ifBlank { "stracker.bin" }
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val cv = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, safe)
                    put(MediaStore.MediaColumns.MIME_TYPE, mime)
                    put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                }
                val uri = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv) ?: return null
                ctx.contentResolver.openOutputStream(uri)?.use { it.write(bytes) } ?: return null
                "Download/$safe"
            } else {
                val dir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: return null
                val f = File(dir, safe)
                f.writeBytes(bytes)
                f.absolutePath
            }
        } catch (e: Exception) { null }
    }
}
