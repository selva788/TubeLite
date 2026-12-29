package com.tubelite.app

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Debug
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.util.concurrent.Executors

/**
 * TubeLite standalone native Android app.
 * - Zero Google Chrome app dependency (no TWA / Custom Tabs).
 * - Zero WebView allocated until the user explicitly taps Play on a video.
 * - Single ephemeral OS WebView destroyed immediately on Unload, Back, or onStop.
 */
class MainActivity : AppCompatActivity() {

    private enum class AppTab { HOME, WATCH, LIBRARY, EFFICIENCY }
    private enum class LibraryTab { SAVED, HISTORY, FOLDERS }

    private val cCanvas = Color.parseColor("#09090b")
    private val cSurface = Color.parseColor("#121215")
    private val cElevated = Color.parseColor("#18181b")
    private val cHairline = Color.parseColor("#27272a")
    private val cAccent = Color.parseColor("#ef4444")
    private val cTextPrimary = Color.parseColor("#fafafa")
    private val cTextMuted = Color.parseColor("#a1a1aa")
    private val cTextDim = Color.parseColor("#71717a")
    private val cDangerBg = Color.parseColor("#181012")
    private val cDangerBorder = Color.parseColor("#7f1d1d")
    private val cDangerText = Color.parseColor("#fecaca")

    private lateinit var store: TubeLiteStore
    private lateinit var library: StoredLibrary

