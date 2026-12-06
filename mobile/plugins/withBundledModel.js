const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');

const MODEL_FILENAME = 'trivia-qwen3-0.6b-q4_k_m.gguf';

const BUNDLED_MODEL_MODULE_KT = (packageName) => `package ${packageName}

import android.content.pm.PackageManager
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.io.FileOutputStream
import java.io.IOException

class BundledModelModule(
    private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "BundledModel"

    /**
     * Copies the GGUF out of the APK into app storage (llama.cpp needs a real file path)
     * and resolves its file:// URI.
     *
     * The copy is tagged with the app's install/update time, so installing a new APK always
     * replaces the extracted model - even if the new model has exactly the same size as the
     * old one (true for any re-trained model with the same architecture and quantization).
     */
    @ReactMethod
    fun ensureModelExtracted(assetName: String, promise: Promise) {
        Thread {
            val destFile = File(reactContext.filesDir, assetName)
            val stampFile = File(reactContext.filesDir, "$assetName.stamp")
            val tmpFile = File(reactContext.filesDir, "$assetName.tmp")
            try {
                val assetSize = try {
                    reactContext.assets.openFd(assetName).use { it.length }
                } catch (_: Exception) {
                    -1L // Compressed asset: size unknown until copied.
                }
                val stamp = "\${appLastUpdateTime()}:$assetSize"

                val sizeMatches = assetSize < 0 || destFile.length() == assetSize
                if (destFile.exists() && sizeMatches && stampFile.exists() && stampFile.readText() == stamp) {
                    promise.resolve("file://" + destFile.absolutePath)
                    return@Thread
                }

                // Stale or partial copy: remove it first so only one model's worth of space is needed.
                stampFile.delete()
                tmpFile.delete()
                destFile.delete()
                // Also drop models unpacked by earlier versions under other names (after an app
                // update switches models, the old one would otherwise keep its storage forever).
                reactContext.filesDir.listFiles()?.forEach { file ->
                    val name = file.name
                    val isModelFile = name.endsWith(".gguf") || name.endsWith(".gguf.stamp") || name.endsWith(".gguf.tmp")
                    if (isModelFile && !name.startsWith(assetName)) {
                        file.delete()
                    }
                }

                if (assetSize > 0) {
                    val needed = assetSize + FREE_SPACE_MARGIN_BYTES
                    val available = reactContext.filesDir.usableSpace
                    if (available < needed) {
                        promise.reject(
                            "E_MODEL_NO_SPACE",
                            "Not enough free storage to unpack the built-in model: needs \${needed / MB} MB, " +
                                "only \${available / MB} MB available. Free up some space and retry."
                        )
                        return@Thread
                    }
                }

                reactContext.assets.open(assetName).use { input ->
                    FileOutputStream(tmpFile).use { output ->
                        input.copyTo(output, 1024 * 1024)
                        output.fd.sync()
                    }
                }
                if (assetSize > 0 && tmpFile.length() != assetSize) {
                    throw IOException("Extracted model is truncated (\${tmpFile.length()} of $assetSize bytes)")
                }
                if (!tmpFile.renameTo(destFile)) {
                    throw IOException("Failed to finalize extracted model at \${destFile.absolutePath}")
                }
                stampFile.writeText(stamp)

                promise.resolve("file://" + destFile.absolutePath)
            } catch (e: Exception) {
                tmpFile.delete()
                promise.reject("E_MODEL_EXTRACT", "Failed to extract bundled model '$assetName': \${e.message}", e)
            }
        }.start()
    }

    /**
     * llama.rn pins its threads to the fastest cores, ranked by cpufreq's cpuinfo_max_freq.
     * When no core exposes a readable frequency (some emulators), that ranking is empty and
     * llama.rn ends up with an empty CPU mask - the app must then supply one itself.
     */
    @ReactMethod
    fun getCpuInfo(promise: Promise) {
        val cores = Runtime.getRuntime().availableProcessors()
        val hasCpuFreq = (0 until cores).any { cpu ->
            try {
                File("/sys/devices/system/cpu/cpu$cpu/cpufreq/cpuinfo_max_freq").readText().trim().toLong() > 0
            } catch (_: Exception) {
                false
            }
        }
        promise.resolve(Arguments.createMap().apply {
            putInt("cores", cores)
            putBoolean("hasCpuFreq", hasCpuFreq)
        })
    }

    private fun appLastUpdateTime(): Long {
        val pm = reactContext.packageManager
        val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getPackageInfo(reactContext.packageName, PackageManager.PackageInfoFlags.of(0))
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageInfo(reactContext.packageName, 0)
        }
        return info.lastUpdateTime
    }

    private companion object {
        const val MB = 1024L * 1024L
        const val FREE_SPACE_MARGIN_BYTES = 64L * MB
    }
}
`;

const BUNDLED_MODEL_PACKAGE_KT = (packageName) => `package ${packageName}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class BundledModelPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
        listOf(BundledModelModule(reactContext))

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
        emptyList()
}
`;

