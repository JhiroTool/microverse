# Android build and release

## Identity

| Field | Value |
| --- | --- |
| Name | Microverse |
| Slug | `microverse` |
| Android package | `com.microverse.app` |
| Version | 1.1.0 |
| Version code | 2 |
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

The 1.1.0 APK was built with Option B (local release build) because no Expo
account was logged in.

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

- JDK 21 (Android Studio JBR) and Android SDK platform 37 built the 1.1.0 APK.

### Windows notes for the local build

The first local build failed in Ninja with `Filename longer than 260
characters`. Two local changes fixed it:

1. A Ninja 1.12.1 binary replaces the Ninja from the SDK CMake package, and
   `android/local.properties` sets `cmake.dir` to that copy.
2. The app and reanimated CMake builds use a short staging path (`C:\rbuild`)
   through `buildStagingDirectory`.

The generated `android/` folder is not in Git, so these changes stay on this
machine. The release keystore is at
`%USERPROFILE%\.microverse\microverse-release.keystore`, alias `microverse`.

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
- version name `1.1.0`, version code `2`;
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
