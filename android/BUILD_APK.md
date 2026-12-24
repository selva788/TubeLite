# Building the Standalone TubeLite Android APK (No Chrome Required)

This `android/` folder is a complete **pure native Kotlin Android project** for **TubeLite**. It does **not** use Chrome, Custom Tabs, TWA, Bubblewrap, Capacitor, or an external Node server.

## Standalone APK Features
- **Zero-Chrome Native UI**: Standard Android Views (`#09090b` true-dark matte theme), zero Compose/Glide/Retrofit/Gson bloat.
- **On-Device Search, Links & Playlist Import**: Searches YouTube directly via `HttpURLConnection`, imports public/unlisted YouTube playlist URLs (`list=...`, capped at 30 items) into Queue & local Folders, and supports Android Share (`ACTION_SEND`) and deep links (`ACTION_VIEW`).
- **Click-to-Load Player**: Keeps **0 WebViews** allocated until you tap **Play**. Unloads cleanly with one tap (**Unload**) or automatically on background (**Auto-Unload**).
- **Persistent Audio-Only Mini-Bar**: Tap **Audio Bar** (or Back while playing) to park playback inside a 1×1 px invisible host and browse Search, Library, or Efficiency while listening with **Play/Pause**, **Next**, and **✕ Unload** controls. *(Disable Auto-Unload in Efficiency if you also want audio to keep running when switching apps or locking the screen.)*
- **In-App Video Rotation**: Tap **Rotate** to lock fullscreen landscape inside TubeLite even with phone auto-rotate OFF, with floating **Flip 180°** and **Portrait** controls.
- **Resume Timestamps & Sleep Timer**: Saves playback position locally inside `VideoItem` (`resumeSeconds`), resumes automatically via `&start=`, offers **Start Over**, and includes a **15m / 30m / 45m / 60m / End of Video** sleep timer that unloads the WebView when done.
- **Queue Next & One-Tap VPN Switch**: Advance through your Queue with **Next Video ▶** from Watch or the Mini-Bar. Guest `youtube-nocookie.com` stays the default, with a one-tap **VPN: Off / On** switch to `youtube.com`, optional **Sign In (VPN)** sheet (no passwords stored/read by TubeLite), and **Browser** fallback.
- **Local Library**: Saved, History, and Folders stored in `SharedPreferences` using the exact same JSON schema as TubeLite Web.

---

## Option 1 — Build the APK Automatically via GitHub Actions (No Android Studio Needed)
1. Push this repository (or extract `tubelite-android-project.zip`) to a GitHub repo.
2. Open the **Actions** tab → select **Build TubeLite Android APK** → click **Run workflow**.
3. Wait ~2 minutes, then download **`TubeLite-standalone-debug-apk`**.
4. Unzip it on your Poco M2 Pro and install **`app-debug.apk`**.

## Option 2 — Build Locally in Android Studio or Terminal
1. Open the **`android/`** folder in Android Studio (Koala/Ladybug or newer) with JDK 17.
2. Wait for Gradle Sync to finish.
3. Click **Build → Build Bundle(s) / APK(s) → Build APK(s)** (or run `gradle assembleDebug` inside `android/`).
4. The installable APK will be written to:
   `android/app/build/outputs/apk/debug/app-debug.apk`

## Moving Your Saved Videos from TubeLite Web to the APK
1. In TubeLite Web → **Library** → **Export JSON**.
2. In the TubeLite APK → **Library** → **Import JSON** and pick `tubelite-library.json`.