function withNoCompressGguf(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      return mod;
    }
    let contents = mod.modResults.contents;
    if (!contents.includes('noCompress "gguf"') && !contents.includes("noCompress 'gguf'")) {
      contents = contents.replace(
        /android\s*\{/,
        `android {\n    aaptOptions {\n        noCompress "gguf"\n    }\n`,
      );
      mod.modResults.contents = contents;
    }
    return mod;
  });
}

// React Native's bundle task only watches .js/.jsx/.ts/.tsx files, so after sync_facts.sh rewrites
// src/data/wikiFacts.json alone, Gradle would skip the bundle and ship the old facts.
const JSON_INPUTS_MARKER = '// Rebuild the JS bundle when the bundled JSON data changes';
const JSON_INPUTS_SNIPPET = `
${JSON_INPUTS_MARKER} (React Native's bundle task only watches .js/.ts files).
tasks.matching { it.name ==~ /createBundle.*JsAndAssets/ }.configureEach {
    inputs.files(fileTree(dir: "\${projectDir}/../../src", include: "**/*.json"))
}
`;

function withJsonBundleInputs(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language === 'groovy' && !mod.modResults.contents.includes(JSON_INPUTS_MARKER)) {
      mod.modResults.contents += JSON_INPUTS_SNIPPET;
    }
    return mod;
  });
}

function withLargeHeap(config) {
  return withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application?.[0];
    if (app && app.$) {
      app.$['android:largeHeap'] = 'true';
    }
    return mod;
  });
}

function withBundledModelRegistration(config) {
  return withMainApplication(config, (mod) => {
    let contents = mod.modResults.contents;
    if (!contents.includes('BundledModelPackage()')) {
      const kotlinValPattern = /val packages = PackageList\(this\)\.packages/;
      const kotlinApplyPattern = /PackageList\(this\)\.packages\.apply\s*\{/;
      if (kotlinValPattern.test(contents)) {
        contents = contents.replace(
          kotlinValPattern,
          `val packages = PackageList(this).packages\n            packages.add(BundledModelPackage())`,
        );
      } else if (kotlinApplyPattern.test(contents)) {
        contents = contents.replace(
          kotlinApplyPattern,
          `PackageList(this).packages.apply {\n              add(BundledModelPackage())`,
        );
      }
      mod.modResults.contents = contents;
    }
    return mod;
  });
}

function withBundledModelFiles(config, props = {}) {
  const modelSourceRel = props.modelSource || `../fused_qwen3/${MODEL_FILENAME}`;
  const assetName = props.assetName || MODEL_FILENAME;

  return withDangerousMod(config, [
    'android',
    async (mod) => {
      const projectRoot = mod.modRequest.projectRoot;
      const platformRoot = mod.modRequest.platformProjectRoot;
      const packageName = config.android?.package || 'com.byteoutburst.wikitrivia';

      // 1. Copy (or hardlink) the GGUF model into android/app/src/main/assets/
      const srcPath = path.resolve(projectRoot, modelSourceRel);
      if (!fs.existsSync(srcPath)) {
        throw new Error(
          `Bundled GGUF model not found at ${srcPath}. Run ./export_gguf.sh in the repo root first.`,
        );
      }

      const assetsDir = path.join(platformRoot, 'app', 'src', 'main', 'assets');
      fs.mkdirSync(assetsDir, { recursive: true });
      const destAssetPath = path.join(assetsDir, assetName);

      // Remove any previously bundled model (including this one): after switching models the
      // old GGUF would otherwise stay in the assets folder and ship in the APK too.
      for (const file of fs.readdirSync(assetsDir)) {
        if (file.endsWith('.gguf')) {
          fs.unlinkSync(path.join(assetsDir, file));
        }
      }
      try {
        // Hardlink avoids duplicating 770 MB on macOS APFS while Gradle still packages it cleanly
        fs.linkSync(srcPath, destAssetPath);
      } catch {
        fs.copyFileSync(srcPath, destAssetPath);
      }

      // 2. Write the native Kotlin asset extractor module
      const javaPackageDir = path.join(
        platformRoot,
        'app',
        'src',
        'main',
        'java',
        ...packageName.split('.'),
      );
      fs.mkdirSync(javaPackageDir, { recursive: true });
      fs.writeFileSync(
        path.join(javaPackageDir, 'BundledModelModule.kt'),
        BUNDLED_MODEL_MODULE_KT(packageName),
        'utf8',
      );
      fs.writeFileSync(
        path.join(javaPackageDir, 'BundledModelPackage.kt'),
        BUNDLED_MODEL_PACKAGE_KT(packageName),
        'utf8',
      );

      return mod;
    },
  ]);
}

module.exports = function withBundledModel(config, props = {}) {
  config = withNoCompressGguf(config);
  config = withJsonBundleInputs(config);
  config = withLargeHeap(config);
  config = withBundledModelRegistration(config);
  config = withBundledModelFiles(config, props);
  return config;
};
