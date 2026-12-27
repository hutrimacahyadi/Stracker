import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// versionName/versionCode ditulis tools/sync_web.py dari extension/manifest.json
val vp = Properties().apply {
    val f = file("version.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

val ksPath: String? = System.getenv("KEYSTORE_PATH")

android {
    namespace = "id.stracker.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "id.stracker.app"
        minSdk = 26
        targetSdk = 34
        versionCode = (vp.getProperty("versionCode") ?: "1").toInt()
        versionName = vp.getProperty("versionName") ?: "0.0.0"
    }

    signingConfigs {
        if (!ksPath.isNullOrBlank()) {
            create("release") {
                storeFile = file(ksPath)
                storePassword = System.getenv("KEYSTORE_PASSWORD")
                keyAlias = System.getenv("KEY_ALIAS")
                keyPassword = System.getenv("KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Tanpa keystore rahasia, APK ditandatangani kunci debug (bisa dipasang, tapi tidak bisa menimpa build lain).
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("androidx.appcompat:appcompat:1.6.1")
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("androidx.work:work-runtime-ktx:2.9.0")
    testImplementation("junit:junit:4.13.2")
}