    private val executor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())

    private var currentTab = AppTab.HOME
    private var previousTab = AppTab.HOME
    private var currentLibraryTab = LibraryTab.SAVED

    private var searchResults: List<VideoItem> = emptyList()
    private var lastQuery = ""
    private var isSearching = false
    private var searchError: String? = null
    private var searchSeq = 0
    private var libraryFilter = ""
    private var selectedCollectionId: String? = null

    private var activeVideo: VideoItem? = null
    private val queue = ArrayList<VideoItem>()

    // Ephemeral playback state: strictly null unless actively watching or listening in mini-bar.
    private var activeWebView: WebView? = null
    private var signInWebView: WebView? = null
    private var fullscreenView: View? = null
    private var fullscreenCallback: WebChromeClient.CustomViewCallback? = null
    // In-app rotation independent of phone auto-rotate: 0 = portrait, 1 = landscape, 2 = reverse landscape.
    private var manualRotationMode = 0
    private var isManualFullscreen = false
    private var isAudioMiniActive = false
    private var isAudioOnlyMode = false
    private var isPlayerPaused = false
    private var isLoopEnabled = false
    private var currentPlaybackSeconds = 0
    private var lastSavedSeconds = 0
    private var audioOnlyTimeText: TextView? = null
    private var audioOnlyPlayBtn: TextView? = null
    private var lastNonZeroMediaVolume = -1
    private var volumeSeekBar: SeekBar? = null
    private var volumePercentText: TextView? = null
    private var volumeMuteBtn: TextView? = null
    private var isUpdatingVolumeUi = false

    // Sleep timer state (zero overhead when off).
    private var sleepEndAtMs = 0L
    private var sleepEndOfVideo = false
    private val sleepTickRunnable = object : Runnable {
        override fun run() {
            if (sleepEndAtMs <= 0L) return
            val remainingMs = sleepEndAtMs - System.currentTimeMillis()
            if (remainingMs <= 0L) {
                cancelSleepTimer()
                if (activeWebView != null) {
                    saveCurrentResumePosition(force = true)
                    destroyPlayerWebView()
                    toast("Sleep timer finished — player unloaded.")
                    renderCurrentView()
                }
                return
            }
            updateMiniBar()
            mainHandler.postDelayed(this, 1000L)
        }
    }

    // Root views
    private lateinit var rootFrame: FrameLayout
    private lateinit var mainColumn: LinearLayout
    private lateinit var topBar: LinearLayout
    private lateinit var contentScroll: ScrollView
    private lateinit var contentContainer: LinearLayout
    private lateinit var miniBar: LinearLayout
    private lateinit var miniTitleText: TextView
    private lateinit var miniMetaText: TextView
    private lateinit var miniPlayPauseBtn: TextView
    private lateinit var miniNextBtn: TextView
    private lateinit var audioHostContainer: FrameLayout
    private lateinit var bottomNav: LinearLayout
    private lateinit var fullscreenContainer: FrameLayout
    private lateinit var signInContainer: FrameLayout
    private lateinit var dimOverlay: FrameLayout

    private lateinit var navHomeText: TextView
    private lateinit var navLibraryText: TextView
    private lateinit var navEfficiencyText: TextView

    private val exportLauncher = registerForActivityResult(
        ActivityResultContracts.CreateDocument("application/json")
    ) { uri: Uri? ->
        if (uri == null) return@registerForActivityResult
        try {
            val json = store.exportJson(library)
            contentResolver.openOutputStream(uri)?.use { out ->
                out.write(json.toByteArray(Charsets.UTF_8))
            }
            toast("Library exported as JSON.")
        } catch (_: Exception) {
            toast("Could not save backup file.")
        }
    }

    private val importLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri: Uri? ->
        if (uri == null) return@registerForActivityResult
        try {
            val raw = contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use {
                it.readText()
            } ?: return@registerForActivityResult
            val parsed = store.importJson(raw)
            if (parsed == null) {
                toast("Invalid TubeLite backup file.")
                return@registerForActivityResult
            }
            library = parsed
            store.save(library)
            toast("Library imported.")
            renderCurrentView()
        } catch (_: Exception) {
            toast("Could not read JSON file.")
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = TubeLiteStore(applicationContext)
        library = store.load()

        buildShell()
        setupBackNavigation()
        handleIncomingIntent(intent)
        if (currentTab != AppTab.WATCH) {
            renderCurrentView()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        activeWebView?.let { wv ->
            wv.onResume()
            wv.resumeTimers()
        }
        updateKeepScreenOn()
        syncVolumeBarFromSystem()
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        val handled = super.onKeyDown(keyCode, event)
        if (
            keyCode == KeyEvent.KEYCODE_VOLUME_UP ||
            keyCode == KeyEvent.KEYCODE_VOLUME_DOWN ||
            keyCode == KeyEvent.KEYCODE_VOLUME_MUTE
        ) {
            mainHandler.post { syncVolumeBarFromSystem() }
        }
        return handled
    }

    override fun onStop() {
        super.onStop()
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        saveCurrentResumePosition(force = true)
        val keepForAudioOnly = isAudioOnlyMode && !isPlayerPaused
        if (library.settings.autoUnloadOnHide && activeWebView != null && !keepForAudioOnly) {
            destroyPlayerWebView()
            if (currentTab == AppTab.WATCH) {
                renderCurrentView()
            }
        }
    }

    private fun updateKeepScreenOn() {
        val shouldKeepOn = activeWebView != null && !isPlayerPaused && !isAudioMiniActive &&
            !isAudioOnlyMode && dimOverlay.visibility != View.VISIBLE
        if (shouldKeepOn) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) {
            ThumbnailLoader.clear()
        }
    }

    override fun onDestroy() {
        cancelSleepTimer()
        saveCurrentResumePosition(force = true)
        closeSignInSheet()
        destroyPlayerWebView()
        ThumbnailLoader.clear()
        executor.shutdownNow()
        super.onDestroy()
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    signInContainer.visibility == View.VISIBLE -> closeSignInSheet()
                    dimOverlay.visibility == View.VISIBLE -> hideDimScreen()
                    isManualFullscreen -> exitManualRotation()
                    fullscreenView != null -> exitFullscreen()
                    currentTab == AppTab.WATCH -> navigateTo(previousTab, keepMiniAudio = activeWebView != null)
                    currentTab != AppTab.HOME -> navigateTo(AppTab.HOME, keepMiniAudio = isAudioMiniActive)
                    else -> {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        })
    }

    private fun handleIncomingIntent(intent: Intent?) {
        if (intent == null) return
        val raw = when (intent.action) {
            Intent.ACTION_SEND -> intent.getStringExtra(Intent.EXTRA_TEXT)
            Intent.ACTION_VIEW -> intent.dataString
            else -> null
        } ?: return
        handleLinkOrSearch(raw, allowSearch = false)
    }

    private fun buildShell() {
        rootFrame = FrameLayout(this).apply {
            setBackgroundColor(cCanvas)
        }

        mainColumn = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        // Top compact 48dp bar
        topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(cCanvas)
            setPadding(dp(16), 0, dp(16), 0)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(48)
            )
        }
        val brand = TextView(this).apply {
            text = "TubeLite"
            setTextColor(cTextPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            setOnClickListener { goHome(keepMiniAudio = isAudioMiniActive) }
        }
        val badge = TextView(this).apply {
            text = "Standalone APK"
            setTextColor(cTextMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            gravity = Gravity.END
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        topBar.addView(brand)
        topBar.addView(badge)

        mainColumn.addView(topBar)
        mainColumn.addView(hairline())

        // Scrollable body
        contentScroll = ScrollView(this).apply {
            setBackgroundColor(cCanvas)
            isFillViewport = true
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        }
        contentContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(16), dp(16), dp(28))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }
        contentScroll.addView(contentContainer)
        mainColumn.addView(contentScroll)

        // Docked persistent audio-only mini-bar (visible only when minimized while playing)
        miniBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(cSurface)
            visibility = View.GONE
            setPadding(dp(12), dp(6), dp(8), dp(6))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(54)
            )
            background = GradientDrawable().apply {
                setColor(cSurface)
            }
        }
        val miniTextCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            setOnClickListener {
                if (activeVideo != null) {
                    isAudioMiniActive = false
                    currentTab = AppTab.WATCH
                    renderCurrentView()
                }
            }
        }
        miniTitleText = TextView(this).apply {
            setTextColor(cTextPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        }
        miniMetaText = TextView(this).apply {
            setTextColor(cTextMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        }
        miniTextCol.addView(miniTitleText)
        miniTextCol.addView(miniMetaText)
        miniBar.addView(miniTextCol)

        miniPlayPauseBtn = TextView(this).apply {
            text = "Pause"
            setTextColor(cTextPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            gravity = Gravity.CENTER
            background = roundedBox(cElevated, cHairline, 8)
            setPadding(dp(10), dp(6), dp(10), dp(6))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                dp(36)
            ).apply { marginStart = dp(6) }
            setOnClickListener { togglePlayPause() }
        }
        miniNextBtn = TextView(this).apply {
            text = "Next"
            setTextColor(cTextPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            gravity = Gravity.CENTER
            background = roundedBox(cElevated, cHairline, 8)
            setPadding(dp(9), dp(6), dp(9), dp(6))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                dp(36)
            ).apply { marginStart = dp(6) }
            setOnClickListener { playNextInQueue() }
        }
        val miniCloseBtn = TextView(this).apply {
            text = "✕"
            setTextColor(cDangerText)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(dp(36), dp(36)).apply { marginStart = dp(4) }
            setOnClickListener {
                saveCurrentResumePosition(force = true)
                destroyPlayerWebView()
                toast("Audio unloaded — RAM freed.")
                renderCurrentView()
            }
        }
        miniBar.addView(miniPlayPauseBtn)
        miniBar.addView(miniNextBtn)
        miniBar.addView(miniCloseBtn)
        mainColumn.addView(miniBar)

        // Bottom 56dp navigation bar
        mainColumn.addView(hairline())
        bottomNav = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setBackgroundColor(cCanvas)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(56)
            )
        }
        navHomeText = createNavTab("Home") { goHome(keepMiniAudio = isAudioMiniActive) }
        navLibraryText = createNavTab("Library") { navigateTo(AppTab.LIBRARY, keepMiniAudio = isAudioMiniActive) }
        navEfficiencyText = createNavTab("Efficiency") { navigateTo(AppTab.EFFICIENCY, keepMiniAudio = isAudioMiniActive) }
        val navPaste = createNavTab("Paste") { handleQuickPaste() }

        bottomNav.addView(navHomeText)
        bottomNav.addView(navLibraryText)
        bottomNav.addView(navEfficiencyText)
        bottomNav.addView(navPaste)
        mainColumn.addView(bottomNav)

        rootFrame.addView(mainColumn)

        // 1dp x 1dp invisible audio host so minimized playback stays alive with minimal GPU work
        audioHostContainer = FrameLayout(this).apply {
            alpha = 0f
            layoutParams = FrameLayout.LayoutParams(1, 1, Gravity.TOP or Gravity.START)
        }
        rootFrame.addView(audioHostContainer)

        // Fullscreen container for video rotation
        fullscreenContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }
        rootFrame.addView(fullscreenContainer)

        // Optional transient YouTube Sign-In container (only populated when user taps Sign In)
        signInContainer = FrameLayout(this).apply {
            setBackgroundColor(cCanvas)
            visibility = View.GONE
            isClickable = true
            isFocusable = true
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }
        rootFrame.addView(signInContainer)

        // Black screen-dimmer overlay
        dimOverlay = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
            visibility = View.GONE
            isClickable = true
            isFocusable = true
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setOnClickListener { hideDimScreen() }
        }
        val dimText = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(24), dp(24), dp(24), dp(24))
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }
        dimText.addView(TextView(this).apply {
            text = "Screen dimmed · Tap anywhere to return"
            setTextColor(Color.parseColor("#52525b"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            gravity = Gravity.CENTER
        })
        dimText.addView(TextView(this).apply {
            text = "Lower Poco M2 Pro brightness too for maximum battery savings."
            setTextColor(Color.parseColor("#3f3f46"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            gravity = Gravity.CENTER
            setPadding(0, dp(6), 0, 0)
        })
        dimOverlay.addView(dimText)
        rootFrame.addView(dimOverlay)

        setContentView(rootFrame)

        ViewCompat.setOnApplyWindowInsetsListener(mainColumn) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
    }

    private fun createNavTab(label: String, onClick: () -> Unit): TextView {
        return TextView(this).apply {
            text = label
            gravity = Gravity.CENTER
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setTextColor(cTextMuted)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            minHeight = dp(44)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f)
            setOnClickListener { onClick() }
        }
    }

    private fun updateNavHighlight() {
        navHomeText.setTextColor(
            if (currentTab == AppTab.HOME || currentTab == AppTab.WATCH) cAccent else cTextMuted
        )
        navLibraryText.setTextColor(if (currentTab == AppTab.LIBRARY) cAccent else cTextMuted)
        navEfficiencyText.setTextColor(if (currentTab == AppTab.EFFICIENCY) cAccent else cTextMuted)
    }

    private fun navigateTo(next: AppTab, keepMiniAudio: Boolean = false) {
        if (next != AppTab.WATCH) {
            hideDimScreen()
            exitManualRotation(resetOrientation = false)
            exitFullscreen()
            if (keepMiniAudio && activeWebView != null && activeVideo != null) {
                parkWebViewForAudioMini()
            } else if (!keepMiniAudio) {
                saveCurrentResumePosition(force = true)
                destroyPlayerWebView()
            }
        } else {
            isAudioMiniActive = false
            updateKeepScreenOn()
        }
        if (next != currentTab) {
            previousTab = if (currentTab == AppTab.WATCH) previousTab else currentTab
            currentTab = next
        }
        renderCurrentView()
        contentScroll.scrollTo(0, 0)
    }

    private fun goHome(keepMiniAudio: Boolean = false) {
        searchSeq++
        searchResults = emptyList()
        lastQuery = ""
        searchError = null
        isSearching = false
        navigateTo(AppTab.HOME, keepMiniAudio = keepMiniAudio)
    }

    private fun parkWebViewForAudioMini() {
        val wv = activeWebView ?: return
        isAudioMiniActive = true
        updateKeepScreenOn()
        (wv.parent as? ViewGroup)?.removeView(wv)
        audioHostContainer.removeAllViews()
        audioHostContainer.addView(
            wv,
            FrameLayout.LayoutParams(1, 1)
        )
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        WindowCompat.getInsetsController(window, window.decorView)
            .show(WindowInsetsCompat.Type.systemBars())
    }

    private fun updateMiniBar() {
        val video = activeVideo
        val shouldShow = activeWebView != null && video != null && currentTab != AppTab.WATCH
        if (!shouldShow || video == null) {
            miniBar.visibility = View.GONE
            return
        }
        miniBar.visibility = View.VISIBLE
        miniTitleText.text = video.title
        val timerSuffix = formatSleepTimerLabel()
        val stateLabel = if (isPlayerPaused) "Paused" else "Audio playing"
        miniMetaText.text = listOfNotNull(
            stateLabel,
            if (currentPlaybackSeconds > 0) YouTubeClient.formatSeconds(currentPlaybackSeconds) else null,
            if (timerSuffix != "Off") "Sleep $timerSuffix" else null
        ).joinToString(" · ")
        miniPlayPauseBtn.text = if (isPlayerPaused) "Play" else "Pause"
        miniNextBtn.visibility = if (queue.isNotEmpty()) View.VISIBLE else View.GONE
    }

    private fun renderCurrentView() {
        updateNavHighlight()
        updateMiniBar()
        contentContainer.removeAllViews()
        when (currentTab) {
            AppTab.HOME -> renderHomeView()
            AppTab.WATCH -> renderWatchView()
            AppTab.LIBRARY -> renderLibraryView()
            AppTab.EFFICIENCY -> renderEfficiencyView()
        }
    }

    // ----------------------------- HOME -----------------------------

    private fun renderHomeView() {
        contentContainer.addView(heading("Watch light. Zero Chrome needed."))
        contentContainer.addView(
            mutedBody(
                "Standalone native app shell. Search YouTube without Shorts or autoplay, or paste any link.",
                bottomSpaceDp = 14
            )
        )

        val input = EditText(this).apply {
            hint = "Search videos or paste YouTube URL / ID…"
            setHintTextColor(cTextDim)
            setTextColor(cTextPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setText(lastQuery)
            inputType = InputType.TYPE_CLASS_TEXT
            imeOptions = EditorInfo.IME_ACTION_SEARCH
            isSingleLine = true
            background = roundedBox(cSurface, cHairline, 10)
            setPadding(dp(14), dp(12), dp(14), dp(12))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(48)
            )
        }
        contentContainer.addView(input)

        val btnRow = horizontalRow(topMarginDp = 10)
        val searchBtn = primaryButton("Search / Open") {
            hideKeyboard(input)
            submitInput(input.text.toString())
        }
        searchBtn.layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f).apply {
            marginEnd = dp(8)
        }
        val pasteBtn = secondaryButton("Paste") {
            val text = readClipboardText()
            if (text.isNullOrBlank()) {
                toast("Clipboard is empty.")
            } else {
                input.setText(text)
                submitInput(text)
            }
        }
        btnRow.addView(searchBtn)
        btnRow.addView(pasteBtn)
        contentContainer.addView(btnRow)

        input.setOnEditorActionListener { _, actionId, event ->
            val enter = event?.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN
            if (actionId == EditorInfo.IME_ACTION_SEARCH || enter) {
                hideKeyboard(input)
                submitInput(input.text.toString())
                true
            } else {
                false
            }
        }

        // Compact status line
        val infoLine = TextView(this).apply {
            val modeLabel = when (library.settings.thumbnailMode) {
                ThumbnailMode.OFF -> "Off (Text)"
                ThumbnailMode.LOW -> "Low 120p"
                ThumbnailMode.STANDARD -> "Std 360p"
            }
            text = "Thumbnails: $modeLabel · Cap: ${library.settings.resultCap} · WebViews: ${if (activeWebView != null) 1 else 0}"
            setTextColor(cTextMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setPadding(0, dp(10), 0, dp(4))
        }
        contentContainer.addView(infoLine)

        // Recent queries
        if (library.recentQueries.isNotEmpty()) {
            val recentWrap = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(0, dp(8), 0, dp(8))
            }
            recentWrap.addView(sectionLabel("Recent searches"))
            val scrollRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            val hScroll = android.widget.HorizontalScrollView(this).apply {
                isHorizontalScrollBarEnabled = false
                addView(scrollRow)
            }
            library.recentQueries.forEach { q ->
                val chip = secondaryButton(q) {
                    input.setText(q)
                    submitInput(q)
                }
                chip.layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    dp(36)
                ).apply { marginEnd = dp(8) }
                scrollRow.addView(chip)
            }
            recentWrap.addView(hScroll)
            contentContainer.addView(recentWrap)
        }

        if (isSearching) {
            contentContainer.addView(infoCard("Searching YouTube directly on-device…", "Zero player or browser scripts loaded."))
            return
        }

        if (searchError != null) {
            val errCard = cardContainer(cDangerBg, cDangerBorder).apply {
                addView(TextView(this@MainActivity).apply {
                    text = searchError
                    setTextColor(cDangerText)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                })
                if (lastQuery.isNotEmpty()) {
                    addView(secondaryButton("Retry search") { runSearch(lastQuery) }.apply {
                        layoutParams = LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams.WRAP_CONTENT,
                            dp(40)
                        ).apply { topMargin = dp(10) }
                    })
                }
            }
            contentContainer.addView(errCard)
            return
        }

        val capped = searchResults.take(library.settings.resultCap)
        if (capped.isNotEmpty()) {
            contentContainer.addView(sectionLabel("Results for \"$lastQuery\" (${capped.size})"))
            capped.forEach { video ->
                contentContainer.addView(createVideoCard(video))
            }
            return
        }

        if (lastQuery.isNotEmpty()) {
            contentContainer.addView(infoCard("No videos matched \"$lastQuery\"", "Try simpler keywords or paste a YouTube URL directly."))
            return
        }

        if (library.history.isNotEmpty()) {
            contentContainer.addView(sectionLabel("Jump back in"))
            library.history.take(6).forEach { video ->
                contentContainer.addView(createVideoCard(video))
            }
        } else {
            contentContainer.addView(
                infoCard(
                    "Zero idle WebViews",
                    "TubeLite uses pure native Android views until you press Play. YouTube links shared from any app open straight here."
                )
            )
        }
    }

    private fun submitInput(raw: String) {
        handleLinkOrSearch(raw, allowSearch = true)
    }

    private fun handleLinkOrSearch(raw: String, allowSearch: Boolean) {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return
        val videoId = YouTubeClient.parseVideoId(trimmed)
        val playlistId = YouTubeClient.parsePlaylistId(trimmed)

        if (videoId != null && playlistId != null) {
            AlertDialog.Builder(this)
                .setTitle("YouTube link detected")
                .setMessage("This link includes both a video and a playlist.")
                .setPositiveButton("Import Playlist") { _, _ -> importPlaylistById(playlistId) }
                .setNegativeButton("Open Video") { _, _ -> openVideoById(videoId) }
                .show()
            return
        }
        if (playlistId != null) {
            importPlaylistById(playlistId)
            return
        }
        if (videoId != null) {
            openVideoById(videoId)
            return
        }
        if (allowSearch) {
            runSearch(trimmed)
        }
    }

    private fun handleQuickPaste() {
        val text = readClipboardText()
        if (text.isNullOrBlank()) {
            navigateTo(AppTab.HOME, keepMiniAudio = isAudioMiniActive)
            toast("Paste a YouTube video or playlist link into the search box.")
            return
        }
        val videoId = YouTubeClient.parseVideoId(text)
        val playlistId = YouTubeClient.parsePlaylistId(text)
        if (videoId != null || playlistId != null) {
            handleLinkOrSearch(text, allowSearch = false)
        } else {
            navigateTo(AppTab.HOME, keepMiniAudio = isAudioMiniActive)
            toast("Paste a YouTube video or playlist link into the search box.")
        }
    }

    private fun importPlaylistById(playlistId: String) {
        isSearching = true
        searchError = null
        currentTab = AppTab.HOME
        renderCurrentView()

        executor.execute {
            try {
                val (playlistTitle, items) = YouTubeClient.fetchPlaylistVideos(playlistId, 30)
                mainHandler.post {
                    isSearching = false
                    if (items.isEmpty()) {
                        searchError = "Playlist appears empty or private."
                        renderCurrentView()
                        return@post
                    }
                    queue.clear()
                    if (items.size > 1) {
                        queue.addAll(items.drop(1))
                    }
                    val folder = CollectionFolder(
                        id = "col_${System.currentTimeMillis()}",
                        name = playlistTitle.take(40),
                        videoIds = items.map { it.id }
                    )
                    val mergedSaved = (items.filter { v -> library.saved.none { it.id == v.id } } + library.saved)
                    library = library.copy(
                        saved = mergedSaved,
                        collections = listOf(folder) + library.collections
                    )
                    store.save(library)
                    toast("Imported \"${folder.name}\" (${items.size} videos) to Queue & Folders.")
                    openVideo(items.first())
                }
            } catch (_: Exception) {
                mainHandler.post {
                    isSearching = false
                    searchError = "Could not load playlist. Make sure it is public or unlisted."
                    renderCurrentView()
                }
            }
        }
    }

    private fun runSearch(query: String) {
        val requestSeq = ++searchSeq
        isSearching = true
        searchError = null
        lastQuery = query
        currentTab = AppTab.HOME
        renderCurrentView()

        executor.execute {
            try {
                val results = YouTubeClient.searchVideos(query, library.settings.resultCap)
                mainHandler.post {
                    if (requestSeq != searchSeq) return@post
                    isSearching = false
                    searchResults = results
                    val updatedQueries = (listOf(query) + library.recentQueries.filterNot {
                        it.equals(query, ignoreCase = true)
                    }).take(TubeLiteStore.MAX_QUERIES)
                    library = library.copy(recentQueries = updatedQueries)
                    store.save(library)
                    if (currentTab == AppTab.HOME) renderCurrentView()
                }
            } catch (e: Exception) {
                mainHandler.post {
                    if (requestSeq != searchSeq) return@post
                    isSearching = false
                    searchResults = emptyList()
                    val reason = when (e) {
                        is java.net.UnknownHostException -> "No internet connection or DNS error."
                        is java.net.SocketTimeoutException -> "Search timed out. Check your connection."
                        else -> e.message?.take(70)?.let { " ($it)" }.orEmpty()
                    }
                    searchError = if (reason.startsWith(" (")) {
                        "Search is temporarily unavailable$reason. You can still paste any YouTube link directly."
                    } else {
                        "$reason You can still paste any YouTube link directly."
                    }
                    if (currentTab == AppTab.HOME) renderCurrentView()
                }
            }
        }
    }

    private fun openVideoById(videoId: String) {
        isSearching = true
        searchError = null
        renderCurrentView()
        executor.execute {
            val item = YouTubeClient.fetchVideoMetadata(videoId)
            mainHandler.post {
                isSearching = false
                openVideo(item)
            }
        }
    }

    private fun getStoredResumeSeconds(videoId: String): Int {
        val fromHistory = library.history.firstOrNull { it.id == videoId }?.resumeSeconds ?: 0
        val fromSaved = library.saved.firstOrNull { it.id == videoId }?.resumeSeconds ?: 0
        return maxOf(fromHistory, fromSaved)
    }

    private fun persistResumeForVideo(videoId: String, seconds: Int) {
        val clean = seconds.coerceAtLeast(0)
        val updatedHistory = library.history.map { if (it.id == videoId) it.copy(resumeSeconds = clean) else it }
        val updatedSaved = library.saved.map { if (it.id == videoId) it.copy(resumeSeconds = clean) else it }
        library = library.copy(history = updatedHistory, saved = updatedSaved)
        if (activeVideo?.id == videoId) {
            activeVideo = activeVideo?.copy(resumeSeconds = clean)
        }
        store.save(library)
    }

    private fun saveCurrentResumePosition(force: Boolean = false) {
        val video = activeVideo ?: return
        if (activeWebView == null) return
        val sec = currentPlaybackSeconds
        if (sec < 5) return
        if (force || (!isPlayerPaused && kotlin.math.abs(sec - lastSavedSeconds) >= 10)) {
            lastSavedSeconds = sec
            persistResumeForVideo(video.id, sec)
        }
    }

    private fun openVideo(video: VideoItem) {
        if (currentTab != AppTab.WATCH) {
            previousTab = currentTab
        }
        saveCurrentResumePosition(force = true)
        destroyPlayerWebView()
        val storedResume = maxOf(video.resumeSeconds, getStoredResumeSeconds(video.id))
        val hydrated = video.copy(addedAt = System.currentTimeMillis(), resumeSeconds = storedResume)
        activeVideo = hydrated
        currentPlaybackSeconds = storedResume
        lastSavedSeconds = storedResume
        val updatedHistory = (listOf(hydrated) + library.history.filterNot { it.id == hydrated.id })
            .take(TubeLiteStore.MAX_HISTORY)
        library = library.copy(history = updatedHistory)
        store.save(library)
        currentTab = AppTab.WATCH
        renderCurrentView()
        contentScroll.scrollTo(0, 0)
    }

    private fun playNextInQueue() {
        if (queue.isEmpty()) {
            toast("Queue is empty.")
            return
        }
        val next = queue.removeAt(0)
        val prevTabBeforeNext = currentTab
        val wasInMini = currentTab != AppTab.WATCH && isAudioMiniActive
        openVideo(next)
        if (wasInMini) {
            mountPlayerWebView(next.id, next.resumeSeconds)
            parkWebViewForAudioMini()
            currentTab = prevTabBeforeNext
            renderCurrentView()
        }
    }

    // ----------------------------- WATCH -----------------------------

    private fun renderWatchView() {
        val video = activeVideo ?: run {
            navigateTo(AppTab.HOME)
            return
        }

        val headerRow = horizontalRow(bottomMarginDp = 12)
        headerRow.addView(secondaryButton("← Back") {
            navigateTo(previousTab, keepMiniAudio = activeWebView != null)
        })
        val status = TextView(this).apply {
            text = if (activeWebView != null) "Player mounted · 1 WebView" else "Facade active · 0 WebViews"
            setTextColor(cTextMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            typeface = Typeface.MONOSPACE
            gravity = Gravity.END
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        headerRow.addView(status)
        contentContainer.addView(headerRow)

        // 16:9 Player Frame
        val widthPx = (resources.displayMetrics.widthPixels - dp(32)).coerceAtLeast(dp(280))
        val heightPx = (widthPx * 9) / 16
        val playerFrame = FrameLayout(this).apply {
            background = roundedBox(Color.BLACK, cHairline, 10)
            clipToOutline = true
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                heightPx
            )
        }

        val resumeSec = video.resumeSeconds
        val currentWv = activeWebView
        audioOnlyTimeText = null
        audioOnlyPlayBtn = null
        if (currentWv != null && isAudioOnlyMode) {
            // Park WebView in 1x1 invisible host so zero video frames are composited on GPU/screen.
            (currentWv.parent as? ViewGroup)?.removeView(currentWv)
            audioHostContainer.removeAllViews()
            audioHostContainer.addView(currentWv, FrameLayout.LayoutParams(1, 1))
            playerFrame.addView(buildAudioOnlyCard(video))
        } else if (currentWv != null) {
            (currentWv.parent as? ViewGroup)?.removeView(currentWv)
            playerFrame.addView(
                currentWv,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            )
        } else {
            val posterUrl = YouTubeClient.getFacadePosterUrl(video.id, library.settings.thumbnailMode)
            if (posterUrl != null) {
                val img = ImageView(this).apply {
                    scaleType = ImageView.ScaleType.CENTER_CROP
                    alpha = 0.72f
                    layoutParams = FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                }
                ThumbnailLoader.loadInto(img, posterUrl)
                playerFrame.addView(img)
            }
            val overlay = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                setBackgroundColor(Color.parseColor("#66000000"))
                layoutParams = FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
                setOnClickListener {
                    mountPlayerWebView(video.id, resumeSec)
                    renderCurrentView()
                }
            }
            val playCircle = TextView(this).apply {
                text = "▶"
                setTextColor(cTextPrimary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
                gravity = Gravity.CENTER
                background = GradientDrawable().apply {
                    shape = GradientDrawable.OVAL
                    setColor(cAccent)
                }
                layoutParams = LinearLayout.LayoutParams(dp(64), dp(64))
            }
            overlay.addView(playCircle)
            overlay.addView(TextView(this).apply {
                text = if (resumeSec >= 10) {
                    "Resume from ${YouTubeClient.formatSeconds(resumeSec)}"
                } else {
                    "Tap to load player"
                }
                setTextColor(cTextPrimary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
                setPadding(0, dp(10), 0, 0)
            })
            overlay.addView(TextView(this).apply {
                text = "Zero WebView RAM used until playback starts"
                setTextColor(cTextMuted)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setPadding(0, dp(2), 0, 0)
            })
            playerFrame.addView(overlay)
        }
        contentContainer.addView(playerFrame)

        if (currentWv == null && resumeSec >= 10) {
            contentContainer.addView(secondaryButton("Start Over from 0:00") {
                currentPlaybackSeconds = 0
                lastSavedSeconds = 0
                persistResumeForVideo(video.id, 0)
                mountPlayerWebView(video.id, 0)
                renderCurrentView()
            }.apply {
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    dp(36)
                ).apply { topMargin = dp(8) }
            })
        }

        // Metadata
        contentContainer.addView(TextView(this).apply {
            text = video.title
            setTextColor(cTextPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            setPadding(0, dp(14), 0, dp(4))
        })
        val metaParts = listOfNotNull(
            video.channel.ifEmpty { null },
            video.duration.ifEmpty { null },
            video.views.ifEmpty { null }
        )
        contentContainer.addView(TextView(this).apply {
            text = metaParts.joinToString(" · ")
            setTextColor(cTextMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setPadding(0, 0, 0, dp(12))
        })
        contentContainer.addView(hairline())

        // Action Buttons Row 1 (Player controls)
        if (activeWebView != null) {
            val ctrlRow = horizontalRow(topMarginDp = 12)
            ctrlRow.addView(secondaryButton("Audio Bar") {
                navigateTo(previousTab, keepMiniAudio = true)
            }.apply {
                layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f).apply { marginEnd = dp(6) }
            })
            ctrlRow.addView(secondaryButton("Rotate") {
                enterManualRotation(1)
            }.apply {
                layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f).apply { marginEnd = dp(6) }
            })
            ctrlRow.addView(secondaryButton("Dim") { showDimScreen() }.apply {
                layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f).apply { marginEnd = dp(6) }
            })
            ctrlRow.addView(dangerButton("Unload") {
                saveCurrentResumePosition(force = true)
                destroyPlayerWebView()
                toast("Player unloaded — RAM freed.")
                renderCurrentView()
            }.apply {
                layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f)
            })
            contentContainer.addView(ctrlRow)

            val subCtrlRow = horizontalRow(topMarginDp = 8)
            subCtrlRow.addView(toggleChipButton(
                if (isAudioOnlyMode) "Video Mode" else "Audio Only",
                isAudioOnlyMode
            ) {
                toggleAudioOnlyMode()
            }.apply {
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
                setPadding(dp(4), 0, dp(4), 0)
                layoutParams = LinearLayout.LayoutParams(0, dp(38), 1f).apply { marginEnd = dp(5) }
            })
            subCtrlRow.addView(toggleChipButton(
                if (isLoopEnabled) "Loop: On" else "Loop",
                isLoopEnabled
            ) {
                isLoopEnabled = !isLoopEnabled
                activeWebView?.evaluateJavascript("window.tlSetLoop && window.tlSetLoop($isLoopEnabled);", null)
                toast(if (isLoopEnabled) "Loop enabled — video will repeat." else "Loop turned off.")
                renderCurrentView()
            }.apply {
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
                setPadding(dp(4), 0, dp(4), 0)
                layoutParams = LinearLayout.LayoutParams(0, dp(38), 1f).apply { marginEnd = dp(5) }
            })
            subCtrlRow.addView(secondaryButton("Sleep: ${formatSleepTimerLabel()}") {
                showSleepTimerDialog()
            }.apply {
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
                setPadding(dp(4), 0, dp(4), 0)
                layoutParams = LinearLayout.LayoutParams(0, dp(38), 1f).apply {
                    if (queue.isNotEmpty()) marginEnd = dp(5)
                }
            })
            if (queue.isNotEmpty()) {
                subCtrlRow.addView(primaryButton("Next ▶") {
                    playNextInQueue()
                }.apply {
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
                    setPadding(dp(4), 0, dp(4), 0)
                    layoutParams = LinearLayout.LayoutParams(0, dp(38), 1f)
                })
            }
            contentContainer.addView(subCtrlRow)
        } else if (queue.isNotEmpty()) {
            contentContainer.addView(primaryButton("Next in Queue (${queue.size})") {
                playNextInQueue()
            }.apply {
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    dp(40)
                ).apply { topMargin = dp(10) }
            })
        }

        // Action Buttons Row 2 (Library actions)
        val isSaved = library.saved.any { it.id == video.id }
        val isQueued = queue.any { it.id == video.id }
        val actRow = horizontalRow(topMarginDp = 10)
        actRow.addView(toggleChipButton(if (isSaved) "Saved" else "Save", isSaved) {
            toggleSave(video)
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f).apply { marginEnd = dp(6) }
        })
        actRow.addView(toggleChipButton(if (isQueued) "Queued" else "Queue", isQueued) {
            toggleQueue(video)
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f).apply { marginEnd = dp(6) }
        })
        actRow.addView(secondaryButton("Folder") { showFolderDialog(video) }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f).apply { marginEnd = dp(6) }
        })
        actRow.addView(secondaryButton("Copy") {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("YouTube Link", "https://www.youtube.com/watch?v=${video.id}"))
            toast("YouTube link copied.")
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f)
        })
        contentContainer.addView(actRow)

        // Resolution selector (unrestricted: Auto / 1080p / 720p / 480p / 240p)
        contentContainer.addView(buildQualitySelectorRow(
            topMarginDp = 12,
            onSelected = { quality ->
                val changed = library.settings.preferredQuality != quality
                library = library.copy(settings = library.settings.copy(preferredQuality = quality))
                store.save(library)
                if (activeWebView != null) {
                    val safeQ = quality.key
                    activeWebView?.evaluateJavascript("window.tlSetQuality && window.tlSetQuality('$safeQ');", null)
                    if (changed) {
                        saveCurrentResumePosition(force = true)
                        mountPlayerWebView(video.id, currentPlaybackSeconds)
                    }
                }
                toast(
                    if (quality == VideoQuality.AUTO) "Resolution set to Auto (full range up to 1080p)."
                    else "Requested ${quality.label} (also selectable in player gear icon)."
                )
                renderCurrentView()
            }
        ))

        // Native media volume bar directly below resolution selector
        contentContainer.addView(buildVolumeControlRow(topMarginDp = 10))

        contentContainer.addView(
            mutedBody(
                "Tip: Resolution supports Auto, 1080p, 720p, 480p, and 240p (you can also switch inside the player gear icon). Tap Audio Bar to listen while browsing inside TubeLite.",
                topSpaceDp = 8,
                bottomSpaceDp = 8
            )
        )

        // One-tap VPN switch + Sign In + Open Browser
        val vpnRow = horizontalRow(bottomMarginDp = 14)
        vpnRow.addView(toggleChipButton(
            if (library.settings.useStandardEmbed) "VPN: On" else "VPN: Off",
            library.settings.useStandardEmbed
        ) {
            val nextVpn = !library.settings.useStandardEmbed
            saveCurrentResumePosition(force = true)
            library = library.copy(settings = library.settings.copy(useStandardEmbed = nextVpn))
            store.save(library)
            if (activeWebView != null) {
                mountPlayerWebView(video.id, currentPlaybackSeconds)
            }
            toast(if (nextVpn) "Switched to youtube.com embed (VPN)." else "Switched back to guest no-cookie mode.")
            renderCurrentView()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(38), 1f).apply { marginEnd = dp(6) }
        })
        vpnRow.addView(secondaryButton("Sign In") {
            openSignInSheet()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(38), 1f).apply { marginEnd = dp(6) }
        })
        vpnRow.addView(secondaryButton("Browser") {
            runCatching {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/watch?v=${video.id}")))
            }.onFailure {
                toast("No browser app found to open this link.")
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(38), 1f)
        })
        contentContainer.addView(vpnRow)

        // Queue
        val qHeader = horizontalRow(bottomMarginDp = 6)
        qHeader.addView(sectionLabel("Queue (${queue.size})").apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        if (queue.isNotEmpty()) {
            qHeader.addView(TextView(this).apply {
                text = "Clear"
                setTextColor(cTextMuted)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setPadding(dp(8), dp(4), dp(8), dp(4))
                setOnClickListener {
                    queue.clear()
                    toast("Queue cleared.")
                    renderCurrentView()
                }
            })
        }
        contentContainer.addView(qHeader)

        if (queue.isEmpty()) {
            contentContainer.addView(mutedBody("Queue is empty. Tap Queue on any video to line it up next."))
        } else {
            queue.forEach { qv -> contentContainer.addView(createVideoCard(qv)) }
        }
    }

    private inner class PlayerJsBridge {
        @JavascriptInterface
        fun onTimeUpdate(seconds: Int) {
            mainHandler.post {
                if (seconds >= 0) {
                    currentPlaybackSeconds = seconds
                    saveCurrentResumePosition(force = false)
                    if (currentTab != AppTab.WATCH && activeWebView != null) {
                        updateMiniBar()
                    }
                    audioOnlyTimeText?.text = YouTubeClient.formatSeconds(seconds)
                }
            }
        }

        @JavascriptInterface
        fun onPlayState(state: Int) {
            mainHandler.post {
                when (state) {
                    1 -> {
                        isPlayerPaused = false
                        audioOnlyPlayBtn?.text = "Pause"
                        updateKeepScreenOn()
                    }
                    2 -> {
                        isPlayerPaused = true
                        audioOnlyPlayBtn?.text = "Play"
                        updateKeepScreenOn()
                        saveCurrentResumePosition(force = true)
                    }
                    0 -> {
                        val vid = activeVideo?.id
                        if (vid != null) {
                            currentPlaybackSeconds = 0
                            lastSavedSeconds = 0
                            persistResumeForVideo(vid, 0)
                        }
                        if (sleepEndOfVideo) {
                            isPlayerPaused = true
                            audioOnlyPlayBtn?.text = "Play"
                            cancelSleepTimer()
                            destroyPlayerWebView()
                            toast("Sleep timer finished — player unloaded.")
                            renderCurrentView()
                            return@post
                        }
                        if (isLoopEnabled) {
                            isPlayerPaused = false
                            audioOnlyPlayBtn?.text = "Pause"
                            activeWebView?.evaluateJavascript(
                                "window.tlSend && (window.tlSend('seekTo',[0,true]),window.tlSend('playVideo',[]));",
                                null
                            )
                            updateKeepScreenOn()
                            updateMiniBar()
                            return@post
                        }
                        isPlayerPaused = true
                        audioOnlyPlayBtn?.text = "Play"
                        updateKeepScreenOn()
                        if (queue.isNotEmpty()) {
                            playNextInQueue()
                            return@post
                        }
                    }
                }
                updateMiniBar()
            }
        }

        @JavascriptInterface
        fun onPlayerError(code: Int) {
            mainHandler.post {
                val msg = when (code) {
                    2 -> "Invalid video link."
                    5 -> "Playback error in WebView. Tap Unload and retry."
                    100 -> "Video was removed or is private."
                    101, 150 -> "This video blocks embedded playback. Try Browser or VPN switch."
                    else -> "Player error ($code). Tap Unload and retry."
                }
                toast(msg)
            }
        }
    }

    private fun togglePlayPause() {
        val wv = activeWebView ?: return
        val cmd = if (isPlayerPaused) "playVideo" else "pauseVideo"
        isPlayerPaused = !isPlayerPaused
        wv.evaluateJavascript("window.tlSend && window.tlSend('$cmd');", null)
        if (isPlayerPaused) saveCurrentResumePosition(force = true)
        audioOnlyPlayBtn?.text = if (isPlayerPaused) "Play" else "Pause"
        updateKeepScreenOn()
        updateMiniBar()
    }

    private fun seekBySeconds(delta: Int) {
        val wv = activeWebView ?: return
        val target = (currentPlaybackSeconds + delta).coerceAtLeast(0)
        currentPlaybackSeconds = target
        audioOnlyTimeText?.text = YouTubeClient.formatSeconds(target)
        wv.evaluateJavascript("window.tlSend && window.tlSend('seekTo',[$target,true]);", null)
    }

    private fun toggleAudioOnlyMode() {
        if (activeWebView == null) return
        if (isManualFullscreen) exitManualRotation(resetOrientation = true)
        isAudioOnlyMode = !isAudioOnlyMode
        activeWebView?.evaluateJavascript("window.tlSetAudioOnly && window.tlSetAudioOnly($isAudioOnlyMode);", null)
        updateKeepScreenOn()
        toast(
            if (isAudioOnlyMode) "Audio Only on — video hidden & lowest quality."
            else "Switched back to video mode."
        )
        renderCurrentView()
    }

    private fun buildAudioOnlyCard(video: VideoItem): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(cSurface)
            setPadding(dp(18), dp(14), dp(18), dp(14))
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )

            addView(TextView(this@MainActivity).apply {
                text = "AUDIO ONLY"
                setTextColor(cAccent)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
                letterSpacing = 0.08f
                gravity = Gravity.CENTER
            })

            addView(TextView(this@MainActivity).apply {
                text = video.title
                setTextColor(cTextPrimary)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
                gravity = Gravity.CENTER
                setPadding(0, dp(6), 0, dp(2))
            })

            val tView = TextView(this@MainActivity).apply {
                text = YouTubeClient.formatSeconds(currentPlaybackSeconds)
                setTextColor(cTextMuted)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                typeface = Typeface.MONOSPACE
                gravity = Gravity.CENTER
            }
            audioOnlyTimeText = tView
            addView(tView)

            addView(TextView(this@MainActivity).apply {
                text = "Video hidden · Lowest quality stream"
                setTextColor(cTextDim)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                gravity = Gravity.CENTER
                setPadding(0, dp(2), 0, dp(10))
            })

            val row = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                )
            }
            row.addView(secondaryButton("-10s") { seekBySeconds(-10) }.apply {
                layoutParams = LinearLayout.LayoutParams(dp(58), dp(36)).apply { marginEnd = dp(6) }
            })
            val pp = primaryButton(if (isPlayerPaused) "Play" else "Pause") {
                togglePlayPause()
            }.apply {
                layoutParams = LinearLayout.LayoutParams(dp(76), dp(36)).apply { marginEnd = dp(6) }
            }
            audioOnlyPlayBtn = pp
            row.addView(pp)
            row.addView(secondaryButton("+10s") { seekBySeconds(10) }.apply {
                layoutParams = LinearLayout.LayoutParams(dp(58), dp(36)).apply { marginEnd = dp(6) }
            })
            row.addView(secondaryButton("Video") {
                toggleAudioOnlyMode()
            }.apply {
                layoutParams = LinearLayout.LayoutParams(dp(64), dp(36))
            })
            addView(row)
        }
    }

    private fun formatSleepTimerLabel(): String {
        if (sleepEndOfVideo) return "End"
        if (sleepEndAtMs <= 0L) return "Off"
        val remSec = ((sleepEndAtMs - System.currentTimeMillis()) / 1000L).coerceAtLeast(0L).toInt()
        return YouTubeClient.formatSeconds(remSec)
    }

    private fun cancelSleepTimer() {
        sleepEndAtMs = 0L
        sleepEndOfVideo = false
        mainHandler.removeCallbacks(sleepTickRunnable)
    }

    private fun showSleepTimerDialog() {
        val options = arrayOf("Off", "15 minutes", "30 minutes", "45 minutes", "60 minutes", "End of video")
        AlertDialog.Builder(this)
            .setTitle("Sleep timer")
            .setItems(options) { _, which ->
                cancelSleepTimer()
                when (which) {
                    1 -> setTimedSleep(15)
                    2 -> setTimedSleep(30)
                    3 -> setTimedSleep(45)
                    4 -> setTimedSleep(60)
                    5 -> {
                        sleepEndOfVideo = true
                        toast("Will unload when this video ends.")
                    }
                    else -> toast("Sleep timer off.")
                }
                if (currentTab == AppTab.WATCH) renderCurrentView() else updateMiniBar()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun setTimedSleep(minutes: Int) {
        sleepEndAtMs = System.currentTimeMillis() + minutes * 60_000L
        sleepEndOfVideo = false
        mainHandler.postDelayed(sleepTickRunnable, 1000L)
        toast("Sleep timer set for ${minutes}m.")
    }

    @SuppressLint("SetJavaScriptEnabled", "AddJavascriptInterface")
    private fun mountPlayerWebView(videoId: String, startSeconds: Int = 0) {
        destroyPlayerWebView()
        isPlayerPaused = false
        isAudioMiniActive = false
        currentPlaybackSeconds = startSeconds.coerceAtLeast(0)
        lastSavedSeconds = currentPlaybackSeconds

        val wv = WebView(this).apply {
            setBackgroundColor(Color.BLACK)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            // Standard HTTP caching prevents re-downloading player scripts and media segments (fixes buffering).
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.setSupportZoom(false)
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            addJavascriptInterface(PlayerJsBridge(), "TubeLiteBridge")

            val cm = CookieManager.getInstance()
            val allowSession = library.settings.useStandardEmbed
            cm.setAcceptCookie(allowSession)
            cm.setAcceptThirdPartyCookies(this, allowSession)

            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val host = request?.url?.host?.lowercase().orEmpty()
                    if (host.endsWith("youtube-nocookie.com") ||
                        host.endsWith("youtube.com") ||
                        host.endsWith("google.com") ||
                        host.endsWith("googlevideo.com") ||
                        host.endsWith("ytimg.com") ||
                        host.endsWith("gstatic.com") ||
                        host.endsWith("googleapis.com")
                    ) {
                        return false
                    }
                    request?.url?.let { uri ->
                        runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri)) }
                    }
                    return true
                }

                override fun onRenderProcessGone(
                    view: WebView?,
                    detail: RenderProcessGoneDetail?
                ): Boolean {
                    // Recover cleanly if low RAM kills the Chromium renderer instead of crashing TubeLite.
                    val crashed = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && detail?.didCrash() == true
                    mainHandler.post {
                        saveCurrentResumePosition(force = true)
                        destroyPlayerWebView()
                        toast(
                            if (crashed) "Video player recovered from a crash. Tap Play to resume."
                            else "Player freed due to low memory. Tap Play to resume."
                        )
                        renderCurrentView()
                    }
                    return true
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                    if (view == null) return
                    if (isManualFullscreen) {
                        exitManualRotation(resetOrientation = false)
                    }
                    fullscreenView = view
                    fullscreenCallback = callback
                    fullscreenContainer.removeAllViews()
                    fullscreenContainer.addView(
                        view,
                        FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT
                        )
                    )
                    fullscreenContainer.addView(buildRotationControlsOverlay())
                    fullscreenContainer.visibility = View.VISIBLE
                    mainColumn.visibility = View.GONE
                    manualRotationMode = if (manualRotationMode == 2) 2 else 1
                    applyRequestedOrientation(manualRotationMode)
                    hideSystemBars()
                }

                override fun onHideCustomView() {
                    exitFullscreen()
                }
            }
        }
        val embedHost = if (library.settings.useStandardEmbed) "www.youtube.com" else "www.youtube-nocookie.com"
        val startParam = if (startSeconds >= 10) "&start=$startSeconds" else ""
        val selectedQuality = library.settings.preferredQuality
        val vqParam = if (selectedQuality != VideoQuality.AUTO) "&vq=${selectedQuality.key}" else ""
        val embedHtml = """
            <!doctype html>
            <html>
              <head>
                <meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0" />
                <style>
                  html,body{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden;}
                  iframe{border:0;width:100%;height:100%;}
                </style>
              </head>
              <body>
                <iframe
                  id="tl-yt"
                  src="https://$embedHost/embed/$videoId?autoplay=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=https://$embedHost$startParam$vqParam"
                  allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
                  allowfullscreen
                ></iframe>
                <script>
                  (function(){
                    var f = document.getElementById('tl-yt');
                    var preferredQ = '${selectedQuality.key}';
                    var loopOn = $isLoopEnabled;
                    var audioOnlyOn = $isAudioOnlyMode;
                    var appliedOnce = false;
                    window.tlSend = function(cmd, args){
                      if(!f || !f.contentWindow) return;
                      f.contentWindow.postMessage(JSON.stringify({event:'command',func:cmd,args:args || [],id:'tl-yt',channel:'widget'}),'*');
                    };
                    window.tlSetLoop = function(enabled){
                      loopOn = !!enabled;
                    };
                    window.tlApplyQuality = function(){
                      if(!f || !f.contentWindow) return;
                      if(audioOnlyOn){
                        window.tlSend('setPlaybackQualityRange', ['tiny', 'tiny']);
                        window.tlSend('setPlaybackQuality', ['tiny']);
                      } else if(preferredQ === 'auto'){
                        window.tlSend('setPlaybackQualityRange', ['small', 'highres']);
                        window.tlSend('setPlaybackQuality', ['default']);
                      } else {
                        window.tlSend('setPlaybackQualityRange', [preferredQ, preferredQ]);
                        window.tlSend('setPlaybackQuality', [preferredQ]);
                      }
                    };
                    window.tlSetAudioOnly = function(enabled){
                      audioOnlyOn = !!enabled;
                      window.tlApplyQuality();
                    };
                    window.tlSetQuality = function(q){
                      preferredQ = q || 'auto';
                      window.tlApplyQuality();
                    };
                    var handshakeTries = 0;
                    var connected = false;
                    function sendListening(){
                      if(!f || !f.contentWindow || connected || handshakeTries >= 10) return;
                      handshakeTries++;
                      f.contentWindow.postMessage(JSON.stringify({event:'listening',id:'tl-yt',channel:'widget'}),'*');
                    }
                    f.addEventListener('load', function(){
                      sendListening();
                      var timer = setInterval(function(){
                        if(connected || handshakeTries >= 10){ clearInterval(timer); return; }
                        sendListening();
                      }, 500);
                    });
                    window.addEventListener('message', function(e){
                      try {
                        var data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
                        if(!data) return;
                        connected = true;
                        if(data.event === 'onError' && window.TubeLiteBridge){
                          window.TubeLiteBridge.onPlayerError(typeof data.info === 'number' ? data.info : -1);
                          return;
                        }
                        if(data.event === 'onReady' || data.event === 'initialDelivery'){
                          window.tlApplyQuality();
                        }
                        if(!data.info) return;
                        if(typeof data.info.currentTime === 'number' && window.TubeLiteBridge){
                          window.TubeLiteBridge.onTimeUpdate(Math.floor(data.info.currentTime));
                        }
                        if(typeof data.info.playerState === 'number'){
                          if(data.info.playerState === 1 && !appliedOnce){
                            appliedOnce = true;
                            setTimeout(function(){ window.tlApplyQuality(); }, 350);
                          }
                          if(data.info.playerState === 0 && loopOn){
                            window.tlSend('seekTo', [0, true]);
                            window.tlSend('playVideo', []);
                          }
                          if(window.TubeLiteBridge){
                            window.TubeLiteBridge.onPlayState(data.info.playerState);
                          }
                        }
                      } catch(_){}
                    });
                  })();
                </script>
              </body>
            </html>
        """.trimIndent()
        wv.loadDataWithBaseURL("https://$embedHost", embedHtml, "text/html", "UTF-8", null)
        activeWebView = wv
        updateKeepScreenOn()
        updateMiniBar()
    }

    private fun buildQualitySelectorRow(
        topMarginDp: Int = 0,
        bottomMarginDp: Int = 0,
        onSelected: (VideoQuality) -> Unit
    ): LinearLayout {
        val current = library.settings.preferredQuality
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(topMarginDp)
                bottomMargin = dp(bottomMarginDp)
            }
            addView(mutedBody("Video resolution:", bottomSpaceDp = 6))
            val row = horizontalRow()
            VideoQuality.entries.forEachIndexed { idx, q ->
                row.addView(toggleChipButton(q.label, current == q) {
                    onSelected(q)
                }.apply {
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
                    setPadding(dp(4), 0, dp(4), 0)
                    layoutParams = LinearLayout.LayoutParams(0, dp(38), 1f).apply {
                        if (idx < VideoQuality.entries.lastIndex) marginEnd = dp(5)
                    }
                })
            }
            addView(row)
        }
    }

    private fun buildVolumeControlRow(
        topMarginDp: Int = 0,
        bottomMarginDp: Int = 0
    ): LinearLayout {
        val audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val maxVol = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        val currentVol = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC).coerceIn(0, maxVol)
        if (currentVol > 0) {
            lastNonZeroMediaVolume = currentVol
        }

        val percentTv = TextView(this).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.MONOSPACE
            setTextColor(cTextMuted)
        }
        val muteBtn = TextView(this).apply {
            gravity = Gravity.CENTER
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            setPadding(dp(12), 0, dp(12), 0)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                dp(38)
            ).apply { marginEnd = dp(10) }
        }
        val seekBar = SeekBar(this).apply {
            max = maxVol
            progress = currentVol
            progressTintList = ColorStateList.valueOf(cAccent)
            thumbTintList = ColorStateList.valueOf(cAccent)
            progressBackgroundTintList = ColorStateList.valueOf(cHairline)
            layoutParams = LinearLayout.LayoutParams(0, dp(38), 1f)
        }

        volumeSeekBar = seekBar
        volumePercentText = percentTv
        volumeMuteBtn = muteBtn

        applyVolumeUiLabels(currentVol, maxVol, percentTv, muteBtn)

        muteBtn.setOnClickListener {
            val now = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC).coerceIn(0, maxVol)
            val target = if (now > 0) {
                lastNonZeroMediaVolume = now
                0
            } else {
                val restore = if (lastNonZeroMediaVolume > 0) lastNonZeroMediaVolume else (maxVol / 2).coerceAtLeast(1)
                restore.coerceIn(1, maxVol)
            }
            audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0)
            isUpdatingVolumeUi = true
            seekBar.progress = target
            isUpdatingVolumeUi = false
            applyVolumeUiLabels(target, maxVol, percentTv, muteBtn)
        }

        seekBar.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(sb: SeekBar?, progress: Int, fromUser: Boolean) {
                if (isUpdatingVolumeUi) return
                val clamped = progress.coerceIn(0, maxVol)
                if (fromUser) {
                    audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, clamped, 0)
                }
                if (clamped > 0) {
                    lastNonZeroMediaVolume = clamped
                }
                applyVolumeUiLabels(clamped, maxVol, percentTv, muteBtn)
            }

            override fun onStartTrackingTouch(sb: SeekBar?) {}
            override fun onStopTrackingTouch(sb: SeekBar?) {}
        })

        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = roundedBox(cSurface, cHairline, 12)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(topMarginDp)
                bottomMargin = dp(bottomMarginDp)
            }
            val header = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = dp(6) }
                addView(TextView(this@MainActivity).apply {
                    text = "Volume"
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
                    setTextColor(cTextPrimary)
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                })
                addView(percentTv)
            }
            val controls = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                addView(muteBtn)
                addView(seekBar)
            }
            addView(header)
            addView(controls)
        }
    }

    private fun applyVolumeUiLabels(vol: Int, maxVol: Int, percentTv: TextView, muteBtn: TextView) {
        val pct = Math.round(vol * 100f / maxVol.coerceAtLeast(1))
        val muted = vol <= 0
        percentTv.text = if (muted) "Muted" else "$pct%"
        muteBtn.text = if (muted) "Unmute" else "Mute"
        muteBtn.setTextColor(if (muted) cAccent else cTextPrimary)
        muteBtn.background = roundedBox(
            fillColor = if (muted) cDangerBg else cCanvas,
            strokeColor = if (muted) cAccent else cHairline,
            radiusDp = 8
        )
    }

    private fun syncVolumeBarFromSystem() {
        val sb = volumeSeekBar ?: return
        val percentTv = volumePercentText ?: return
        val muteBtn = volumeMuteBtn ?: return
        if (!sb.isAttachedToWindow) return
        val audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val maxVol = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        val currentVol = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC).coerceIn(0, maxVol)
        if (currentVol > 0) {
            lastNonZeroMediaVolume = currentVol
        }
        isUpdatingVolumeUi = true
        sb.max = maxVol
        sb.progress = currentVol
        isUpdatingVolumeUi = false
        applyVolumeUiLabels(currentVol, maxVol, percentTv, muteBtn)
    }

    private fun applyRequestedOrientation(mode: Int) {
        requestedOrientation = when (mode) {
            1 -> ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
            2 -> ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE
            else -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        }
    }

    private fun hideSystemBars() {
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.hide(WindowInsetsCompat.Type.systemBars())
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    }

    private fun buildRotationControlsOverlay(): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(64), dp(12), dp(12))
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or Gravity.END
            )
            addView(secondaryButton("Flip 180°") {
                manualRotationMode = if (manualRotationMode == 1) 2 else 1
                applyRequestedOrientation(manualRotationMode)
            }.apply {
                alpha = 0.85f
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    dp(36)
                ).apply { marginEnd = dp(6) }
            })
            addView(secondaryButton("Portrait") {
                if (isManualFullscreen) {
                    exitManualRotation()
                } else {
                    exitFullscreen()
                }
            }.apply {
                alpha = 0.85f
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    dp(36)
                )
            })
        }
    }

    private fun enterManualRotation(mode: Int) {
        val wv = activeWebView ?: return
        isManualFullscreen = true
        manualRotationMode = mode
        (wv.parent as? ViewGroup)?.removeView(wv)
        fullscreenContainer.removeAllViews()
        fullscreenContainer.addView(
            wv,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        fullscreenContainer.addView(buildRotationControlsOverlay())
        fullscreenContainer.visibility = View.VISIBLE
        mainColumn.visibility = View.GONE
        applyRequestedOrientation(manualRotationMode)
        hideSystemBars()
    }

    private fun exitManualRotation(resetOrientation: Boolean = true) {
        if (!isManualFullscreen) return
        isManualFullscreen = false
        manualRotationMode = 0
        val wv = activeWebView
        if (wv != null) {
            (wv.parent as? ViewGroup)?.removeView(wv)
        }
        fullscreenContainer.removeAllViews()
        fullscreenContainer.visibility = View.GONE
        mainColumn.visibility = View.VISIBLE
        if (resetOrientation) {
            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            WindowCompat.getInsetsController(window, window.decorView)
                .show(WindowInsetsCompat.Type.systemBars())
        }
        if (currentTab == AppTab.WATCH) {
            renderCurrentView()
        }
    }

    private fun destroyPlayerWebView() {
        exitManualRotation(resetOrientation = false)
        exitFullscreen()
        isAudioMiniActive = false
        isAudioOnlyMode = false
        isPlayerPaused = false
        audioOnlyTimeText = null
        audioOnlyPlayBtn = null
        manualRotationMode = 0
        if (::audioHostContainer.isInitialized) {
            audioHostContainer.removeAllViews()
        }
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        WindowCompat.getInsetsController(window, window.decorView)
            .show(WindowInsetsCompat.Type.systemBars())
        if (library.settings.useStandardEmbed) {
            runCatching { CookieManager.getInstance().flush() }
        }
        val wv = activeWebView
        activeWebView = null
        if (::miniBar.isInitialized) {
            miniBar.visibility = View.GONE
        }
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (wv == null) return
        (wv.parent as? ViewGroup)?.removeView(wv)
        wv.removeJavascriptInterface("TubeLiteBridge")
        wv.stopLoading()
        wv.loadUrl("about:blank")
        wv.clearHistory()
        wv.removeAllViews()
        wv.destroy()
    }

    private fun hasYouTubeSessionCookies(): Boolean {
        return try {
            val cookies = CookieManager.getInstance().getCookie("https://www.youtube.com").orEmpty()
            cookies.contains("SID=") || cookies.contains("SAPISID=") || cookies.contains("LOGIN_INFO=")
        } catch (_: Exception) {
            false
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun openSignInSheet() {
        closeSignInSheet()
        destroyPlayerWebView()

        val cm = CookieManager.getInstance()
        cm.setAcceptCookie(true)

        val wrapper = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(cCanvas)
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        val header = horizontalRow().apply {
            setBackgroundColor(cCanvas)
            setPadding(dp(14), dp(10), dp(14), dp(10))
        }
        header.addView(TextView(this).apply {
            text = "YouTube Sign-In (VPN)"
            setTextColor(cTextPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        header.addView(primaryButton("Done") {
            cm.flush()
            val signedIn = hasYouTubeSessionCookies()
            if (signedIn && !library.settings.useStandardEmbed) {
                library = library.copy(settings = library.settings.copy(useStandardEmbed = true))
                store.save(library)
            }
            closeSignInSheet()
            toast(
                if (signedIn) "Session saved — Standard YouTube embed enabled."
                else "Closed sign-in. You can retry or switch VPN server."
            )
            renderCurrentView()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                dp(36)
            )
        })
        wrapper.addView(header)
        wrapper.addView(hairline())

        wrapper.addView(TextView(this).apply {
            text = "TubeLite never reads or stores your password. Cookies stay in Android System WebView only. Note: Google sometimes blocks login inside embedded WebViews for security."
            setTextColor(cTextMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
            setPadding(dp(14), dp(8), dp(14), dp(8))
            setBackgroundColor(cSurface)
        })
        wrapper.addView(hairline())

        val wv = WebView(this).apply {
            setBackgroundColor(cCanvas)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cm.setAcceptThirdPartyCookies(this, true)
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val host = request?.url?.host?.lowercase().orEmpty()
                    val allowed = host.endsWith("google.com") ||
                        host.endsWith("youtube.com") ||
                        host.endsWith("gstatic.com") ||
                        host.endsWith("googleapis.com") ||
                        host.endsWith("googleusercontent.com")
                    if (allowed) return false
                    request?.url?.let { uri ->
                        runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri)) }
                    }
                    return true
                }
            }
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        }
        wv.loadUrl("https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com")
        signInWebView = wv
        wrapper.addView(wv)

        signInContainer.removeAllViews()
        signInContainer.addView(wrapper)
        signInContainer.visibility = View.VISIBLE
        ViewCompat.setOnApplyWindowInsetsListener(wrapper) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
    }

    private fun closeSignInSheet() {
        val wv = signInWebView
        signInWebView = null
        if (wv != null) {
            (wv.parent as? ViewGroup)?.removeView(wv)
            wv.stopLoading()
            wv.loadUrl("about:blank")
            wv.clearHistory()
            wv.removeAllViews()
            wv.destroy()
        }
        if (::signInContainer.isInitialized) {
            signInContainer.removeAllViews()
            signInContainer.visibility = View.GONE
        }
    }

    private fun clearSignInSession() {
        closeSignInSheet()
        destroyPlayerWebView()
        runCatching {
            val cm = CookieManager.getInstance()
            cm.removeAllCookies(null)
            cm.flush()
            WebStorage.getInstance().deleteAllData()
        }
        library = library.copy(settings = library.settings.copy(useStandardEmbed = false))
        store.save(library)
        toast("Signed out — cookies cleared and back in no-cookie mode.")
        renderCurrentView()
    }

    private fun exitFullscreen() {
        if (fullscreenView == null) return
        fullscreenContainer.removeAllViews()
        fullscreenContainer.visibility = View.GONE
        mainColumn.visibility = View.VISIBLE
        fullscreenView = null
        fullscreenCallback?.onCustomViewHidden()
        fullscreenCallback = null
        manualRotationMode = 0
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        WindowCompat.getInsetsController(window, window.decorView)
            .show(WindowInsetsCompat.Type.systemBars())
        if (currentTab == AppTab.WATCH) {
            renderCurrentView()
        }
    }

    private fun showDimScreen() {
        dimOverlay.visibility = View.VISIBLE
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    private fun hideDimScreen() {
        dimOverlay.visibility = View.GONE
        updateKeepScreenOn()
    }

    // ----------------------------- LIBRARY -----------------------------

    private fun renderLibraryView() {
        contentContainer.addView(heading("Local Library"))
        contentContainer.addView(
            mutedBody("Stored on this device only. Compatible with TubeLite Web JSON backups.", bottomSpaceDp = 12)
        )

        val backupRow = horizontalRow(bottomMarginDp = 12)
        backupRow.addView(secondaryButton("Export JSON") {
            exportLauncher.launch("tubelite-library.json")
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginEnd = dp(8) }
        })
        backupRow.addView(secondaryButton("Import JSON") {
            importLauncher.launch(arrayOf("application/json", "*/*"))
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(40), 1f)
        })
        contentContainer.addView(backupRow)

        val segRow = horizontalRow(bottomMarginDp = 12)
        segRow.addView(toggleChipButton("Saved (${library.saved.size})", currentLibraryTab == LibraryTab.SAVED) {
            currentLibraryTab = LibraryTab.SAVED
            renderCurrentView()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginEnd = dp(6) }
        })
        segRow.addView(toggleChipButton("History (${library.history.size})", currentLibraryTab == LibraryTab.HISTORY) {
            currentLibraryTab = LibraryTab.HISTORY
            renderCurrentView()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginEnd = dp(6) }
        })
        segRow.addView(toggleChipButton("Folders (${library.collections.size})", currentLibraryTab == LibraryTab.FOLDERS) {
            currentLibraryTab = LibraryTab.FOLDERS
            renderCurrentView()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(40), 1f)
        })
        contentContainer.addView(segRow)

        val filterInput = EditText(this).apply {
            hint = "Filter library…"
            setHintTextColor(cTextDim)
            setTextColor(cTextPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setText(libraryFilter)
            isSingleLine = true
            background = roundedBox(cSurface, cHairline, 10)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(42)
            ).apply { bottomMargin = dp(12) }
        }
        filterInput.setOnEditorActionListener { _, _, _ ->
            libraryFilter = filterInput.text.toString().trim()
            renderCurrentView()
            true
        }
        contentContainer.addView(filterInput)

        val q = libraryFilter.lowercase()
        when (currentLibraryTab) {
            LibraryTab.SAVED -> {
                if (library.saved.isNotEmpty()) {
                    contentContainer.addView(secondaryButton("Clear All Saved") {
                        AlertDialog.Builder(this)
                            .setTitle("Clear all saved videos?")
                            .setPositiveButton("Clear") { _, _ ->
                                library = library.copy(saved = emptyList())
                                store.save(library)
                                toast("All saved videos cleared.")
                                renderCurrentView()
                            }
                            .setNegativeButton("Cancel", null)
                            .show()
                    }.apply {
                        layoutParams = LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams.WRAP_CONTENT,
                            dp(38)
                        ).apply { bottomMargin = dp(10) }
                    })
                }
                val items = library.saved.filter {
                    q.isEmpty() || it.title.lowercase().contains(q) || it.channel.lowercase().contains(q)
                }
                if (items.isEmpty()) {
                    contentContainer.addView(infoCard("No saved videos yet", "Tap Save on any video to keep it here offline."))
                } else {
                    items.forEach { v ->
                        contentContainer.addView(createVideoCard(v, onRemove = {
                            library = library.copy(saved = library.saved.filterNot { it.id == v.id })
                            store.save(library)
                            toast("Removed from Saved.")
                            renderCurrentView()
                        }))
                    }
                }
            }
            LibraryTab.HISTORY -> {
                if (library.history.isNotEmpty()) {
                    contentContainer.addView(secondaryButton("Clear History") {
                        AlertDialog.Builder(this)
                            .setTitle("Clear watch history?")
                            .setPositiveButton("Clear") { _, _ ->
                                library = library.copy(history = emptyList())
                                store.save(library)
                                toast("History cleared.")
                                renderCurrentView()
                            }
                            .setNegativeButton("Cancel", null)
                            .show()
                    }.apply {
                        layoutParams = LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams.WRAP_CONTENT,
                            dp(38)
                        ).apply { bottomMargin = dp(10) }
                    })
                }
                val items = library.history.filter {
                    q.isEmpty() || it.title.lowercase().contains(q) || it.channel.lowercase().contains(q)
                }
                if (items.isEmpty()) {
                    contentContainer.addView(infoCard("Watch history is empty", "Opened videos are stored locally (up to 60 items)."))
                } else {
                    items.forEach { v ->
                        contentContainer.addView(createVideoCard(v, onRemove = {
                            library = library.copy(history = library.history.filterNot { it.id == v.id })
                            store.save(library)
                            toast("Removed from History.")
                            renderCurrentView()
                        }))
                    }
                }
            }
            LibraryTab.FOLDERS -> {
                val addRow = horizontalRow(bottomMarginDp = 12)
                val folderInput = EditText(this).apply {
                    hint = "New folder (e.g. Study)"
                    setHintTextColor(cTextDim)
                    setTextColor(cTextPrimary)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                    isSingleLine = true
                    background = roundedBox(cSurface, cHairline, 10)
                    setPadding(dp(12), dp(10), dp(12), dp(10))
                    layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f).apply { marginEnd = dp(8) }
                }
                addRow.addView(folderInput)
                addRow.addView(primaryButton("Add") {
                    val name = folderInput.text.toString().trim()
                    if (name.isNotEmpty()) {
                        val col = CollectionFolder("col_${System.currentTimeMillis()}", name, emptyList())
                        library = library.copy(collections = listOf(col) + library.collections)
                        selectedCollectionId = col.id
                        store.save(library)
                        toast("Folder \"$name\" created.")
                        renderCurrentView()
                    }
                })
                contentContainer.addView(addRow)

                if (library.collections.isEmpty()) {
                    contentContainer.addView(infoCard("No local folders yet", "Group videos without signing in online."))
                } else {
                    val selected = library.collections.find { it.id == selectedCollectionId } ?: library.collections.first()
                    selectedCollectionId = selected.id
                    val chipRow = LinearLayout(this).apply {
                        orientation = LinearLayout.HORIZONTAL
                        layoutParams = FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.WRAP_CONTENT,
                            ViewGroup.LayoutParams.WRAP_CONTENT
                        )
                    }
                    library.collections.forEach { col ->
                        chipRow.addView(toggleChipButton("${col.name} (${col.videoIds.size})", col.id == selected.id) {
                            selectedCollectionId = col.id
                            renderCurrentView()
                        }.apply {
                            layoutParams = LinearLayout.LayoutParams(
                                ViewGroup.LayoutParams.WRAP_CONTENT,
                                dp(38)
                            ).apply { marginEnd = dp(6) }
                        })
                    }
                    contentContainer.addView(android.widget.HorizontalScrollView(this).apply {
                        isHorizontalScrollBarEnabled = false
                        layoutParams = LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.WRAP_CONTENT
                        ).apply { bottomMargin = dp(12) }
                        addView(chipRow)
                    })

                    val lookup = (library.history + library.saved).associateBy { it.id }
                    val videos = selected.videoIds.mapNotNull { lookup[it] }
                    val folderActRow = horizontalRow(bottomMarginDp = 10)
                    if (selected.videoIds.isNotEmpty()) {
                        folderActRow.addView(secondaryButton("Clear Videos") {
                            AlertDialog.Builder(this)
                                .setTitle("Clear all videos from \"${selected.name}\"?")
                                .setPositiveButton("Clear") { _, _ ->
                                    val updated = library.collections.map {
                                        if (it.id == selected.id) it.copy(videoIds = emptyList()) else it
                                    }
                                    library = library.copy(collections = updated)
                                    store.save(library)
                                    toast("All videos cleared from folder.")
                                    renderCurrentView()
                                }
                                .setNegativeButton("Cancel", null)
                                .show()
                        }.apply {
                            layoutParams = LinearLayout.LayoutParams(
                                ViewGroup.LayoutParams.WRAP_CONTENT,
                                dp(38)
                            ).apply { marginEnd = dp(8) }
                        })
                    }
                    folderActRow.addView(dangerButton("Delete Folder \"${selected.name}\"") {
                        library = library.copy(collections = library.collections.filterNot { it.id == selected.id })
                        selectedCollectionId = null
                        store.save(library)
                        toast("Folder deleted.")
                        renderCurrentView()
                    }.apply {
                        layoutParams = LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams.WRAP_CONTENT,
                            dp(38)
                        )
                    })
                    contentContainer.addView(folderActRow)

                    if (videos.isEmpty()) {
                        contentContainer.addView(mutedBody("No videos in this folder yet."))
                    } else {
                        videos.forEach { v ->
                            contentContainer.addView(createVideoCard(v, onRemove = {
                                val updated = library.collections.map { c ->
                                    if (c.id == selected.id) c.copy(videoIds = c.videoIds.filterNot { it == v.id }) else c
                                }
                                library = library.copy(collections = updated)
                                store.save(library)
                                renderCurrentView()
                            }))
                        }
                    }
                }
            }
        }
    }

    // ----------------------------- EFFICIENCY -----------------------------

    private fun renderEfficiencyView() {
        contentContainer.addView(heading("Efficiency & Native RAM"))
        contentContainer.addView(
            mutedBody("Real on-device measurements for this standalone Android APK (zero Chrome app dependency).", bottomSpaceDp = 14)
        )

        val memInfo = Debug.MemoryInfo()
        Debug.getMemoryInfo(memInfo)
        val pssMb = memInfo.totalPss / 1024.0
        val cacheKb = ThumbnailLoader.cacheBytes() / 1024.0
        val storageKb = store.storageBytes() / 1024.0

        val statsCard = cardContainer(cSurface, cHairline).apply {
            addView(sectionLabel("Live Android Footprint"))
            addView(metricRow("App Total RAM (PSS)", String.format("%.1f MB", pssMb)))
            addView(metricRow("Active WebViews", "${if (activeWebView != null) 1 else 0}"))
            addView(metricRow("Thumbnail RAM Cache", String.format("%.0f KB (2 MB max)", cacheKb)))
            addView(metricRow("Local Storage JSON", String.format("%.1f KB", storageKb)))
            addView(secondaryButton("Refresh & Trim Image Cache") {
                ThumbnailLoader.clear()
                renderCurrentView()
            }.apply {
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    dp(40)
                ).apply { topMargin = dp(10) }
            })
        }
        contentContainer.addView(statsCard)

        val s = library.settings
        val controlsCard = cardContainer(cSurface, cHairline, topMarginDp = 12).apply {
            addView(sectionLabel("Data Saver Controls"))
            addView(toggleChipButton("Data Saver Preset: ${if (s.dataSaverPreset) "ON" else "OFF"}", s.dataSaverPreset) {
                val enable = !s.dataSaverPreset
                val next = if (enable) {
                    s.copy(
                        thumbnailMode = ThumbnailMode.LOW,
                        resultCap = 10,
                        autoUnloadOnHide = true,
                        dataSaverPreset = true
                    )
                } else {
                    s.copy(thumbnailMode = ThumbnailMode.STANDARD, resultCap = 20, dataSaverPreset = false)
                }
                library = library.copy(settings = next)
                store.save(library)
                toast(if (enable) "Data Saver enabled." else "Data Saver disabled.")
                renderCurrentView()
            }.apply {
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    dp(42)
                ).apply { bottomMargin = dp(10) }
            })

            addView(mutedBody("Thumbnail quality:", bottomSpaceDp = 6))
            val thumbRow = horizontalRow(bottomMarginDp = 10)
            ThumbnailMode.entries.forEachIndexed { idx, mode ->
                thumbRow.addView(toggleChipButton(mode.label, s.thumbnailMode == mode) {
                    val next = s.copy(
                        thumbnailMode = mode,
                        dataSaverPreset = mode == ThumbnailMode.LOW && s.resultCap == 10 && s.autoUnloadOnHide
                    )
                    library = library.copy(settings = next)
                    store.save(library)
                    renderCurrentView()
                }.apply {
                    layoutParams = LinearLayout.LayoutParams(0, dp(40), 1f).apply {
                        if (idx < ThumbnailMode.entries.lastIndex) marginEnd = dp(6)
                    }
                })
            }
            addView(thumbRow)

            addView(mutedBody("Search result cap:", bottomSpaceDp = 6))
            val capRow = horizontalRow(bottomMarginDp = 10)
            listOf(10, 20, 30).forEachIndexed { idx, cap ->
                capRow.addView(toggleChipButton("$cap items", s.resultCap == cap) {
                    val next = s.copy(
                        resultCap = cap,
                        dataSaverPreset = s.thumbnailMode == ThumbnailMode.LOW && cap == 10 && s.autoUnloadOnHide
                    )
                    library = library.copy(settings = next)
                    store.save(library)
                    renderCurrentView()
                }.apply {
                    layoutParams = LinearLayout.LayoutParams(0, dp(40), 1f).apply {
                        if (idx < 2) marginEnd = dp(6)
                    }
                })
            }
            addView(capRow)

            addView(buildQualitySelectorRow(
                bottomMarginDp = 10,
                onSelected = { quality ->
                    library = library.copy(settings = library.settings.copy(preferredQuality = quality))
                    store.save(library)
                    toast(
                        if (quality == VideoQuality.AUTO) "Default resolution: Auto (up to 1080p)."
                        else "Default resolution: ${quality.label}."
                    )
                    renderCurrentView()
                }
            ))

            addView(toggleChipButton("Auto-Unload on Background: ${if (s.autoUnloadOnHide) "ON" else "OFF"}", s.autoUnloadOnHide) {
                val nextVal = !s.autoUnloadOnHide
                val next = s.copy(
                    autoUnloadOnHide = nextVal,
                    dataSaverPreset = s.thumbnailMode == ThumbnailMode.LOW && s.resultCap == 10 && nextVal
                )
                library = library.copy(settings = next)
                store.save(library)
                renderCurrentView()
            }.apply {
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    dp(42)
                )
            })
        }
        contentContainer.addView(controlsCard)

        val signedIn = hasYouTubeSessionCookies()
        val vpnCard = cardContainer(cSurface, cHairline, topMarginDp = 12).apply {
            addView(sectionLabel("VPN & Optional YouTube Sign-In"))
            addView(metricRow("Session status", if (signedIn) "Cookies active" else "Guest mode"))
            addView(
                mutedBody(
                    "If a VPN triggers \"Sign in to confirm you're not a bot\", enable Standard Embed and optionally sign in. Google sometimes restricts embedded WebView login for security — if blocked, switch VPN server or use Open in Browser on the video.",
                    bottomSpaceDp = 10
                )
            )
            addView(toggleChipButton(
                "Standard YouTube Embed (VPN): ${if (s.useStandardEmbed) "ON" else "OFF"}",
                s.useStandardEmbed
            ) {
                val next = s.copy(useStandardEmbed = !s.useStandardEmbed)
                library = library.copy(settings = next)
                store.save(library)
                toast(if (next.useStandardEmbed) "Using youtube.com embed with cookies." else "Using privacy youtube-nocookie.com embed.")
                renderCurrentView()
            }.apply {
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    dp(42)
                ).apply { bottomMargin = dp(8) }
            })
            val authRow = horizontalRow()
            authRow.addView(primaryButton("Sign In to YouTube") {
                openSignInSheet()
            }.apply {
                layoutParams = LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginEnd = dp(6) }
            })
            authRow.addView(secondaryButton("Sign Out / Clear") {
                clearSignInSession()
            }.apply {
                layoutParams = LinearLayout.LayoutParams(0, dp(40), 1f)
            })
            addView(authRow)
        }
        contentContainer.addView(vpnCard)

        val resetCard = cardContainer(cSurface, cHairline, topMarginDp = 12).apply {
            addView(sectionLabel("Reset Local Data"))
            addView(mutedBody("Clears ${library.saved.size} saved videos, ${library.history.size} history items, and folders.", bottomSpaceDp = 10))
            addView(dangerButton("Clear All Data") {
                AlertDialog.Builder(this@MainActivity)
                    .setTitle("Clear all TubeLite data?")
                    .setPositiveButton("Reset") { _, _ ->
                        destroyPlayerWebView()
                        activeVideo = null
                        queue.clear()
                        searchResults = emptyList()
                        lastQuery = ""
                        ThumbnailLoader.clear()
                        library = store.clearAll()
                        toast("All local data cleared.")
                        renderCurrentView()
                    }
                    .setNegativeButton("Cancel", null)
                    .show()
            })
        }
        contentContainer.addView(resetCard)
    }

    // ----------------------------- UI HELPERS -----------------------------

    private fun createVideoCard(video: VideoItem, onRemove: (() -> Unit)? = null): LinearLayout {
        val isSaved = library.saved.any { it.id == video.id }
        val isQueued = queue.any { it.id == video.id }
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = roundedBox(cSurface, cHairline, 10)
            setPadding(dp(12), dp(12), dp(12), dp(10))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(10) }
        }

        val top = horizontalRow()
        top.setOnClickListener { openVideo(video) }
        val thumbUrl = YouTubeClient.getListThumbnailUrl(video.id, library.settings.thumbnailMode)
        if (thumbUrl != null) {
            val img = ImageView(this).apply {
                scaleType = ImageView.ScaleType.CENTER_CROP
                background = roundedBox(cElevated, cHairline, 6)
                clipToOutline = true
                layoutParams = LinearLayout.LayoutParams(dp(104), dp(58)).apply {
                    marginEnd = dp(10)
                }
            }
            ThumbnailLoader.loadInto(img, thumbUrl)
            top.addView(img)
        }

        val textCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        textCol.addView(TextView(this).apply {
            text = video.title
            setTextColor(cTextPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
        })
        val meta = listOfNotNull(
            video.channel.ifEmpty { null },
            video.duration.ifEmpty { null },
            video.views.ifEmpty { null }
        ).joinToString(" · ")
        textCol.addView(TextView(this).apply {
            text = meta
            setTextColor(cTextMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPadding(0, dp(4), 0, 0)
        })
        top.addView(textCol)
        card.addView(top)

        val actions = horizontalRow(topMarginDp = 8)
        actions.addView(TextView(this).apply {
            text = "▶ Open"
            setTextColor(cAccent)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            setPadding(dp(2), dp(6), dp(12), dp(6))
            setOnClickListener { openVideo(video) }
        })
        actions.addView(TextView(this).apply {
            text = if (isSaved) "Saved" else "Save"
            setTextColor(if (isSaved) cAccent else cTextMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setPadding(dp(10), dp(6), dp(10), dp(6))
            setOnClickListener { toggleSave(video) }
        })
        actions.addView(TextView(this).apply {
            text = if (isQueued) "Queued" else "Queue"
            setTextColor(if (isQueued) cAccent else cTextMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setPadding(dp(10), dp(6), dp(10), dp(6))
            setOnClickListener { toggleQueue(video) }
        })
        if (onRemove != null) {
            actions.addView(TextView(this).apply {
                text = "Remove"
                setTextColor(cDangerText)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setPadding(dp(10), dp(6), dp(4), dp(6))
                setOnClickListener { onRemove() }
            })
        }
        card.addView(actions)
        return card
    }

    private fun toggleSave(video: VideoItem) {
        val exists = library.saved.any { it.id == video.id }
        val next = if (exists) {
            library.saved.filterNot { it.id == video.id }
        } else {
            listOf(video.copy(addedAt = System.currentTimeMillis())) + library.saved
        }
        library = library.copy(saved = next)
        store.save(library)
        toast(if (exists) "Removed from Saved." else "Saved to Library.")
        renderCurrentView()
    }

    private fun toggleQueue(video: VideoItem) {
        val exists = queue.any { it.id == video.id }
        if (exists) {
            queue.removeAll { it.id == video.id }
            toast("Removed from Queue.")
        } else {
            queue.add(video)
            toast("Added to Queue.")
        }
        renderCurrentView()
    }

    private fun showFolderDialog(video: VideoItem) {
        val names = library.collections.map { it.name }.toTypedArray()
        if (names.isEmpty()) {
            val input = EditText(this).apply { hint = "Folder name (e.g. Study)" }
            AlertDialog.Builder(this)
                .setTitle("Create folder")
                .setView(input)
                .setPositiveButton("Create") { _, _ ->
                    val name = input.text.toString().trim()
                    if (name.isNotEmpty()) {
                        addToNewFolder(name, video)
                    }
                }
                .setNegativeButton("Cancel", null)
                .show()
            return
        }
        AlertDialog.Builder(this)
            .setTitle("Add to folder")
            .setItems(names) { _, which ->
                val col = library.collections[which]
                val updated = library.collections.map { c ->
                    if (c.id == col.id && !c.videoIds.contains(video.id)) {
                        c.copy(videoIds = listOf(video.id) + c.videoIds)
                    } else c
                }
                val saved = if (library.saved.any { it.id == video.id }) library.saved
                else listOf(video.copy(addedAt = System.currentTimeMillis())) + library.saved
                library = library.copy(saved = saved, collections = updated)
                store.save(library)
                toast("Added to \"${col.name}\".")
            }
            .setNeutralButton("New Folder") { _, _ ->
                val input = EditText(this).apply { hint = "Folder name" }
                AlertDialog.Builder(this)
                    .setTitle("Create folder")
                    .setView(input)
                    .setPositiveButton("Create") { _, _ ->
                        val name = input.text.toString().trim()
                        if (name.isNotEmpty()) addToNewFolder(name, video)
                    }
                    .setNegativeButton("Cancel", null)
                    .show()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun addToNewFolder(name: String, video: VideoItem) {
        val col = CollectionFolder("col_${System.currentTimeMillis()}", name, listOf(video.id))
        val saved = if (library.saved.any { it.id == video.id }) library.saved
        else listOf(video.copy(addedAt = System.currentTimeMillis())) + library.saved
        library = library.copy(saved = saved, collections = listOf(col) + library.collections)
        store.save(library)
        toast("Added to \"$name\".")
    }

    private fun heading(text: String) = TextView(this).apply {
        this.text = text
        setTextColor(cTextPrimary)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
        typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
        setPadding(0, 0, 0, dp(4))
    }

    private fun sectionLabel(text: String) = TextView(this).apply {
        this.text = text
        setTextColor(cTextPrimary)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
        typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
        setPadding(0, dp(4), 0, dp(8))
    }

    private fun mutedBody(text: String, topSpaceDp: Int = 0, bottomSpaceDp: Int = 0) = TextView(this).apply {
        this.text = text
        setTextColor(cTextMuted)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
        setPadding(0, dp(topSpaceDp), 0, dp(bottomSpaceDp))
    }

    private fun metricRow(label: String, value: String) = horizontalRow(bottomMarginDp = 6).apply {
        addView(TextView(this@MainActivity).apply {
            text = label
            setTextColor(cTextMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        addView(TextView(this@MainActivity).apply {
            text = value
            setTextColor(cTextPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.MONOSPACE
        })
    }

    private fun infoCard(title: String, body: String) = cardContainer(cSurface, cHairline, topMarginDp = 12).apply {
        addView(TextView(this@MainActivity).apply {
            text = title
            setTextColor(cTextPrimary)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
        })
        addView(TextView(this@MainActivity).apply {
            text = body
            setTextColor(cTextMuted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            setPadding(0, dp(4), 0, 0)
        })
    }

    private fun cardContainer(fill: Int, stroke: Int, topMarginDp: Int = 0) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        background = roundedBox(fill, stroke, 12)
        setPadding(dp(14), dp(14), dp(14), dp(14))
        layoutParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(topMarginDp) }
    }

    private fun primaryButton(label: String, onClick: () -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        setTextColor(cTextPrimary)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
        typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
        background = roundedBox(cAccent, cAccent, 10)
        setPadding(dp(14), 0, dp(14), 0)
        minHeight = dp(42)
        setOnClickListener { onClick() }
    }

    private fun secondaryButton(label: String, onClick: () -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        setTextColor(cTextPrimary)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
        background = roundedBox(cElevated, cHairline, 10)
        setPadding(dp(12), 0, dp(12), 0)
        minHeight = dp(40)
        setOnClickListener { onClick() }
    }

    private fun dangerButton(label: String, onClick: () -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        setTextColor(cDangerText)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
        background = roundedBox(cDangerBg, cDangerBorder, 10)
        setPadding(dp(12), 0, dp(12), 0)
        minHeight = dp(40)
        setOnClickListener { onClick() }
    }

    private fun toggleChipButton(label: String, active: Boolean, onClick: () -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        setTextColor(if (active) cTextPrimary else cTextMuted)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        background = roundedBox(if (active) cHairline else cSurface, if (active) cAccent else cHairline, 10)
        setPadding(dp(10), 0, dp(10), 0)
        minHeight = dp(40)
        setOnClickListener { onClick() }
    }

    private fun horizontalRow(topMarginDp: Int = 0, bottomMarginDp: Int = 0) = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        layoutParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply {
            topMargin = dp(topMarginDp)
            bottomMargin = dp(bottomMarginDp)
        }
    }

    private fun hairline() = View(this).apply {
        setBackgroundColor(cHairline)
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 1)
    }

    private fun roundedBox(fillColor: Int, strokeColor: Int, radiusDp: Int) = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        setColor(fillColor)
        setStroke(1, strokeColor)
        cornerRadius = dp(radiusDp).toFloat()
    }

    private fun readClipboardText(): String? {
        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val clip = cm.primaryClip ?: return null
        if (clip.itemCount == 0) return null
        return clip.getItemAt(0).coerceToText(this)?.toString()
    }

    private fun hideKeyboard(view: View) {
        val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        imm.hideSoftInputFromWindow(view.windowToken, 0)
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()

    private fun toast(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
    }
}
