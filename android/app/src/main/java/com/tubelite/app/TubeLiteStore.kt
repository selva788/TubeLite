package com.tubelite.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * Lightweight local JSON persistence using SharedPreferences.
 * Schema matches the TubeLite Web app so Export/Import backups are 100% compatible.
 */
class TubeLiteStore(context: Context) {
    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun load(): StoredLibrary {
        val raw = prefs.getString(KEY_STORE, null) ?: return StoredLibrary()
        return parseLibraryJson(raw) ?: StoredLibrary()
    }

    fun save(library: StoredLibrary) {
        val json = serializeLibrary(library)
        prefs.edit().putString(KEY_STORE, json).apply()
    }

    fun exportJson(library: StoredLibrary): String = serializeLibrary(library)

    fun importJson(raw: String): StoredLibrary? = parseLibraryJson(raw)

    fun storageBytes(): Long {
        val raw = prefs.getString(KEY_STORE, null) ?: return 0L
        return raw.toByteArray(Charsets.UTF_8).size.toLong()
    }

    fun clearAll(): StoredLibrary {
        prefs.edit().remove(KEY_STORE).apply()
        return StoredLibrary()
    }

    private fun serializeLibrary(lib: StoredLibrary): String {
        val root = JSONObject()
        root.put("saved", JSONArray().apply {
            lib.saved.forEach { put(videoToJson(it)) }
        })
        root.put("history", JSONArray().apply {
            lib.history.take(MAX_HISTORY).forEach { put(videoToJson(it)) }
        })
        root.put("collections", JSONArray().apply {
            lib.collections.forEach { col ->
                put(JSONObject().apply {
                    put("id", col.id)
                    put("name", col.name)
                    put("videoIds", JSONArray(col.videoIds))
                    put("createdAt", col.createdAt)
                })
            }
        })
        root.put("settings", JSONObject().apply {
            put("thumbnailMode", lib.settings.thumbnailMode.key)
            put("resultCap", lib.settings.resultCap)
            put("autoUnloadOnHide", lib.settings.autoUnloadOnHide)
            put("dataSaverPreset", lib.settings.dataSaverPreset)
            put("useStandardEmbed", lib.settings.useStandardEmbed)
            put("preferredQuality", lib.settings.preferredQuality.key)
        })
        root.put("recentQueries", JSONArray(lib.recentQueries.take(MAX_QUERIES)))
        return root.toString()
    }

    private fun parseLibraryJson(raw: String): StoredLibrary? {
        return try {
            val root = JSONObject(raw)
            val saved = parseVideos(root.optJSONArray("saved"))
            val history = parseVideos(root.optJSONArray("history")).take(MAX_HISTORY)
            val collections = ArrayList<CollectionFolder>()
            val colArr = root.optJSONArray("collections")
            if (colArr != null) {
                for (i in 0 until colArr.length()) {
                    val obj = colArr.optJSONObject(i) ?: continue
                    val id = obj.optString("id", "")
                    val name = obj.optString("name", "")
                    if (id.isEmpty() || name.isEmpty()) continue
                    val ids = ArrayList<String>()
                    val idArr = obj.optJSONArray("videoIds")
                    if (idArr != null) {
                        for (j in 0 until idArr.length()) {
                            val vid = idArr.optString(j, "")
                            if (vid.length == 11) ids.add(vid)
                        }
                    }
                    collections.add(
                        CollectionFolder(
                            id = id,
                            name = name,
                            videoIds = ids,
                            createdAt = obj.optLong("createdAt", System.currentTimeMillis())
                        )
                    )
                }
            }
            val sObj = root.optJSONObject("settings")
            val capRaw = sObj?.optInt("resultCap", 10) ?: 10
            val settings = EfficiencySettings(
                thumbnailMode = ThumbnailMode.fromKey(sObj?.optString("thumbnailMode")),
                resultCap = if (capRaw == 10 || capRaw == 20 || capRaw == 30) capRaw else 10,
                autoUnloadOnHide = sObj?.optBoolean("autoUnloadOnHide", true) ?: true,
                dataSaverPreset = sObj?.optBoolean("dataSaverPreset", true) ?: true,
                useStandardEmbed = sObj?.optBoolean("useStandardEmbed", false) ?: false,
                preferredQuality = VideoQuality.fromKey(sObj?.optString("preferredQuality"))
            )
            val queries = ArrayList<String>()
            val qArr = root.optJSONArray("recentQueries")
            if (qArr != null) {
                for (i in 0 until qArr.length().coerceAtMost(MAX_QUERIES)) {
                    val q = qArr.optString(i, "").trim()
                    if (q.isNotEmpty()) queries.add(q)
                }
            }
            StoredLibrary(saved, history, collections, settings, queries)
        } catch (_: Exception) {
            null
        }
    }

    private fun videoToJson(v: VideoItem): JSONObject = JSONObject().apply {
        put("id", v.id)
        put("title", v.title)
        put("channel", v.channel)
        put("duration", v.duration)
        put("views", v.views)
        put("thumbnailUrl", v.thumbnailUrl)
        if (v.addedAt > 0L) put("addedAt", v.addedAt)
        if (v.resumeSeconds > 0) put("resumeSeconds", v.resumeSeconds)
    }

    private fun parseVideos(arr: JSONArray?): List<VideoItem> {
        if (arr == null) return emptyList()
        val out = ArrayList<VideoItem>()
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            val id = obj.optString("id", "")
            val title = obj.optString("title", "")
            if (id.length != 11 || title.isEmpty()) continue
            out.add(
                VideoItem(
                    id = id,
                    title = title,
                    channel = obj.optString("channel", "YouTube"),
                    duration = obj.optString("duration", ""),
                    views = obj.optString("views", ""),
                    thumbnailUrl = obj.optString(
                        "thumbnailUrl",
                        "https://i.ytimg.com/vi/$id/mqdefault.jpg"
                    ),
                    addedAt = obj.optLong("addedAt", 0L),
                    resumeSeconds = obj.optInt("resumeSeconds", 0).coerceAtLeast(0)
                )
            )
        }
        return out
    }

    companion object {
        private const val PREFS_NAME = "tubelite_prefs"
        private const val KEY_STORE = "tubelite_store_v1"
        const val MAX_HISTORY = 60
        const val MAX_QUERIES = 8
    }
}
