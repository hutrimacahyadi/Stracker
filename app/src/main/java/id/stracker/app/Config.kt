package id.stracker.app

import android.webkit.WebView
import org.json.JSONObject

/** Konstanta tunggal. Ubah LOGIN_URL di sini kalau jalur login Stockbit ternyata berbeda. */
object Config {
    const val APP_HOST = "appassets.androidplatform.net"
    const val APP_URL = "https://$APP_HOST/app.html"
    const val LOGIN_URL = "https://stockbit.com/login"
    const val SB_HOME = "https://stockbit.com/"
    const val UPSTREAM_API = "https://exodus.api.stockbit.com"

    /** Halaman Stockbit yang masih bagian dari proses login (bukan tanda login selesai). */
    val LOGIN_PATH = Regex("^https://(?:[^/]+\\.)?stockbit\\.com/(?:login|signin|sign-in|register|signup|sign-up|forgot|otp|verify)", RegexOption.IGNORE_CASE)
    val STOCKBIT_URL = Regex("^https://(?:[^/]+\\.)?stockbit\\.com(?:[/?#]|$)", RegexOption.IGNORE_CASE)

    /**
     * User-agent ala Chrome Mobile. Google memblokir login (disallowed_useragent) kalau UA memuat
     * penanda WebView: "; wv" dan "Version/x.y". Keduanya dibuang di sini.
     */
    fun chromeUa(default: String): String =
        default.replace("; wv", "").replace(Regex("Version/\\d+\\.\\d+\\s?"), "")

    fun chromeUa(wv: WebView): String = chromeUa(wv.settings.userAgentString)
}

/** Padanan content.js: cari JWT di localStorage halaman Stockbit (key "at", lalu key lain kecuali refresh/eipo). */
object TokenJs {
    val READ = """(function(){try{
var RE=/eyJ[\w-]+\.[\w-]+\.[\w-]+/,now=Math.floor(Date.now()/1000);
function pj(t){try{var b=t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(atob(b));}catch(e){return null}}
function dec(v){try{return atob(v.trim().replace(/-/g,'+').replace(/_/g,'/'))}catch(e){return null}}
function find(k){try{var v=localStorage.getItem(k);if(!v)return null;var m=v.match(RE);if(m)return m[0];var d=dec(v);m=d&&d.match(RE);return m?m[0]:null}catch(e){return null}}
var keys=['at'].concat(Object.keys(localStorage).filter(function(k){return k!=='at'&&!/refresh|eipo|^ar${'$'}|^are${'$'}/i.test(k)}));
for(var i=0;i<keys.length;i++){var t=find(keys[i]);if(!t)continue;var d=pj(t);if(!d)continue;if(d.exp&&d.exp<=now)continue;return {token:t,exp:d.exp||0}}
return null}catch(e){return null}})()"""

    /** Hasil evaluateJavascript (JSON atau "null") -> pasangan token/exp, atau null. */
    fun parse(raw: String?): Pair<String, Long>? {
        if (raw.isNullOrBlank() || raw == "null") return null
        return try {
            val o = JSONObject(raw)
            val t = o.optString("token", "")
            if (t.isEmpty()) null else t to o.optLong("exp", 0L)
        } catch (e: Exception) { null }
    }
}
