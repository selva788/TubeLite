package com.tubelite.app

import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.net.URLEncoder

/**
 * Pure on-device YouTube client using only java.net.HttpURLConnection + org.json.
 * Zero external server required and zero Chrome dependency.
 */
object YouTubeClient {
    private val ID_REGEX = Regex("^[a-zA-Z0-9_-]{11}$")
    private val PLAYLIST_ID_REGEX = Regex("^[a-zA-Z0-9_-]{10,64}$")
    private val URL_IN_TEXT_REGEX = Regex("https?://\\S+")
    private const val TIMEOUT_MS = 10000

    private const val MOBILE_UA =
        "Mozilla/5.0 (Linux; Android 11; POCO M2 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Mobile Safari/537.36"
    private const val DESKTOP_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

    fun formatSeconds(totalSec: Int): String {
        val safe = totalSec.coerceAtLeast(0)
        val hours = safe / 3600
        val mins = (safe % 3600) / 60
        val secs = safe % 60
        return if (hours > 0) {
            String.format("%d:%02d:%02d", hours, mins, secs)
        } else {
            String.format("%d:%02d", mins, secs)
        }
    }

    fun parsePlaylistId(rawInput: String): String? {
        val trimmed = rawInput.trim()
        if (trimmed.isEmpty()) return null
        val candidateRaw = URL_IN_TEXT_REGEX.find(trimmed)?.value ?: trimmed
        val candidate = if (
            !candidateRaw.startsWith("http://", ignoreCase = true) &&
            !candidateRaw.startsWith("https://", ignoreCase = true) &&
            candidateRaw.contains("youtube.com", ignoreCase = true)
        ) {
            "https://$candidateRaw"
        } else {
            candidateRaw
        }
        return try {
            val uri = URI(candidate)
            val host = (uri.host ?: return null)
                .lowercase()
                .removePrefix("www.")
                .removePrefix("m.")
            if (host != "youtube.com" && host != "music.youtube.com" && host != "youtube-nocookie.com") {
                return null
            }
            val query = uri.rawQuery.orEmpty()
            for (pair in query.split("&")) {
                val idx = pair.indexOf('=')
                if (idx > 0 && pair.substring(0, idx) == "list") {
                    val listId = pair.substring(idx + 1)
                    if (PLAYLIST_ID_REGEX.matches(listId)) return listId
                }
            }
            null
        } catch (_: Exception) {
            null
        }
    }

    fun parseVideoId(rawInput: String): String? {
        val trimmed = rawInput.trim()
        if (trimmed.isEmpty()) return null
        if (ID_REGEX.matches(trimmed)) return trimmed

        val candidateRaw = URL_IN_TEXT_REGEX.find(trimmed)?.value ?: trimmed
        val candidate = if (
            !candidateRaw.startsWith("http://", ignoreCase = true) &&
            !candidateRaw.startsWith("https://", ignoreCase = true) &&
            (candidateRaw.contains("youtube.com", ignoreCase = true) ||
                candidateRaw.contains("youtu.be", ignoreCase = true))
        ) {
            "https://$candidateRaw"
        } else {
            candidateRaw
        }

        return try {
            val uri = URI(candidate)
            val host = (uri.host ?: return null)
                .lowercase()
                .removePrefix("www.")
                .removePrefix("m.")

            if (host == "youtu.be") {
                val seg = uri.path?.split("/")?.firstOrNull { it.isNotEmpty() }.orEmpty()
                return seg.takeIf { ID_REGEX.matches(it) }
            }

            if (host == "youtube.com" || host == "youtube-nocookie.com" || host == "music.youtube.com") {
                val query = uri.rawQuery.orEmpty()
                for (pair in query.split("&")) {
                    val idx = pair.indexOf('=')
                    if (idx > 0 && pair.substring(0, idx) == "v") {
                        val v = pair.substring(idx + 1)
                        if (ID_REGEX.matches(v)) return v
                    }
                }
                val parts = uri.path?.split("/")?.filter { it.isNotEmpty() } ?: emptyList()
                val markerIdx = parts.indexOfFirst { it in setOf("shorts", "embed", "live", "v") }
                if (markerIdx != -1 && markerIdx + 1 < parts.size) {
                    val candidateId = parts[markerIdx + 1]
                    if (ID_REGEX.matches(candidateId)) return candidateId
                }
            }
            null
        } catch (_: Exception) {
            null
        }
    }

