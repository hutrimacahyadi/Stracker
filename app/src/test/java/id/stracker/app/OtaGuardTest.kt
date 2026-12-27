package id.stracker.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class OtaGuardTest {
    @get:Rule val tmp = TemporaryFolder()
    private val bundled = 100
    private val guard by lazy { OtaGuard(tmp.root) }

    private fun install(name: String) {
        File(tmp.root, name).mkdirs()
        File(tmp.root, "$name/app.html").writeText("x")
        guard.activate(name)
    }

    private fun open() = guard.start(bundled, true)

    @Test fun tanpaOtaPakaiIsiApk() = assertNull(open())

    @Test fun versiSehatTetapDipakai() {
        install("v101"); open(); guard.confirm("v101")
        repeat(5) { assertEquals("v101", open()) }
    }

    @Test fun duaKaliGagalKembaliKeVersiSehat() {
        install("v101"); open(); guard.confirm("v101")
        install("v102")
        assertEquals("v102", open())
        assertEquals("v102", open())
        assertEquals("v101", open())
        assertTrue(guard.isBad(102))
    }

    @Test fun gagalTanpaVersiSehatKembaliKeApk() {
        install("v101"); open(); open()
        assertNull(open())
        assertTrue(guard.isBad(101))
    }

    @Test fun activityDibuatUlangTidakDihitung() {
        install("v101"); open()
        repeat(5) { assertEquals("v101", guard.start(bundled, false)) }
        assertFalse(guard.isBad(101))
    }

    @Test fun rollbackTidakMembuangUnduhanLebihBaru() {
        install("v101"); open()
        install("v102")
        guard.rollback("v101", bundled)
        assertEquals("v102", guard.current())
    }

    @Test fun konfirmasiVersiLamaTidakMengubahUnduhanBaru() {
        install("v101"); open()
        install("v102")
        guard.confirm("v101")
        assertEquals("v102", open()); open()
        assertEquals("v101", open())
    }

    @Test fun apkBaruMengalahkanOtaLama() {
        install("v101"); open(); guard.confirm("v101")
        assertNull(guard.start(200, true))
    }

    @Test fun folderRusakKembaliKeVersiSehat() {
        install("v101"); open(); guard.confirm("v101")
        install("v102"); File(tmp.root, "v102/app.html").delete()
        assertEquals("v101", open())
    }

    @Test fun pruneMenyisakanAktifDanSehat() {
        install("v101"); open(); guard.confirm("v101")
        install("v102"); install("v103")
        guard.prune()
        assertEquals(setOf("v101", "v103"), tmp.root.listFiles()!!.filter { it.isDirectory }.map { it.name }.toSet())
    }
}
