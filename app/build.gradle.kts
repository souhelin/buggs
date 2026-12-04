plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// GitHub Actions passes unset secrets as empty strings, so treat blank values as missing.
fun envOrNull(name: String): String? = System.getenv(name)?.takeIf { it.isNotBlank() }

val releaseKeystore: File? = envOrNull("KEYSTORE_PATH")?.let { file(it) }?.takeIf { it.isFile }

android {
    namespace = "io.github.souhelin.buggsai"
    compileSdk = 35
    defaultConfig {
        applicationId = "io.github.souhelin.buggsai"
        minSdk = 29
        targetSdk = 35
        versionCode = 3
        versionName = "3.0.0-ondevice"
        ndk { abiFilters += "arm64-v8a" }
    }
    ndkVersion = "27.2.12479018"
    buildFeatures { buildConfig = false; compose = true }
    // The AndroidX LiveData lint detector crashes with AGP 8.7 Kotlin analysis.
    // Neither module uses LiveData; all other lint checks remain enabled.
    lint { disable += "NullSafeMutableLiveData" }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
    kotlinOptions { jvmTarget = "21" }

    signingConfigs {
        if (releaseKeystore != null) {
            create("release") {
                storeFile = releaseKeystore
                storePassword = envOrNull("KEYSTORE_PASSWORD")
                keyAlias = envOrNull("KEY_ALIAS") ?: "app"
                keyPassword = envOrNull("KEY_PASSWORD") ?: envOrNull("KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            // Only sign when a keystore is provided (CI secrets); otherwise an
            // unsigned release APK is produced and the debug build is unaffected.
            if (releaseKeystore != null) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation(platform("androidx.compose:compose-bom:2025.08.00"))
    implementation("androidx.compose.material3:material3:1.5.0-alpha04")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation(project(":llama-kt"))
    // Keep coroutines aligned with Kotlin 2.0.21 used by the app and pinned llama.kt build.
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
}
