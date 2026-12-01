package com.beatsnetcher.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.ContentUris
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null

    private val audioPermission: String
        get() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Manifest.permission.READ_MEDIA_AUDIO
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }

    private val requestPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            runOnUiThread {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('beatsnetcher-native-permission', { detail: { granted: $granted } }));",
                    null
                )
            }
        }

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = filePathCallback ?: return@registerForActivityResult
            filePathCallback = null
            val uris = if (result.resultCode == RESULT_OK && result.data != null) {
                val data = result.data!!
                val clip = data.clipData
                if (clip != null) {
                    Array(clip.itemCount) { i -> clip.getItemAt(i).uri }
                } else {
                    data.data?.let { arrayOf(it) } ?: emptyArray()
                }
            } else {
                emptyArray()
            }
            callback.onReceiveValue(uris)
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this)
        setContentView(webView)

        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain("appassets.androidplatform.net")
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = true
            allowContentAccess = true
            cacheMode = WebSettings.LOAD_DEFAULT
        }

        webView.addJavascriptInterface(NativeAudioBridge(), "BeatSnetcherAndroid")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest
            ): WebResourceResponse? {
                val url = request.url
                val path = url.path ?: ""

                if (url.host == "appassets.androidplatform.net") {
                    if (path.startsWith("/local-media/")) {
                        val idStr = path.removePrefix("/local-media/")
                        return serveMediaAudio(idStr, request)
                    }
                    if (path.startsWith("/local-artwork/")) {
                        val idStr = path.removePrefix("/local-artwork/")
                        return serveMediaArtwork(idStr)
                    }
                }

                val assetRes = assetLoader.shouldInterceptRequest(url)
                if (assetRes != null) return assetRes

                // SPA fallback for client routes
                if (url.host == "appassets.androidplatform.net" && !path.contains(".")) {
                    return assetLoader.shouldInterceptRequest(
                        Uri.parse("https://appassets.androidplatform.net/index.html")
                    )
                }
                return null
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback
                val intent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                    type = "audio/*"
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }
                fileChooserLauncher.launch(intent)
                return true
            }
        }

        webView.loadUrl("https://appassets.androidplatform.net/index.html")
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                audioPermission
            ) == PackageManager.PERMISSION_GRANTED
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('beatsnetcher-native-permission', { detail: { granted: $granted } }));",
                null
            )
        }
    }

    private fun serveMediaAudio(idStr: String, request: WebResourceRequest): WebResourceResponse? {
        val mediaId = idStr.toLongOrNull() ?: return null
        val contentUri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, mediaId)
        return try {
            val mime = contentResolver.getType(contentUri) ?: "audio/mpeg"
            val afd = contentResolver.openAssetFileDescriptor(contentUri, "r") ?: return null
            val totalLength = afd.length
            val rangeHeader = request.requestHeaders["Range"] ?: request.requestHeaders["range"]

            if (totalLength > 0 && rangeHeader != null && rangeHeader.startsWith("bytes=")) {
                val spec = rangeHeader.removePrefix("bytes=").split(",")[0].trim()
                val parts = spec.split("-")
                val start = parts.getOrNull(0)?.toLongOrNull() ?: 0L
                val requestedEnd = parts.getOrNull(1)?.toLongOrNull()
                val end = (requestedEnd ?: (totalLength - 1)).coerceAtMost(totalLength - 1)
                if (start in 0..end) {
                    val rawStream = afd.createInputStream()
                    var remainingToSkip = start
                    while (remainingToSkip > 0) {
                        val skipped = rawStream.skip(remainingToSkip)
                        if (skipped <= 0) break
                        remainingToSkip -= skipped
                    }
                    val contentLength = (end - start) + 1
                    val boundedStream = object : java.io.FilterInputStream(rawStream) {
                        private var left = contentLength
                        override fun read(): Int {
                            if (left <= 0) return -1
                            val b = super.read()
                            if (b >= 0) left--
                            return b
                        }

                        override fun read(b: ByteArray, off: Int, len: Int): Int {
                            if (left <= 0) return -1
                            val toRead = minOf(len.toLong(), left).toInt()
                            val n = super.read(b, off, toRead)
                            if (n > 0) left -= n
                            return n
                        }

                        override fun close() {
                            try {
                                super.close()
                            } finally {
                                afd.close()
                            }
                        }
                    }
                    val headers = mapOf(
                        "Accept-Ranges" to "bytes",
                        "Content-Range" to "bytes $start-$end/$totalLength",
                        "Content-Length" to contentLength.toString(),
                        "Access-Control-Allow-Origin" to "*"
                    )
                    return WebResourceResponse(mime, null, 206, "Partial Content", headers, boundedStream)
                }
            }

            val rawStream = afd.createInputStream()
            val wrappedStream = object : java.io.FilterInputStream(rawStream) {
                override fun close() {
                    try {
                        super.close()
                    } finally {
                        afd.close()
                    }
                }
            }
            val headers = mutableMapOf(
                "Accept-Ranges" to "bytes",
                "Access-Control-Allow-Origin" to "*"
            )
            if (totalLength > 0) {
                headers["Content-Length"] = totalLength.toString()
            }
            WebResourceResponse(mime, null, 200, "OK", headers, wrappedStream)
        } catch (_: Exception) {
            null
        }
    }

    private fun serveMediaArtwork(idStr: String): WebResourceResponse? {
        val mediaId = idStr.toLongOrNull() ?: return null
        val contentUri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, mediaId)
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(this, contentUri)
            val pic = retriever.embeddedPicture ?: return null
            val mime = if (pic.size >= 4 && pic[0] == 0x89.toByte() && pic[1] == 0x50.toByte()) {
                "image/png"
            } else {
                "image/jpeg"
            }
            val headers = mapOf("Access-Control-Allow-Origin" to "*")
            WebResourceResponse(mime, null, 200, "OK", headers, ByteArrayInputStream(pic))
        } catch (_: Exception) {
            null
        } finally {
            try {
                retriever.release()
            } catch (_: Exception) {
            }
        }
    }

    inner class NativeAudioBridge {
        @JavascriptInterface
        fun hasAudioPermission(): Boolean {
            return ContextCompat.checkSelfPermission(
                this@MainActivity,
                audioPermission
            ) == PackageManager.PERMISSION_GRANTED
        }

        @JavascriptInterface
        fun requestAudioPermission() {
            runOnUiThread {
                requestPermissionLauncher.launch(audioPermission)
            }
        }

        @JavascriptInterface
        fun openAppSettings() {
            runOnUiThread {
                val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.fromParts("package", packageName, null)
                }
                startActivity(intent)
            }
        }

        @JavascriptInterface
        fun getDeviceInfo(): String {
            val obj = JSONObject()
            obj.put("model", Build.MODEL ?: "Android")
            obj.put("sdkInt", Build.VERSION.SDK_INT)
            obj.put("permissionName", audioPermission)
            return obj.toString()
        }

        @JavascriptInterface
        fun scanDeviceAudio(): String {
            if (!hasAudioPermission()) return "[]"
            val list = JSONArray()
            val projection = arrayOf(
                MediaStore.Audio.Media._ID,
                MediaStore.Audio.Media.TITLE,
                MediaStore.Audio.Media.ARTIST,
                MediaStore.Audio.Media.DURATION,
                MediaStore.Audio.Media.DISPLAY_NAME,
                MediaStore.Audio.Media.DATA,
                MediaStore.Audio.Media.DATE_MODIFIED
            )
            val selection = "${MediaStore.Audio.Media.IS_MUSIC} != 0"
            val sortOrder = "${MediaStore.Audio.Media.TITLE} ASC"

            contentResolver.query(
                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                projection,
                selection,
                null,
                sortOrder
            )?.use { cursor ->
                val idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
                val titleCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
                val artistCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
                val durCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
                val nameCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME)
                val dataCol = cursor.getColumnIndex(MediaStore.Audio.Media.DATA)
                val modCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DATE_MODIFIED)

                while (cursor.moveToNext()) {
                    val id = cursor.getLong(idCol)
                    val displayName = cursor.getString(nameCol) ?: "track_$id.mp3"
                    val title = cursor.getString(titleCol)?.takeIf { it.isNotBlank() }
                        ?: displayName.substringBeforeLast('.')
                    val rawArtist = cursor.getString(artistCol)
                    val artist = if (rawArtist.isNullOrBlank() || rawArtist == "<unknown>") {
                        "Local Audio"
                    } else {
                        rawArtist
                    }
                    val durationMs = cursor.getLong(durCol).coerceAtLeast(0L)
                    val modifiedSec = cursor.getLong(modCol)
                    val filePath = if (dataCol >= 0) cursor.getString(dataCol) else null

                    var lrcContent: String? = null
                    var lrcFileName: String? = null
                    if (!filePath.isNullOrBlank()) {
                        try {
                            val audioFile = File(filePath)
                            val base = audioFile.nameWithoutExtension
                            val sidecar = File(audioFile.parentFile, "$base.lrc")
                            if (sidecar.exists() && sidecar.canRead()) {
                                lrcContent = sidecar.readText(Charsets.UTF_8)
                                lrcFileName = sidecar.name
                            }
                        } catch (_: Exception) {
                        }
                    }

                    val item = JSONObject().apply {
                        put("id", "android-media-$id")
                        put("mediaId", id)
                        put("relativePath", filePath ?: displayName)
                        put("fileName", displayName)
                        put("title", title)
                        put("artist", artist)
                        put("durationMs", durationMs)
                        put("lastModifiedUtc", modifiedSec * 1000L)
                        put("streamUrl", "https://appassets.androidplatform.net/local-media/$id")
                        put("artworkUrl", "https://appassets.androidplatform.net/local-artwork/$id")
                        put("lrcFileName", lrcFileName)
                        put("lrcContent", lrcContent)
                    }
                    list.put(item)
                }
            }
            return list.toString()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }
}
