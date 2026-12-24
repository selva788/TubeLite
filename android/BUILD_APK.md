# Building the Standalone TubeLite Android APK (No Chrome Required)

This `android/` folder is a complete **pure native Kotlin Android project** for **TubeLite**. It does **not** use Chrome, Custom Tabs, TWA, Bubblewrap, Capacitor, or an external Node server.

## How It Works Without Chrome
- **App Shell & UI**: Native Android Views (`#09090b` true-dark matte theme), zero heavy runtime frameworks (no Compose, no Glide, no Retrofit, no Gson).
- **YouTube Search & Link Lookup**: Performed directly on-device via `HttpURLConnection` + `org.json` in `YouTubeClient.kt`.
- **Thumbnails**: Optional (`Off`, `Low 120p`, `Std 360p`) loaded into a bounded **2 MB `RGB_565` RAM-only LRU cache** (zero disk cache).
- **Local Library**: Stored in `SharedPreferences` using the exact same JSON backup schema as TubeLite Web. Export/Import uses Android's native file picker.
- **Share Target & Deep Links**: Share any YouTube link (`ACTION_SEND`) or open `youtube.com` / `youtu.be` links directly in TubeLite.
- **Playback**: Keeps **0 WebViews** allocated until you tap **Play**. When playing, mounts **1** transient OS `android.webkit.WebView` (built into Android System WebView, separate from the Chrome browser app) and calls `destroy()` immediately on **Unload Player**, **Back**, or **onStop** (Auto-Unload).

---

## Option 1 — Build the APK Automatically via GitHub Actions (No Android Studio Needed)
1. Push this repository (or extract `tubelite-android-project.zip`) to a GitHub repo.
2. Open the **Actions** tab → select **Build TubeLite Android APK** → click **Run workflow**.
3. Wait ~2 minutes, then download the **`TubeLite-standalone-debug-apk`** artifact.
4. Unzip it on your Poco M2 Pro and install **`app-debug.apk`**.

## Option 2 — Build Locally in Android Studio or Terminal
1. Open the **`android/`** folder in Android Studio (Koala/Ladybug or newer) with JDK 17.
2. Wait for Gradle Sync to finish.
3. Click **Build → Build Bundle(s) / APK(s) → Build APK(s)** (or run `gradle assembleDebug` inside `android/`).
4. The installable APK will be written to:
   `android/app/build/outputs/apk/debug/app-debug.apk`

For a shrunk release APK (~2–4 MB), configure your signing keystore in Android Studio (**Build → Generate Signed App Bundle / APK**) and choose **release**.

## Moving Your Saved Videos from TubeLite Web to the APK
1. In TubeLite Web → **Library** → **Export JSON**.
2. In the TubeLite APK → **Library** → **Import JSON** and pick `tubelite-library.json`.
