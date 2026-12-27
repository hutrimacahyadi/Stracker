package id.stracker.app

import android.content.Context
import androidx.core.content.pm.PackageInfoCompat
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.zip.ZipInputStream

/**
 * Pembaruan isi aplikasi (HTML/JS/CSS) tanpa pasang ulang APK.
 *
 * Alur: saat aplikasi dibuka, thread latar membaca www.json dari rilis GitHub. Kalau versinya lebih baru dari
 * isi APK dan dari OTA yang sudah terpasang, www.zip diunduh, dicek SHA-256, diekstrak ke folder sendiri, lalu
 * ditandai aktif. Folder aktif dipakai AssetServer pada pembukaan BERIKUTNYA (tidak mengganti file di tengah sesi,
 * supaya tidak ada campuran versi lama dan baru). Gagal di titik mana pun = tetap memakai versi yang sudah ada.
 * Data lokal (IndexedDB, cookie) tidak tersentuh karena origin-nya sama.
 * Versi yang ternyata tidak bisa dibuka digulung balik otomatis (lihat OtaGuard).
 */
object OtaUpdater {
    private const val TIMEOUT_MS = 8000
    private const val MAX_BYTES = 40L * 1024 * 1024

    private fun root(ctx: Context) = File(ctx.filesDir, "ota").apply { mkdirs() }
    private fun guard(ctx: Context) = OtaGuard(root(ctx))

    // Hidup selama proses: mencegah percobaan dihitung dua kali dan prune di tengah unduhan
    private var counted: String? = null
    private var pruned = false

    fun bundledVersion(ctx: Context): Int = try {
        ctx.assets.open("www/www_version.txt").bufferedReader().use { it.readText().trim().toInt() }
    } catch (e: Exception) { 0 }

    private fun baseUrl(ctx: Context): String? = try {
        ctx.assets.open("ota_base.txt").bufferedReader().use { it.readText().trim() }.trimEnd('/').ifEmpty { null }
    } catch (e: Exception) { null }

    /**
     * Panggil sekali per Activity, sebelum AssetServer dibuat. Mengembalikan nama versi OTA yang dipakai
     * (null = isi APK), sekaligus menjalankan rollback kalau versi itu sudah berkali-kali gagal dibuka.
     */
    @Synchronized
    private fun startLocked(ctx: Context): String? {
        val g = guard(ctx)
        val before = g.current()
        val name = g.start(bundledVersion(ctx), before != counted)
        counted = name
        if (!pruned) { g.prune(); pruned = true }
        return name
    }

    fun start(ctx: Context): String? = startLocked(ctx)

    fun dir(ctx: Context, name: String?): File? = name?.let { File(root(ctx), it) }

    fun isTrial(ctx: Context, name: String?) = name != null && guard(ctx).good() != name

    fun confirm(ctx: Context, name: String) = guard(ctx).confirm(name)

    fun rollback(ctx: Context, name: String) = guard(ctx).rollback(name, bundledVersion(ctx))

    /** Cek di thread latar. onReady(versi) dipanggil dari thread latar setelah pembaruan siap dipakai pada pembukaan berikutnya. */
    fun check(ctx: Context, onReady: (Int) -> Unit) {
        Thread {
            try {
                val r = sync(ctx)
                if (r.optBoolean("fresh")) onReady(r.getInt("latest"))
            } catch (e: Exception) {
                // offline / GitHub tidak terjangkau / berkas rusak: diam saja, dicoba lagi saat aplikasi dibuka berikutnya
            }
        }.start()
    }

    /** Untuk tombol "Cek pembaruan": selalu memberi jawaban. state = ok | apk | bad | off | error. */
    fun query(ctx: Context, done: (JSONObject) -> Unit) {
        Thread {
            done(try { sync(ctx) } catch (e: Exception) { JSONObject().put("state", "error").put("why", e.message ?: e.javaClass.simpleName) })
        }.start()
    }

    private fun releasePage(base: String) = base.replace("/releases/download/", "/releases/tag/")

    private val downloadLock = Any()

