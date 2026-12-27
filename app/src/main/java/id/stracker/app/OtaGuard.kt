package id.stracker.app

import java.io.File
import java.util.Properties

/**
 * Status rollback OTA. Sengaja tanpa dependensi Android supaya bisa dites di JVM (lihat OtaGuardTest).
 *
 * current.txt        = versi yang akan dipakai
 * state.properties   = good (versi terakhir yang terbukti bisa dibuka), tries (percobaan versi yang belum
 *                      terbukti), bad (versi yang sudah dibuang dan tidak boleh diunduh lagi)
 *
 * Versi baru dianggap percobaan sampai halaman web memanggil appReady(). Kalau gagal, kembali ke `good`,
 * atau ke isi APK kalau belum ada `good`.
 */
class OtaGuard(private val root: File) {
    companion object { const val MAX_TRIES = 2 }

    private val currentFile = File(root, "current.txt")
    private val stateFile = File(root, "state.properties")

    private fun number(name: String) = name.removePrefix("v").toIntOrNull() ?: 0
    private fun usable(name: String, bundled: Int) = number(name) > bundled && File(File(root, name), "app.html").isFile

    fun current(): String? = currentFile.takeIf { it.isFile }?.readText()?.trim()?.ifEmpty { null }
    private fun state() = Properties().apply { if (stateFile.isFile) stateFile.inputStream().use { load(it) } }
    fun good(): String? = state().getProperty("good")?.ifEmpty { null }
    private fun bad(): Set<Int> = state().getProperty("bad", "").split(',').mapNotNull { it.toIntOrNull() }.toSet()
    fun isBad(version: Int) = version in bad()

    private fun write(to: File, text: String) {
        root.mkdirs()
        val tmp = File(root, to.name + ".new").also { it.writeText(text) }
        check(tmp.renameTo(to)) { "gagal menulis ${to.name}" }
    }

    private fun save(p: Properties) = write(stateFile, p.entries.joinToString("") { "${it.key}=${it.value}\n" })

    private fun point(name: String?) { if (name == null) currentFile.delete() else write(currentFile, name) }

    fun activate(name: String) = point(name)

    /**
     * Versi yang dipakai sesi ini (null = isi APK). newAttempt = false untuk Activity yang dibuat ulang dalam
     * proses yang sama, supaya tidak terhitung dua kali.
     */
    fun start(bundled: Int, newAttempt: Boolean): String? {
        val cur = current() ?: return null
        val good = good()
        if (!usable(cur, bundled)) {
            point(good?.takeIf { it != cur && usable(it, bundled) })
            return current()
        }
        if (cur != good && newAttempt) {
            val p = state()
            val tries = if (p.getProperty("trying") == cur) p.getProperty("tries", "0").toIntOrNull() ?: 0 else 0
            if (tries >= MAX_TRIES) {
                rollback(cur, bundled)
                return current()
            }
            p.setProperty("trying", cur)
            p.setProperty("tries", (tries + 1).toString())
            save(p)
        }
        return cur
    }

    /** Halaman versi `name` selesai boot. */
    fun confirm(name: String) {
        if (isBad(number(name))) return
        val p = state()
        p.setProperty("good", name)
        if (p.getProperty("trying") == name) { p.remove("trying"); p.remove("tries") }
        save(p)
    }

    /** Buang `name`. Unduhan yang lebih baru (kalau sudah ada) tidak ikut terbuang. */
    fun rollback(name: String, bundled: Int) {
        val p = state()
        p.setProperty("bad", (bad() + number(name)).joinToString(","))
        if (p.getProperty("good") == name) p.remove("good")
        p.remove("trying"); p.remove("tries")
        save(p)
        if (current() == name) point(p.getProperty("good")?.takeIf { usable(it, bundled) })
    }

    /** Hapus folder yang tidak dipakai. Hanya aman saat belum ada unduhan berjalan. */
    fun prune() {
        val keep = setOfNotNull(current(), good())
        root.listFiles()?.forEach { if (it.isDirectory && it.name !in keep) it.deleteRecursively() }
    }
}
