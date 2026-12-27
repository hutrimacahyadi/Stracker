package id.stracker.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.widget.Toast
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.util.Calendar
import java.util.TimeZone
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/** Mode Live: widget diperbarui tiap 10 detik selama jam bursa. Dinyalakan dan dimatikan pengguna. */
class LiveService : Service() {
    private var timer: ScheduledExecutorService? = null
    private var ticks = 0
    private var failed = 0

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) { stopSelf(); return START_NOT_STICKY }
        getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(CH, "Mode Live", NotificationManager.IMPORTANCE_LOW))
        startForeground(ID, notice("Menghubungkan…"))
        if (!marketOpen()) { end("Bursa sedang tutup. Mode Live hanya pada jam bursa."); return START_NOT_STICKY }
        if (timer == null) {
            Store.save(this, JSONObject().put("live", true))
            timer = Executors.newSingleThreadScheduledExecutor().also {
                it.scheduleWithFixedDelay(::tick, 0, 10, TimeUnit.SECONDS)
            }
        }
        return START_NOT_STICKY
    }

    private fun tick() {
        try {
            if (!marketOpen()) return end("Bursa tutup. Mode Live berhenti.")
            // watchlist dan IHSG cukup tiap 30 detik supaya tidak kena batas permintaan
            val ok = Fetcher.refresh(this, full = ticks++ % 3 == 0, tape = true)
            failed = if (ok) 0 else failed + 1
            if (failed >= 6) return end("Data tidak bisa diambil. Buka aplikasi untuk memperbarui sesi.")
            val o = Store.load(this)
            val text = if (o.optString("sym").isEmpty()) "IHSG ${o.optString("ihsg")}"
                else "${o.optString("sym")} ${o.optString("price")} · HAKA ${o.optInt("pct")}%"
            getSystemService(NotificationManager::class.java).notify(ID, notice(text))
        } catch (e: Exception) { /* coba lagi di putaran berikutnya */ }
    }

    private fun end(why: String) {
        Handler(Looper.getMainLooper()).post { Toast.makeText(this, why, Toast.LENGTH_LONG).show(); stopSelf() }
    }

    private fun notice(text: String) = NotificationCompat.Builder(this, CH)
        .setSmallIcon(R.drawable.ic_stat).setContentTitle("Stracker Live").setContentText(text)
        .setOngoing(true).setOnlyAlertOnce(true)
        .setContentIntent(Notifier.openApp(this, 3, null))
        .addAction(0, "Stop", PendingIntent.getService(this, 4, Intent(this, LiveService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE))
        .build()

    override fun onDestroy() {
        timer?.shutdownNow()
        timer = null
        Store.save(this, JSONObject().put("live", false))
        super.onDestroy()
    }

    companion object {
        private const val CH = "stracker-live"
        private const val ID = 7001
        private const val STOP = "id.stracker.app.STOP"

        /** Jam bursa IDX dengan sedikit kelonggaran. Hari libur bursa tidak dikenali. */
        fun marketOpen(): Boolean {
            val c = Calendar.getInstance(TimeZone.getTimeZone("Asia/Jakarta"))
            val day = c.get(Calendar.DAY_OF_WEEK)
            val minute = c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE)
            return day != Calendar.SATURDAY && day != Calendar.SUNDAY && minute in (8 * 60 + 45)..(16 * 60 + 15)
        }

        fun toggle(ctx: Context, live: Boolean): PendingIntent {
            val i = Intent(ctx, LiveService::class.java)
            return if (live) PendingIntent.getService(ctx, 5, i.setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
                else PendingIntent.getForegroundService(ctx, 6, i, PendingIntent.FLAG_IMMUTABLE)
        }
    }
}
