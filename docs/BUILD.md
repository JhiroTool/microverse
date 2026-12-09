# Android build and release

## Identity

| Field | Value |
| --- | --- |
| Name | Microverse |
| Slug | `microverse` |
| Android package | `com.microverse.app` |
| Version | 1.0.0 |
| Version code | 1 |
| Orientation | Portrait |
| Scheme | `microverse` |

Keep the package name and signing key for future updates. A new package name
creates a separate app; a new signing key cannot update an installed copy.

## Option A: EAS Build (recommended)

Requirements: a free Expo account and network access for the build service.

```bash
npx eas-cli login
npx eas-cli build --platform android --profile preview
```

`eas.json` defines the `preview` and `production` profiles with
`"buildType": "apk"` and internal distribution. `cli.appVersionSource` is
`local`, so `app.json` supplies the version and version code.

Download the APK from the build page, then verify it:

```bash
sha256sum microverse.apk
```

No APK was generated in this environment: EAS CLI was not installed and no
Expo account was logged in.

## Option B: local release build

Requirements:

- JDK 17.
- Android SDK with build tools and platform 35 or newer.
- `ANDROID_HOME` set.
- Network access for the first Gradle dependency download.

This project is a managed Expo app with no checked-in `android/` directory.
Generate it, then build:

```bash
npx expo prebuild --platform android
cd android
./gradlew assembleRelease
```

The APK is written to
`android/app/build/outputs/apk/release/app-release.apk`.

A local release build needs a signing key. Create one once and keep it safe:

```bash
keytool -genkeypair -v \
  -keystore microverse-release.keystore \
  -alias microverse \
  -keyalg RSA -keysize 2048 -validity 10000
```

Store the keystore and passwords outside the repository. Do not commit them.
Configure signing through `android/gradle.properties` and a local
`android/app/build.gradle` change, or use EAS credentials. Losing this key means
future APKs cannot update an installed Microverse copy.

This machine had no Java and no Android SDK, so the local build was not run.

## Before building

```bash
npm run typecheck
npm run lint
npm test
npx expo-doctor
npx expo export --platform android
```

## Artifact checks

On a machine with the Android build tools:

```bash
aapt dump badging app-release.apk | head -5   # package, version, label
apksigner verify --print-certs app-release.apk
unzip -l app-release.apk | tail -5            # size and contents
```

Confirm:

- package `com.microverse.app`;
- version name `1.0.0`, version code `1`;
- signed with the expected key;
- no camera, microphone, location or storage permissions;
- installs and starts with no Metro server.

## Install for personal use

1. Copy the APK to the device.
2. Allow installation from the file manager when Android asks.
3. Install. For an update, install over the existing app with the same package
   and signing key; do not uninstall first.
4. Export a `.microverse` backup before any update.

Android cloud backup is disabled for Microverse. Uninstalling or clearing app
data deletes local worlds unless you exported an archive.
