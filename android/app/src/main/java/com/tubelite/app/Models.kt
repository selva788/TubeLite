package com.tubelite.app

enum class ThumbnailMode(val key: String, val label: String) {
    STANDARD("standard", "Std 360p"),
    LOW("low", "Low 120p"),
    OFF("off", "Off");

    companion object {
        fun fromKey(key: String?): ThumbnailMode = when (key) {
            "standard" -> STANDARD
            "off" -> OFF
            else -> LOW
        }
    }
}

data class VideoItem(
    val id: String,
    val title: String,
    val channel: String,
    val duration: String = "",
    val views: String = "",
    val thumbnailUrl: String = "https://i.ytimg.com/vi/$id/mqdefault.jpg",
    val addedAt: Long = 0L,
    val resumeSeconds: Int = 0
)

data class CollectionFolder(
    val id: String,
    val name: String,
    val videoIds: List<String>,
    val createdAt: Long = System.currentTimeMillis()
)

data class EfficiencySettings(
    val thumbnailMode: ThumbnailMode = ThumbnailMode.LOW,
    val resultCap: Int = 10,
    val autoUnloadOnHide: Boolean = true,
    val dataSaverPreset: Boolean = true,
    val useStandardEmbed: Boolean = false
)

data class StoredLibrary(
    val saved: List<VideoItem> = emptyList(),
    val history: List<VideoItem> = emptyList(),
    val collections: List<CollectionFolder> = emptyList(),
    val settings: EfficiencySettings = EfficiencySettings(),
    val recentQueries: List<String> = emptyList()
)
