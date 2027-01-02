import org.gradle.api.DefaultTask
import org.gradle.api.file.DirectoryProperty
import org.gradle.api.tasks.InputDirectory
import org.gradle.api.tasks.OutputDirectory
import org.gradle.api.tasks.TaskAction

plugins {
    alias(libs.plugins.android.application)
}

abstract class SyncWebAssetsTask : DefaultTask() {
    @get:InputDirectory
    abstract val webDistDir: DirectoryProperty

    @get:OutputDirectory
    abstract val outputAssetsDir: DirectoryProperty

    @TaskAction
    fun sync() {
        val src = webDistDir.get().asFile
        require(src.resolve("index.html").exists()) {
            "Missing ${src.absolutePath}/index.html. Run `npm run build:app` in the repository root before building the APK."
        }
        val dstRoot = outputAssetsDir.get().asFile
        dstRoot.deleteRecursively()
        val wwwDir = dstRoot.resolve("www")
        src.copyRecursively(wwwDir, overwrite = true)
    }
}

val syncWebApp = tasks.register<SyncWebAssetsTask>("syncWebApp") {
    description = "Copies the built web app (npm run build:app -> ../app-dist) into Android assets/www"
    webDistDir.set(rootProject.projectDir.parentFile.resolve("app-dist"))
}

android {
    namespace = "com.pocketavatar.aura"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.pocketavatar.aura"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.7.1-aura"
    }

    androidResources {
        noCompress += listOf("wasm", "bin", "onnx", "data", "mp4", "webp")
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Signed with debug config by default when no external release keystore is provided so the APK installs directly on Android devices.
            signingConfig = signingConfigs.getByName("debug")
        }
        debug {
            isDebuggable = true
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(
            syncWebApp,
            SyncWebAssetsTask::outputAssetsDir
        )
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.ktx)
    implementation(libs.androidx.webkit)
}
