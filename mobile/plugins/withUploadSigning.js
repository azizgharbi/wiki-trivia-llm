const { withAppBuildGradle } = require('@expo/config-plugins');

/**
 * Signs release builds with the Google Play upload key when its location and password are in the
 * environment (`task bundle` reads the password from the macOS Keychain, so it is never written to
 * a file). Without them, release builds keep Expo's debug key, as before: fine for local APKs,
 * rejected by Google Play.
 */
const MARKER = '// wikitrivia: sign release builds with the Play upload key (plugins/withUploadSigning.js)';
const SNIPPET = `
${MARKER}
def wikitriviaUploadStore = System.getenv("WIKITRIVIA_UPLOAD_STORE_FILE")
if (wikitriviaUploadStore) {
    def wikitriviaUploadPassword = System.getenv("WIKITRIVIA_UPLOAD_PASSWORD")
    if (!wikitriviaUploadPassword) {
        throw new GradleException("WIKITRIVIA_UPLOAD_STORE_FILE is set but WIKITRIVIA_UPLOAD_PASSWORD is not")
    }
    android.signingConfigs.create("upload") {
        storeFile file(wikitriviaUploadStore)
        storePassword wikitriviaUploadPassword
        keyAlias(System.getenv("WIKITRIVIA_UPLOAD_KEY_ALIAS") ?: "upload")
        keyPassword wikitriviaUploadPassword
    }
    android.buildTypes.release.signingConfig = android.signingConfigs.upload
}
`;

module.exports = function withUploadSigning(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language === 'groovy' && !mod.modResults.contents.includes(MARKER)) {
      mod.modResults.contents += SNIPPET;
    }
    return mod;
  });
};
