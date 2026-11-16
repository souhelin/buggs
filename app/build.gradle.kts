plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "io.github.souhelin.buggsai"
    compileSdk = 35
    defaultConfig {
        applicationId = "io.github.souhelin.buggsai"
        minSdk = 24
        targetSdk = 35
        versionCode = 2
        versionName = "2.0.0-gguf"
    }
    buildFeatures { buildConfig = false }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
}
