package com.vortex.admin

import android.app.Activity
import android.os.Bundle
import android.content.Intent
import android.net.Uri
import android.graphics.Color
import android.view.View
import android.webkit.*
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.ScrollView

class MainActivity : Activity() {
    private var web: WebView? = null
    private lateinit var progress: ProgressBar
    private lateinit var message: TextView
    private lateinit var retry: Button
    private val dashboard = "https://faresmohesn.github.io/VORTEX-Staging-/"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        showShell()
        openDashboard(savedInstanceState)
    }

    private fun showShell() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.WHITE)
        }
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal)
        root.addView(progress, LinearLayout.LayoutParams(-1, 6))
        message = TextView(this).apply {
            text = "جاري فتح VORTEX..."
            textSize = 16f
            setTextColor(Color.DKGRAY)
            setPadding(32, 32, 32, 16)
            visibility = View.GONE
        }
        root.addView(message)
        retry = Button(this).apply {
            text = "إعادة المحاولة"
            visibility = View.GONE
            setOnClickListener { visibility = View.GONE; message.visibility = View.GONE; web?.reload() ?: openDashboard(null) }
        }
        root.addView(retry)
        setContentView(root)
    }

    private fun openDashboard(savedState: Bundle?) {
        try {
            val view = WebView(applicationContext)
            web = view
            view.setBackgroundColor(Color.WHITE)
            view.settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                javaScriptCanOpenWindowsAutomatically = false
                setSupportMultipleWindows(false)
                loadsImagesAutomatically = true
                allowFileAccess = false
                allowContentAccess = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            }
            view.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(v: WebView?, request: WebResourceRequest?): Boolean {
                    val uri = request?.url ?: return false
                    val host = uri.host ?: return true
                    if (uri.scheme == "https" && (host == "faresmohesn.github.io" || host.endsWith(".supabase.co"))) return false
                    return try {
                        if (uri.scheme == "http" || uri.scheme == "https" || uri.scheme == "mailto" || uri.scheme == "tel") {
                            startActivity(Intent(Intent.ACTION_VIEW, uri))
                        }
                        true
                    } catch (_: Exception) { true }
                }
                override fun onPageStarted(v: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                    progress.visibility = View.VISIBLE
                    message.visibility = View.GONE
                    retry.visibility = View.GONE
                }
                override fun onPageFinished(v: WebView?, url: String?) {
                    progress.visibility = View.GONE
                }
                override fun onReceivedError(v: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                    if (request?.isForMainFrame == true) {
                        message.text = "مش قادرين نوصل للوحة التحكم. اتأكد من الإنترنت وحاول تاني."
                        message.visibility = View.VISIBLE
                        retry.visibility = View.VISIBLE
                        progress.visibility = View.GONE
                    }
                }
                override fun onReceivedHttpError(v: WebView?, request: WebResourceRequest?, errorResponse: WebResourceResponse?) {
                    if (request?.isForMainFrame == true && (errorResponse?.statusCode ?: 0) >= 500) {
                        message.text = "السيرفر مش بيرد حاليًا. جرّب بعد شوية."
                        message.visibility = View.VISIBLE
                        retry.visibility = View.VISIBLE
                    }
                }
            }
            view.webChromeClient = object : WebChromeClient() {
                override fun onProgressChanged(v: WebView?, value: Int) {
                    progress.progress = value
                    progress.visibility = if (value >= 100) View.GONE else View.VISIBLE
                }
            }
            val root = findViewById<LinearLayout>(android.R.id.content).getChildAt(0) as LinearLayout
            root.addView(view, LinearLayout.LayoutParams(-1, 0, 1f))
            if (savedState != null && view.restoreState(savedState) == null) view.loadUrl(dashboard)
            else if (savedState == null) view.loadUrl(dashboard)
        } catch (e: Exception) {
            message.text = "حصل خطأ أثناء تشغيل التطبيق: ${e.javaClass.simpleName}"
            message.visibility = View.VISIBLE
            retry.visibility = View.VISIBLE
            progress.visibility = View.GONE
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web?.saveState(outState)
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        val current = web
        if (current?.canGoBack() == true) current.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        web?.apply { stopLoading(); destroy() }
        web = null
        super.onDestroy()
    }
}
