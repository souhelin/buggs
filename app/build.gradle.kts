plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
val buggsWebUrl = providers.gradleProperty("buggsWebUrl")
    .orElse("https://example.invalid")
    .get()
require(buggsWebUrl.startsWith("https://") || buggsWebUrl.startsWith("http://")) {
    "buggsWebUrl must start with https:// or http://"
}
android {
    namespace = "io.github.souhelin.buggsai"
    compileSdk = 35
    defaultConfig {
        applicationId = "io.github.souhelin.buggsai"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }
    buildFeatures { buildConfig = true }
    buildTypes {
        debug {
            buildConfigField("String", "BUGGS_WEB_URL", "\"$buggsWebUrl\"")
        }
        release {
            isMinifyEnabled = false
            buildConfigField("String", "BUGGS_WEB_URL", "\"$buggsWebUrl\"")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
