plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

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
    buildFeatures { buildConfig = false }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
    kotlinOptions { jvmTarget = "21" }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
    implementation(project(":llama-kt"))
    // Keep coroutines aligned with Kotlin 2.0.21 used by the app and pinned llama.kt build.
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
}
