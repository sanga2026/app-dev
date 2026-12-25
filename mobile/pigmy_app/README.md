# Pigmy Collect

The branch agent's app for door-step pigmy collections. One Flutter code base
for Android, iPhone and the web. What it does is described in `docs/pigmy-app.md`; all the apps together in `docs/apps-overview.md`.

## Server address
- **Phone builds** use `--dart-define=API_URL=https://<server>/api/v1`. Without it, the
  default is `http://192.168.1.6:3000/api/v1`. The agent can also change it on the
  sign-in page (Server address).
- **The web build** calls `/api/v1` on its own address, so serve it next to the API (same origin).

## Build
```
flutter pub get
flutter analyze
# Android (APK to share, or app bundle for the Play Store)
flutter build apk --release --dart-define=API_URL=https://bank.example.com/api/v1
flutter build appbundle --release --dart-define=API_URL=https://bank.example.com/api/v1
# iPhone (needs a Mac with Xcode and an Apple developer account)
flutter build ipa --release --dart-define=API_URL=https://bank.example.com/api/v1
# Web
flutter build web --release --no-tree-shake-icons
```
If the web build comes out without `build/web/assets/AssetManifest*` (a blank page,
"Unexpected token '<'"), delete `build/web` and `.dart_tool/flutter_build` and build again.

## Try it on this PC
Serve `build/web` with `/api` passed to the local API on :3000, then open
http://localhost:8090 in a phone-sized window.

Before release:
- set the app id (`com.bankingos.pigmy_app`) and the signing keys;
- for plain-http test servers, allow cleartext traffic on Android.
