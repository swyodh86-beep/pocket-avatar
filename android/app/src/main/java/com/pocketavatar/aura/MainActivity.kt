package com.pocketavatar.aura

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.ServiceWorkerClientCompat
import androidx.webkit.ServiceWorkerControllerCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewFeature

/**
 * Thin native Android shell around the Pocket Avatar / Aura web application (`app-dist/`).
 *
 * Serves the unmodified built web app over a secure `https://appassets.androidplatform.net/` origin
 * via [WebViewAssetLoader] so WebGPU (`navigator.gpu`), ES module Workers, AudioWorklet, Service Worker,
 * Cache Storage, IndexedDB, and `getUserMedia` (camera & microphone) all run with hardware acceleration.
 */
class MainActivity : ComponentActivity() {

    private lateinit var webView: WebView
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var pendingFileChooserCallback: ValueCallback<Array<Uri>>? = null

    private val runtimePermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { results ->
            val req = pendingWebPermissionRequest ?: return@registerForActivityResult
            pendingWebPermissionRequest = null

            val grantedWebResources = mutableListOf<String>()
            for (resource in req.resources) {
                when (resource) {
                    PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                        if (results[Manifest.permission.RECORD_AUDIO] == true || hasOsPermission(Manifest.permission.RECORD_AUDIO)) {
                            grantedWebResources.add(resource)
                        }
                    }
                    PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                        if (results[Manifest.permission.CAMERA] == true || hasOsPermission(Manifest.permission.CAMERA)) {
                            grantedWebResources.add(resource)
                        }
                    }
                    PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID,
                    PermissionRequest.RESOURCE_MIDI_SYSEX -> {
                        grantedWebResources.add(resource)
                    }
                }
            }

            if (grantedWebResources.isNotEmpty()) {
                req.grant(grantedWebResources.toTypedArray())
            } else {
                req.deny()
            }
        }

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = pendingFileChooserCallback ?: return@registerForActivityResult
            pendingFileChooserCallback = null
            val uris = extractChosenUris(result.resultCode, result.data)
            callback.onReceiveValue(uris)
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain(APP_DOMAIN)
            .addPathHandler("/") { rawPath ->
                serveBundledWebAsset(rawPath)
            }
            .build()

        if (WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_BASIC_USAGE)) {
            val swController = ServiceWorkerControllerCompat.getInstance()
            swController.serviceWorkerWebSettings.allowContentAccess = true
            swController.serviceWorkerWebSettings.cacheMode = WebSettings.LOAD_DEFAULT
            swController.setServiceWorkerClient(object : ServiceWorkerClientCompat() {
                override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? {
                    return interceptLocalAssetRequest(assetLoader, request)
                }
            })
        }

        val container = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#0B0D14"))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        ViewCompat.setOnApplyWindowInsetsListener(container) { view, windowInsets ->
            val bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            WindowInsetsCompat.CONSUMED
        }

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0B0D14"))
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false

            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                mediaPlaybackRequiresUserGesture = false
                allowContentAccess = true
                allowFileAccess = false
                cacheMode = WebSettings.LOAD_DEFAULT
                mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
                useWideViewPort = true
                loadWithOverviewMode = true
                javaScriptCanOpenWindowsAutomatically = false

                // Explicitly ensure WebGPU / WebGL graphics stay enabled on Android System WebViews
                // that expose the `WEB_GRAPHICS_ENABLED` control.
                ensureWebGraphicsEnabled(this)
            }

            CookieManager.getInstance().setAcceptCookie(true)

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ): WebResourceResponse? {
                    return interceptLocalAssetRequest(assetLoader, request)
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean {
                    val uri = request.url ?: return false
                    if (uri.host == APP_DOMAIN) {
                        return false
                    }
                    // Open external documentation / license / credit links in the user's browser.
                    return runCatching {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                        true
                    }.getOrDefault(false)
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest) {
                    runOnUiThread {
                        handleWebPermissionRequest(request)
                    }
                }

                override fun onPermissionRequestCanceled(request: PermissionRequest) {
                    if (pendingWebPermissionRequest == request) {
                        pendingWebPermissionRequest = null
                    }
                }

                override fun onShowFileChooser(
                    webView: WebView,
                    filePathCallback: ValueCallback<Array<Uri>>,
                    fileChooserParams: FileChooserParams
                ): Boolean {
                    pendingFileChooserCallback?.onReceiveValue(null)
                    pendingFileChooserCallback = filePathCallback

                    val chooserIntent = runCatching {
                        fileChooserParams.createIntent()
                    }.getOrElse {
                        Intent(Intent.ACTION_GET_CONTENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "image/*"
                        }
                    }

                    return runCatching {
                        fileChooserLauncher.launch(chooserIntent)
                        true
                    }.getOrElse {
                        pendingFileChooserCallback = null
                        filePathCallback.onReceiveValue(null)
                        false
                    }
                }
            }
        }

        container.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(container)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val handledInPage = """
                    (function() {
                      const openDialog = document.querySelector('dialog[open]');
                      if (openDialog) { openDialog.close(); return true; }
                      const bye = document.getElementById('bye');
                      const chat = document.getElementById('chat');
                      if (chat && !chat.hidden && bye) { bye.click(); return true; }
                      return false;
                    })();
                """.trimIndent()
                webView.evaluateJavascript(handledInPage) { result ->
                    if (result != "true") {
                        if (webView.canGoBack()) {
                            webView.goBack()
                        } else {
                            isEnabled = false
                            onBackPressedDispatcher.onBackPressed()
                            isEnabled = true
                        }
                    }
                }
            }
        })

        if (savedInstanceState == null) {
            webView.loadUrl(APP_ENTRY_URL)
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (::webView.isInitialized) {
            webView.saveState(outState)
        }
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) {
            webView.onResume()
        }
    }

    override fun onPause() {
        if (::webView.isInitialized) {
            webView.onPause()
        }
        super.onPause()
    }

    override fun onDestroy() {
        pendingWebPermissionRequest?.deny()
        pendingWebPermissionRequest = null
        pendingFileChooserCallback?.onReceiveValue(null)
        pendingFileChooserCallback = null
        if (::webView.isInitialized) {
            (webView.parent as? ViewGroup)?.removeView(webView)
            webView.destroy()
        }
        super.onDestroy()
    }

    private fun handleWebPermissionRequest(request: PermissionRequest) {
        val originHost = request.origin?.host
        if (originHost != APP_DOMAIN) {
            request.deny()
            return
        }

        val neededOsPermissions = mutableListOf<String>()
        val immediateGrants = mutableListOf<String>()

        for (res in request.resources) {
            when (res) {
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                    if (hasOsPermission(Manifest.permission.RECORD_AUDIO)) {
                        immediateGrants.add(res)
                    } else {
                        neededOsPermissions.add(Manifest.permission.RECORD_AUDIO)
                    }
                }
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                    if (hasOsPermission(Manifest.permission.CAMERA)) {
                        immediateGrants.add(res)
                    } else {
                        neededOsPermissions.add(Manifest.permission.CAMERA)
                    }
                }
                PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID,
                PermissionRequest.RESOURCE_MIDI_SYSEX -> {
                    immediateGrants.add(res)
                }
            }
        }

        if (neededOsPermissions.isEmpty()) {
            if (immediateGrants.isNotEmpty()) {
                request.grant(immediateGrants.toTypedArray())
            } else {
                request.deny()
            }
            return
        }

        pendingWebPermissionRequest?.deny()
        pendingWebPermissionRequest = request
        runtimePermissionLauncher.launch(neededOsPermissions.distinct().toTypedArray())
    }

    private fun hasOsPermission(permission: String): Boolean {
        return ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED
    }

    private fun interceptLocalAssetRequest(
        assetLoader: WebViewAssetLoader,
        request: WebResourceRequest
    ): WebResourceResponse? {
        val url = request.url ?: return null
        if (url.host != APP_DOMAIN) return null
        return assetLoader.shouldInterceptRequest(url)
    }

    private fun serveBundledWebAsset(rawPath: String): WebResourceResponse? {
        val cleanPath = rawPath.trimStart('/').ifEmpty { "index.html" }
        if (cleanPath.contains("..")) return null

        val assetPath = "www/$cleanPath"
        val stream = runCatching { assets.open(assetPath) }.getOrNull() ?: return null
        val mimeType = mimeTypeFor(cleanPath)
        val encoding = if (mimeType.startsWith("text/") || mimeType == "application/javascript" || mimeType.endsWith("+json") || mimeType == "application/json") {
            "utf-8"
        } else {
            null
        }

        val headers = mapOf(
            "Access-Control-Allow-Origin" to "*",
            "Cache-Control" to if (cleanPath.startsWith("assets/")) "public, max-age=31536000, immutable" else "no-cache"
        )

        return WebResourceResponse(mimeType, encoding, 200, "OK", headers, stream)
    }

    private fun mimeTypeFor(path: String): String {
        val lower = path.lowercase()
        return when {
            lower.endsWith(".html") -> "text/html"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript"
            lower.endsWith(".css") -> "text/css"
            lower.endsWith(".wasm") -> "application/wasm"
            lower.endsWith(".json") -> "application/json"
            lower.endsWith(".webmanifest") -> "application/manifest+json"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".webp") -> "image/webp"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".mp4") -> "video/mp4"
            lower.endsWith(".txt") -> "text/plain"
            else -> "application/octet-stream"
        }
    }

    private fun extractChosenUris(resultCode: Int, data: Intent?): Array<Uri>? {
        if (resultCode != RESULT_OK || data == null) return null
        val clip = data.clipData
        if (clip != null && clip.itemCount > 0) {
            return Array(clip.itemCount) { i -> clip.getItemAt(i).uri }
        }
        val single = data.data
        if (single != null) return arrayOf(single)
        return WebChromeClient.FileChooserParams.parseResult(resultCode, data)
    }

    private fun ensureWebGraphicsEnabled(webSettings: WebSettings) {
        // Android System WebView keeps WebGPU / WebGL enabled by default; on versions exposing
        // `setWebGraphicsEnabled(boolean)`, invoke it defensively to guarantee WebGPU is never off.
        runCatching {
            if (WebViewFeature.isFeatureSupported("WEB_GRAPHICS_ENABLED")) {
                val method = WebSettingsCompat::class.java.getMethod(
                    "setWebGraphicsEnabled",
                    WebSettings::class.java,
                    Boolean::class.javaPrimitiveType
                )
                method.invoke(null, webSettings, true)
            }
        }
        runCatching {
            val direct = webSettings.javaClass.getMethod(
                "setWebGraphicsEnabled",
                Boolean::class.javaPrimitiveType
            )
            direct.invoke(webSettings, true)
        }
    }

    companion object {
        private const val APP_DOMAIN = WebViewAssetLoader.DEFAULT_DOMAIN
        private const val APP_ENTRY_URL = "https://$APP_DOMAIN/index.html"
    }
}