    /** Baca www.json lalu unduh bila lebih baru. Dikunci: cek otomatis dan tombol tidak boleh mengunduh bersamaan. */
    private fun sync(ctx: Context): JSONObject = synchronized(downloadLock) { syncLocked(ctx) }

    private fun syncLocked(ctx: Context): JSONObject {
        val base = baseUrl(ctx) ?: return JSONObject().put("state", "off")   // repo belum dikonfigurasi: OTA nonaktif
        val meta = JSONObject(httpText("$base/www.json"))
        val ver = meta.getInt("version")
        val res = JSONObject().put("state", "ok").put("latest", ver).put("page", releasePage(base))
        val g = guard(ctx)
        val have = g.current()?.removePrefix("v")?.toIntOrNull() ?: 0
        if (ver <= maxOf(bundledVersion(ctx), have)) return res
        if (g.isBad(ver)) return res.put("state", "bad")   // pernah gagal dibuka: tunggu versi berikutnya
        val apk = PackageInfoCompat.getLongVersionCode(ctx.packageManager.getPackageInfo(ctx.packageName, 0))
        if (meta.optLong("minApk", 0L) > apk) return res.put("state", "apk")   // butuh cangkang native yang lebih baru

        val zip = File(ctx.cacheDir, "www-$ver.zip")
        download("$base/www.zip", zip)
        if (sha256(zip) != meta.getString("sha256").lowercase()) { zip.delete(); error("sha256 tidak cocok") }

        val r = root(ctx)
        val tmp = File(r, "tmp-$ver").also { it.deleteRecursively(); it.mkdirs() }
        unzip(zip, tmp); zip.delete()
        if (!File(tmp, "app.html").exists()) { tmp.deleteRecursively(); error("isi zip tidak lengkap") }

        val dest = File(r, "v$ver").also { it.deleteRecursively() }
        if (!tmp.renameTo(dest)) { tmp.deleteRecursively(); error("gagal memasang") }
        g.activate("v$ver")
        return res.put("fresh", true)
    }

    private fun open(url: String): HttpURLConnection =
        (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = TIMEOUT_MS; readTimeout = TIMEOUT_MS; instanceFollowRedirects = true
            setRequestProperty("User-Agent", "Stracker-OTA")
            setRequestProperty("Cache-Control", "no-cache")
        }

    private fun httpText(url: String): String {
        val c = open(url)
        try {
            if (c.responseCode != 200) throw IllegalStateException("HTTP ${c.responseCode}")
            return c.inputStream.bufferedReader().use { it.readText() }
        } finally { c.disconnect() }
    }

    private fun download(url: String, to: File) {
        val c = open(url)
        try {
            if (c.responseCode != 200) throw IllegalStateException("HTTP ${c.responseCode}")
            var total = 0L
            c.inputStream.use { ins -> to.outputStream().use { out ->
                val buf = ByteArray(32 * 1024)
                while (true) {
                    val n = ins.read(buf); if (n < 0) break
                    total += n; if (total > MAX_BYTES) throw IllegalStateException("terlalu besar")
                    out.write(buf, 0, n)
                }
            } }
        } finally { c.disconnect() }
    }

    private fun sha256(f: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { ins -> val buf = ByteArray(32 * 1024); while (true) { val n = ins.read(buf); if (n < 0) break; md.update(buf, 0, n) } }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    private fun unzip(zip: File, dir: File) {
        val base = dir.canonicalFile
        var total = 0L
        ZipInputStream(zip.inputStream().buffered()).use { zin ->
            while (true) {
                val e = zin.nextEntry ?: break
                val out = File(base, e.name).canonicalFile
                if (out.path != base.path && !out.path.startsWith(base.path + File.separator)) throw SecurityException("path zip tidak sah")
                if (e.isDirectory) { out.mkdirs(); continue }
                out.parentFile?.mkdirs()
                out.outputStream().use { o ->
                    val buf = ByteArray(32 * 1024)
                    while (true) {
                        val n = zin.read(buf); if (n < 0) break
                        total += n; if (total > MAX_BYTES * 3) throw IllegalStateException("terlalu besar")
                        o.write(buf, 0, n)
                    }
                }
            }
        }
    }
}