    fun getListThumbnailUrl(videoId: String, mode: ThumbnailMode): String? = when (mode) {
        ThumbnailMode.OFF -> null
        ThumbnailMode.LOW -> "https://i.ytimg.com/vi/$videoId/default.jpg"
        ThumbnailMode.STANDARD -> "https://i.ytimg.com/vi/$videoId/mqdefault.jpg"
    }

    fun getFacadePosterUrl(videoId: String, mode: ThumbnailMode): String? = when (mode) {
        ThumbnailMode.OFF -> null
        ThumbnailMode.LOW -> "https://i.ytimg.com/vi/$videoId/mqdefault.jpg"
        ThumbnailMode.STANDARD -> "https://i.ytimg.com/vi/$videoId/hqdefault.jpg"
    }

    fun fetchVideoMetadata(videoId: String): VideoItem {
        val watchUrl = URLEncoder.encode("https://www.youtube.com/watch?v=$videoId", "UTF-8")
        val endpoint = "https://www.youtube.com/oembed?url=$watchUrl&format=json"
        return try {
            val body = httpGet(endpoint)
            val json = JSONObject(body)
            VideoItem(
                id = videoId,
                title = json.optString("title", "YouTube Video").trim().ifEmpty { "YouTube Video" },
                channel = json.optString("author_name", "YouTube").trim().ifEmpty { "YouTube" },
                thumbnailUrl = json.optString(
                    "thumbnail_url",
                    "https://i.ytimg.com/vi/$videoId/mqdefault.jpg"
                )
            )
        } catch (_: Exception) {
            VideoItem(
                id = videoId,
                title = "YouTube Video ($videoId)",
                channel = "Direct link"
            )
        }
    }

    fun searchVideos(query: String, limit: Int): List<VideoItem> {
        val safeLimit = limit.coerceIn(1, 30)
        val encoded = URLEncoder.encode(query.trim().take(120), "UTF-8")
        val url = "https://www.youtube.com/results?search_query=$encoded&sp=EgIQAQ%3D%3D"

        // Try mobile HTML first (~520 KB, ~2.5x lighter than desktop) and decode hex-escaped ytInitialData.
        var lastError: Exception? = null
        for (ua in listOf(MOBILE_UA, DESKTOP_UA)) {
            try {
                val html = httpGet(
                    url,
                    headers = mapOf(
                        "User-Agent" to ua,
                        "Accept-Language" to "en-US,en;q=0.9",
                        "Cookie" to "CONSENT=YES+1"
                    )
                )
                val initialJson = extractInitialDataJson(html)
                    ?: throw IllegalStateException("Could not parse YouTube search results.")
                val root = JSONObject(initialJson)
                val out = ArrayList<VideoItem>(safeLimit)
                val seen = HashSet<String>()
                collectVideoRenderers(root, out, seen, safeLimit)
                if (out.isNotEmpty()) return out
            } catch (e: Exception) {
                lastError = e
            }
        }
        throw lastError ?: IllegalStateException("No videos found.")
    }

