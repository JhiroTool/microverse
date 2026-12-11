import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const { expo } = JSON.parse(readFileSync(join(projectRoot, 'app.json'), 'utf8'));
const gradleFile = join(projectRoot, 'android', 'app', 'build.gradle');
const [apk, buildTools, expectedSigner] = process.argv.slice(2);
const executableSuffix = process.platform === 'win32' ? '.exe' : '';

try {
  if (existsSync(gradleFile)) {
    const gradle = readFileSync(gradleFile, 'utf8');
    const identity = {
      applicationId: expo.android.package,
      versionCode: expo.android.versionCode,
      versionName: expo.version,
    };
    for (const [field, expected] of Object.entries(identity)) {
      const actual = gradle.match(new RegExp(`^\\s*${field}\\s+['\"]?([^'\"\\s]+)`, 'm'))?.[1];
      if (actual !== String(expected)) {
        throw new Error(`Generated Android ${field} differs from app.json. Synchronize it before building.`);
      }
    }
    console.info('Generated Android metadata matches app.json.');
  } else {
    console.info('Generate the native project before checking Gradle metadata.');
  }

  if (apk) {
    if (!buildTools) {
      throw new Error('Pass the Android SDK build-tools directory after the APK path.');
    }
    const aapt = join(buildTools, `aapt${executableSuffix}`);
    const badging = execFileSync(aapt, ['dump', 'badging', apk], { encoding: 'utf8' });
    const identity = `name='${expo.android.package}' versionCode='${expo.android.versionCode}' versionName='${expo.version}'`;
    if (!badging.split(/\r?\n/).some((line) => line.startsWith(`package: ${identity}`))) {
      throw new Error('APK package or version differs from app.json.');
    }
    const permissions = execFileSync(aapt, ['dump', 'permissions', apk], { encoding: 'utf8' });
    const unexpected = expo.android.blockedPermissions.filter((permission) => permissions.includes(`'${permission}'`));
    if (unexpected.length > 0) {
      throw new Error(`APK requests blocked permissions: ${unexpected.join(', ')}`);
    }
    const java = process.env.JAVA_HOME
      ? join(process.env.JAVA_HOME, 'bin', `java${executableSuffix}`)
      : `java${executableSuffix}`;
    const signing = execFileSync(java, [
      '-jar', join(buildTools, 'lib', 'apksigner.jar'), 'verify', '--print-certs', apk,
    ], { encoding: 'utf8' });
    const fingerprint = signing.match(/certificate SHA-256 digest:\s*([a-f\d]{64})/i)?.[1];
    if (!fingerprint || signing.includes('CN=Android Debug')) {
      throw new Error('The APK needs a verified release certificate before it can be distributed.');
    }
    if (expectedSigner && fingerprint.toLowerCase() !== expectedSigner.replaceAll(':', '').toLowerCase()) {
      throw new Error('The APK signing fingerprint differs from the expected release fingerprint.');
    }
    console.info(`Verified ${identity}\nSigner SHA-256 ${fingerprint}`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
