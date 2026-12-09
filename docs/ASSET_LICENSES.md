# Asset inventory and licenses

Microverse ships its visual and audio assets inside the app. Nothing is
downloaded at runtime.

| Asset group | Files | Source | License |
| --- | --- | --- | --- |
| Editorial font | `@expo-google-fonts/fraunces` (Fraunces 600 SemiBold) | Google Fonts, bundled package | SIL Open Font License 1.1 |
| Interface font | `@expo-google-fonts/inter` (400, 500, 600) | Google Fonts, bundled package | SIL Open Font License 1.1 |
| Interface icons | `@expo/vector-icons` Feather set | Expo vector icons package | MIT (Feather icons: MIT) |
| Terrain, vegetation, organisms | Procedural Skia drawing in `src/rendering` | Original to this project | Original work |
| Biome ambience and weather audio | `assets/audio/*.wav` | Synthesised for this project by `scripts/generate-ambience.mjs` | Original work, no attribution required |
| Launcher icon and splash | `assets/images/*` | Original to this project | Original work |

## Audio generation

The seven loops are mono 16-bit PCM WAV, 22.05 kHz, 8 seconds. Each loop is
generated deterministically from a fixed seed with filtered noise, slow
amplitude movement and quiet tonal layers. Run `node scripts/generate-ambience.mjs`
to regenerate them. No third-party recording is used.

## Third-party runtime libraries

Expo, React Native, Skia, Reanimated and Zustand are used under their published
open-source licenses (MIT/BSD/Apache-2.0). See `package.json` for versions.

## Assets that are not included

Microverse does not bundle stock photography, generated AI artwork, recorded
nature soundscapes or copyrighted reference artwork.