    private fun httpGet(urlStr: String, headers: Map<String, String> = emptyMap()): String {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = TIMEOUT_MS
            readTimeout = TIMEOUT_MS
            instanceFollowRedirects = true
            setRequestProperty("Accept", "text/html,application/xhtml+xml,application/json,*/*;q=0.8")
            for ((k, v) in headers) setRequestProperty(k, v)
        }
        try {
            val code = conn.responseCode
            if (code !in 200..299) {
                throw IllegalStateException("Upstream returned HTTP $code")
            }
            BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { reader ->
                val sb = StringBuilder(32768)
                val buf = CharArray(8192)
                while (true) {
                    val read = reader.read(buf)
                    if (read == -1) break
                    sb.append(buf, 0, read)
                }
                return sb.toString()
            }
        } finally {
            conn.disconnect()
        }
    }

    private fun decodeJsStringLiteral(html: String, quoteStartIndex: Int, quoteChar: Char): String {
        val sb = StringBuilder(65536)
        var i = quoteStartIndex + 1
        val n = html.length
        while (i < n) {
            val ch = html[i]
            if (ch == '\\') {
                if (i + 1 >= n) break
                val next = html[i + 1]
                when {
                    next == 'x' && i + 3 < n -> {
                        val hex = html.substring(i + 2, i + 4).toIntOrNull(16)
                        if (hex != null) {
                            sb.append(hex.toChar())
                            i += 4
                        } else {
                            sb.append('\\').append(next)
                            i += 2
                        }
                    }
                    next == 'u' && i + 5 < n -> {
                        val hex = html.substring(i + 2, i + 6).toIntOrNull(16)
                        if (hex != null) {
                            sb.append(hex.toChar())
                            i += 6
                        } else {
                            sb.append('\\').append(next)
                            i += 2
                        }
                    }
                    next == '\'' || next == '"' || next == '\\' -> {
                        sb.append(next)
                        i += 2
                    }
                    else -> {
                        // Preserve JSON escapes like \n, \r, \t, \/ verbatim inside JSON strings.
                        sb.append('\\').append(next)
                        i += 2
                    }
                }
            } else if (ch == quoteChar) {
                break
            } else {
                sb.append(ch)
                i++
            }
        }
        return sb.toString()
    }

    private fun extractInitialDataJson(html: String): String? {
        val markers = listOf("var ytInitialData = ", "window[\"ytInitialData\"] = ", "ytInitialData = ")
        for (marker in markers) {
            var searchFrom = 0
            while (true) {
                val idx = html.indexOf(marker, searchFrom)
                if (idx == -1) break
                var p = idx + marker.length
                while (p < html.length && html[p].isWhitespace()) p++
                if (p >= html.length) break

                val first = html[p]
                // Mobile YouTube emits ytInitialData as a hex-escaped single/double-quoted JS string literal.
                if (first == '\'' || first == '"') {
                    val decoded = decodeJsStringLiteral(html, p, first).trim()
                    if (decoded.startsWith('{') && decoded.endsWith('}')) {
                        return decoded
                    }
                } else if (first == '{') {
                    var depth = 0
                    var inString = false
                    var escaped = false
                    for (i in p until html.length) {
                        val ch = html[i]
                        if (inString) {
                            if (escaped) {
                                escaped = false
                            } else if (ch == '\\') {
                                escaped = true
                            } else if (ch == '"') {
                                inString = false
                            }
                            continue
                        }
                        when (ch) {
                            '"' -> inString = true
                            '{' -> depth++
                            '}' -> {
                                depth--
                                if (depth == 0) return html.substring(p, i + 1)
                            }
                        }
                    }
                }
                searchFrom = p + 1
            }
        }
        return null
    }

    private fun extractText(node: Any?): String {
        val obj = node as? JSONObject ?: return ""
        val simple = obj.optString("simpleText", "")
        if (simple.isNotEmpty()) return simple
        val runs = obj.optJSONArray("runs") ?: return ""
        val sb = StringBuilder()
        for (i in 0 until runs.length()) {
            val run = runs.optJSONObject(i) ?: continue
            sb.append(run.optString("text", ""))
        }
        return sb.toString()
    }

    private fun collectVideoRenderers(
        node: Any?,
        out: MutableList<VideoItem>,
        seen: MutableSet<String>,
        limit: Int
    ) {
        if (node == null || out.size >= limit) return
        if (node is JSONArray) {
            for (i in 0 until node.length()) {
                collectVideoRenderers(node.opt(i), out, seen, limit)
                if (out.size >= limit) return
            }
            return
        }
        if (node !is JSONObject) return

        // Skip Shorts shelves, reels, and ads so the lite feed stays clean.
        if (node.has("reelShelfRenderer") ||
            node.has("adSlotRenderer") ||
            node.has("promotedSparklesWebRenderer")
        ) {
            return
        }

        // Desktop uses videoRenderer; mobile HTML uses videoWithContextRenderer.
        val vr = node.optJSONObject("videoRenderer") ?: node.optJSONObject("videoWithContextRenderer")
        if (vr != null) {
            val id = vr.optString("videoId", "")
            if (id.isNotEmpty() && ID_REGEX.matches(id) && seen.add(id)) {
                val title = extractText(vr.opt("title") ?: vr.opt("headline")).trim()
                val channel = extractText(
                    vr.opt("ownerText") ?: vr.opt("longBylineText") ?: vr.opt("shortBylineText")
                ).trim().ifEmpty { "YouTube" }
                val duration = extractText(vr.opt("lengthText")).trim()
                val views = extractText(
                    vr.opt("shortViewCountText") ?: vr.opt("viewCountText")
                ).trim()
                if (title.isNotEmpty()) {
                    out.add(
                        VideoItem(
                            id = id,
                            title = title,
                            channel = channel,
                            duration = duration,
                            views = views,
                            thumbnailUrl = "https://i.ytimg.com/vi/$id/mqdefault.jpg"
                        )
                    )
                }
            }
            return
        }

        val keys = node.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            val value = node.opt(key)
            if (value is JSONObject || value is JSONArray) {
                collectVideoRenderers(value, out, seen, limit)
                if (out.size >= limit) return
            }
        }
    }

    fun fetchPlaylistVideos(playlistId: String, limit: Int): Pair<String, List<VideoItem>> {
        val safeLimit = limit.coerceIn(1, 30)
        val url = "https://www.youtube.com/playlist?list=${URLEncoder.encode(playlistId, "UTF-8")}"
        var lastError: Exception? = null
        for (ua in listOf(MOBILE_UA, DESKTOP_UA)) {
            try {
                val html = httpGet(
                    url,
                    headers = mapOf(
                        "User-Agent" to ua,
                        "Accept-Language" to "en-US,en;q=0.9",
                        "Cookie" to "CONSENT=YES+1"
                    )
                )
                val initialJson = extractInitialDataJson(html)
                    ?: throw IllegalStateException("Could not parse YouTube playlist.")
                val root = JSONObject(initialJson)
                val title = root.optJSONObject("metadata")
                    ?.optJSONObject("playlistMetadataRenderer")
                    ?.optString("title", "")
                    ?.trim()
                    .orEmpty()
                    .ifEmpty { "Imported Playlist" }
                val out = ArrayList<VideoItem>(safeLimit)
                val seen = HashSet<String>()
                collectPlaylistRenderers(root, out, seen, safeLimit)
                if (out.isNotEmpty()) return title to out
            } catch (e: Exception) {
                lastError = e
            }
        }
        throw lastError ?: IllegalStateException("Playlist appears empty or private.")
    }

    private fun collectPlaylistRenderers(
        node: Any?,
        out: MutableList<VideoItem>,
        seen: MutableSet<String>,
        limit: Int
    ) {
        if (node == null || out.size >= limit) return
        if (node is JSONArray) {
            for (i in 0 until node.length()) {
                collectPlaylistRenderers(node.opt(i), out, seen, limit)
                if (out.size >= limit) return
            }
            return
        }
        if (node !is JSONObject) return

        val pvr = node.optJSONObject("playlistVideoRenderer")
            ?: node.optJSONObject("playlistPanelVideoRenderer")
            ?: node.optJSONObject("videoWithContextRenderer")
        if (pvr != null) {
            val id = pvr.optString("videoId", "")
            if (id.isNotEmpty() && ID_REGEX.matches(id) && seen.add(id)) {
                val title = extractText(pvr.opt("title") ?: pvr.opt("headline")).trim()
                val channel = extractText(
                    pvr.opt("shortBylineText") ?: pvr.opt("longBylineText") ?: pvr.opt("ownerText")
                ).trim().ifEmpty { "YouTube" }
                val duration = extractText(pvr.opt("lengthText")).trim()
                if (title.isNotEmpty()) {
                    out.add(
                        VideoItem(
                            id = id,
                            title = title,
                            channel = channel,
                            duration = duration,
                            views = "",
                            thumbnailUrl = "https://i.ytimg.com/vi/$id/mqdefault.jpg"
                        )
                    )
                }
            }
            return
        }

        val keys = node.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            val value = node.opt(key)
            if (value is JSONObject || value is JSONArray) {
                collectPlaylistRenderers(value, out, seen, limit)
                if (out.size >= limit) return
            }
        }
    }
}
