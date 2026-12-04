package dev.danishali.fuloos.sms

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import dev.danishali.fuloos.BuildConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.lang.ref.WeakReference
import java.util.concurrent.TimeUnit

/**
 * Capacitor bridge exposing Android native SMS automation, Notification Channel
 * shortcuts, Battery Optimization settings, Keystore auth sync, BiometricPrompt,
 * and deep links to the shared Fuloos React UI (`src/mobile/platformBridge.ts`).
 */
@CapacitorPlugin(
    name = "FuloosSms",
    permissions = [
        Permission(
            alias = "sms",
            strings = [
                Manifest.permission.READ_SMS,
                Manifest.permission.RECEIVE_SMS,
            ],
        ),
        Permission(
            alias = "notifications",
            strings = [Manifest.permission.POST_NOTIFICATIONS],
        ),
    ],
)
class FuloosSmsPlugin : Plugin() {

    private val db: FuloosLocalDb by lazy { FuloosLocalDb.getInstance(context) }
    private val authStore: SecureAuthStore by lazy { SecureAuthStore(context) }

    override fun load() {
        super.load()
        activeInstance = WeakReference(this)
        SmsNotificationHelper.ensureChannels(context)
        val ownerKey = authStore.load()?.ownerKey ?: db.getActiveOwnerKey()
        schedulePeriodicCatchUpIfNeeded(context, ownerKey)
    }

    override fun handleOnDestroy() {
        if (activeInstance?.get() === this) {
            activeInstance = null
        }
        super.handleOnDestroy()
    }

    @PluginMethod
    fun getPermissionStatus(call: PluginCall) {
        call.resolve(buildPermissionStatus())
    }

    @PluginMethod
    fun requestSmsPermissions(call: PluginCall) {
        val aliases = mutableListOf<String>()
        if (BuildConfig.SUPPORTS_DIRECT_SMS) {
            if (!hasAndroidPermission(Manifest.permission.READ_SMS) ||
                !hasAndroidPermission(Manifest.permission.RECEIVE_SMS)
            ) {
                aliases.add("sms")
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !hasAndroidPermission(Manifest.permission.POST_NOTIFICATIONS)
        ) {
            aliases.add("notifications")
        }

        if (aliases.isEmpty()) {
            call.resolve(buildPermissionStatus())
            return
        }
        requestPermissionForAliases(aliases.toTypedArray(), call, "onPermissionsCallback")
    }

    @PermissionCallback
    private fun onPermissionsCallback(call: PluginCall) {
        call.resolve(buildPermissionStatus())
    }

    @PluginMethod
    fun listSmsSenders(call: PluginCall) {
        if (!BuildConfig.SUPPORTS_DIRECT_SMS || !hasAndroidPermission(Manifest.permission.READ_SMS)) {
            call.resolve(JSObject().put("senders", JSArray()))
            return
        }
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val senders = SmsInboxReader.listSenders(context)
                val out = JSObject().put("senders", JSArray(senders.toString()))
                call.resolve(out)
            } catch (e: Exception) {
                call.reject("Failed to list SMS senders: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun readHistoricalSms(call: PluginCall) {
        if (!BuildConfig.SUPPORTS_DIRECT_SMS || !hasAndroidPermission(Manifest.permission.READ_SMS)) {
            call.resolve(
                JSObject()
                    .put("messages", JSArray())
                    .put("total", 0)
                    .put("hasMore", false),
            )
            return
        }
        val sendersArr = call.getArray("senders") ?: JSArray()
        val senders = mutableListOf<String>()
        for (i in 0 until sendersArr.length()) {
            val s = sendersArr.optString(i, "")
            if (s.isNotBlank()) senders.add(s)
        }
        val sinceTs = call.getLong("sinceTimestampMs") ?: 0L
        val limit = (call.getInt("limit") ?: 500).coerceIn(1, 2000)
        val offset = (call.getInt("offset") ?: 0).coerceAtLeast(0)

        CoroutineScope(Dispatchers.IO).launch {
            try {
                val res = SmsInboxReader.readMessages(
                    context = context,
                    senders = senders,
                    sinceTimestampMs = sinceTs,
                    limit = limit,
                    offset = offset,
                )
                call.resolve(JSObject(res.toString()))
            } catch (e: Exception) {
                call.reject("Failed to read historical SMS: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun getLinks(call: PluginCall) {
        val ownerKey = resolveOwnerKey(call)
        val raw = db.getLinksJson(ownerKey)
        val arr = try {
            JSArray(raw)
        } catch (_: Exception) {
            JSArray()
        }
        call.resolve(JSObject().put("links", arr))
    }

    @PluginMethod
    fun saveLinks(call: PluginCall) {
        val ownerKey = resolveOwnerKey(call)
        val links = call.getArray("links") ?: JSArray()
        db.saveLinksJson(links.toString(), ownerKey)
        schedulePeriodicCatchUpIfNeeded(context, ownerKey)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun syncEngineContext(call: PluginCall) {
        val ownerKey = resolveOwnerKey(call)
        val ctxJson = call.getString("contextJson").orEmpty()
        if (ctxJson.isNotBlank() && ownerKey.isNotBlank()) {
            db.saveEngineContextJson(ctxJson, ownerKey)
        }
        call.resolve(JSObject().put("ok", true))
    }

    /**
     * Registers the signed-in account for background sync.
     *  - PocketBase: `{ backend: "pocketbase", url, token, userId }` (legacy `pbUrl` accepted).
     *  - Supabase: `{ backend: "supabase", url, anonKey, storageKey, userId }`; the tokens
     *    themselves live in the shared session storage below.
     */
    @PluginMethod
    fun syncAuthSession(call: PluginCall) {
        val backend = call.getString("backend") ?: SecureAuthStore.KIND_POCKETBASE
        val url = (call.getString("url") ?: call.getString("pbUrl")).orEmpty()
        val token = call.getString("token").orEmpty()
        val userId = call.getString("userId").orEmpty()
        val anonKey = call.getString("anonKey").orEmpty()
        val storageKey = call.getString("storageKey").orEmpty()
        val valid = if (backend == SecureAuthStore.KIND_SUPABASE) {
            url.isNotBlank() && anonKey.isNotBlank() && SecureAuthStore.isSessionKey(storageKey) && userId.isNotBlank()
        } else {
            url.isNotBlank() && token.isNotBlank() && userId.isNotBlank()
        }
        if (valid) {
            val ownerKey = FuloosLocalDb.ownerKeyFor(url, userId)
            if (backend == SecureAuthStore.KIND_SUPABASE) {
                authStore.saveSupabase(url, anonKey, storageKey, userId)
            } else {
                authStore.savePocketBase(url, token, userId)
            }
            db.setActiveOwnerKey(ownerKey)
            schedulePeriodicCatchUpIfNeeded(context, ownerKey)
            enqueueOneOffWorker(context, SmsProcessWorker.MODE_FLUSH_QUEUE)
        }
        call.resolve(JSObject().put("ok", true))
    }

    /** supabase-js session storage (async adapter in src/mobile/nativeAuthStorage.ts). */
    @PluginMethod
    fun authStorageGetItem(call: PluginCall) {
        val key = call.getString("key").orEmpty()
        val value = authStore.getItem(key)
        call.resolve(JSObject().put("value", value ?: JSONObject.NULL))
    }

    @PluginMethod
    fun authStorageSetItem(call: PluginCall) {
        val key = call.getString("key").orEmpty()
        val value = call.getString("value")
        if (!SecureAuthStore.isSessionKey(key) || value == null) {
            call.reject("Unsupported auth storage key")
            return
        }
        authStore.setItem(key, value)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun authStorageRemoveItem(call: PluginCall) {
        authStore.removeItem(call.getString("key").orEmpty())
        call.resolve(JSObject().put("ok", true))
    }

    /** Returns (once) an OAuth / email-link redirect that opened the app before the WebView listened. */
    @PluginMethod
    fun getPendingAuthCallback(call: PluginCall) {
        val url = pendingAuthCallback
        pendingAuthCallback = null
        call.resolve(JSObject().put("url", url ?: JSONObject.NULL))
    }

    @PluginMethod
    fun clearAuthSession(call: PluginCall) {
        authStore.clear()
        db.clearActiveOwnerKey()
        schedulePeriodicCatchUpIfNeeded(context, "")
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun getHandledSmsHashes(call: PluginCall) {
        call.resolve(JSObject().put("hashes", JSArray(db.handledSmsHashes(resolveOwnerKey(call)))))
    }

    @PluginMethod
    fun markHashesProcessed(call: PluginCall) {
        val ownerKey = resolveOwnerKey(call)
        val entriesArr = call.getArray("entries") ?: JSArray()
        val list = mutableListOf<FuloosLocalDb.ProcessedEntry>()
        for (i in 0 until entriesArr.length()) {
            val obj = entriesArr.optJSONObject(i) ?: continue
            val hash = if (obj.isNull("smsHash")) "" else obj.optString("smsHash", "")
            if (hash.isBlank()) continue
            list.add(
                FuloosLocalDb.ProcessedEntry(
                    smsHash = hash,
                    androidSmsId = if (obj.isNull("androidSmsId")) null else obj.optString("androidSmsId", "").ifBlank { null },
                    accountId = if (obj.isNull("accountId")) null else obj.optString("accountId", "").ifBlank { null },
                    transactionId = if (obj.isNull("transactionId")) null else obj.optString("transactionId", "").ifBlank { null },
                    status = if (obj.isNull("status")) "backfilled" else obj.optString("status", "backfilled"),
                ),
            )
        }
        db.markProcessed(list, ownerKey)
        call.resolve(JSObject().put("ok", true))
    }

    private fun resolveOwnerKey(call: PluginCall): String {
        val explicit = call.getString("ownerKey")?.trim().orEmpty()
        if (explicit.isNotEmpty()) return explicit
        return authStore.load()?.ownerKey ?: db.getActiveOwnerKey()
    }

    @PluginMethod
    fun triggerCatchUpSync(call: PluginCall) {
        val enqueued = enqueueOneOffWorker(context, SmsProcessWorker.MODE_CATCH_UP)
        call.resolve(JSObject().put("enqueued", enqueued))
    }

    @PluginMethod
    fun openNotificationSettings(call: PluginCall) {
        val channelId = call.getString("channelId")?.ifBlank { null }
        val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && channelId != null) {
            Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                putExtra(Settings.EXTRA_CHANNEL_ID, channelId)
            }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            }
        } else {
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.parse("package:${context.packageName}")
            }
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(intent)
        } catch (_: Exception) {
            val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(fallback)
        }
        call.resolve()
    }

    @PluginMethod
    fun openBatteryOptimizationSettings(call: PluginCall) {
        val intent = if (BuildConfig.SUPPORTS_DIRECT_SMS && !isIgnoringBatteryOptimizations()) {
            Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:${context.packageName}")
            }
        } else {
            Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(intent)
        } catch (_: Exception) {
            val fallback = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(fallback)
        }
        call.resolve()
    }

    @PluginMethod
    fun isBiometricAvailable(call: PluginCall) {
        val authenticators =
            BiometricManager.Authenticators.BIOMETRIC_WEAK or
                BiometricManager.Authenticators.DEVICE_CREDENTIAL
        val status = BiometricManager.from(context).canAuthenticate(authenticators)
        call.resolve(JSObject().put("available", status == BiometricManager.BIOMETRIC_SUCCESS))
    }

    @PluginMethod
    fun authenticateBiometric(call: PluginCall) {
        val hostActivity = activity as? FragmentActivity
        if (hostActivity == null) {
            call.resolve(JSObject().put("authenticated", false))
            return
        }
        val title = call.getString("title") ?: "Unlock Fuloos"
        val subtitle = call.getString("subtitle") ?: "Verify your identity to continue"
        val authenticators =
            BiometricManager.Authenticators.BIOMETRIC_WEAK or
                BiometricManager.Authenticators.DEVICE_CREDENTIAL

        hostActivity.runOnUiThread {
            try {
                val executor = ContextCompat.getMainExecutor(hostActivity)
                var settled = false
                val prompt = BiometricPrompt(
                    hostActivity,
                    executor,
                    object : BiometricPrompt.AuthenticationCallback() {
                        override fun onAuthenticationSucceeded(
                            result: BiometricPrompt.AuthenticationResult,
                        ) {
                            if (!settled) {
                                settled = true
                                call.resolve(JSObject().put("authenticated", true))
                            }
                        }

                        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                            if (!settled) {
                                settled = true
                                call.resolve(JSObject().put("authenticated", false))
                            }
                        }
                    },
                )
                val info = BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setSubtitle(subtitle)
                    .setAllowedAuthenticators(authenticators)
                    .build()
                prompt.authenticate(info)
            } catch (_: Exception) {
                call.resolve(JSObject().put("authenticated", false))
            }
        }
    }

    @PluginMethod
    fun getUnparsedSms(call: PluginCall) {
        val ownerKey = resolveOwnerKey(call)
        val entries = db.getUnparsedSms(ownerKey)
        val arr = JSArray()
        for (item in entries) {
            arr.put(
                JSObject().apply {
                    put("id", item.id)
                    put("sender", item.sender)
                    put("received_at", item.receivedAt)
                    put("sms_hash", item.smsHash)
                    put("body", item.body)
                    put("created_at", item.createdAt)
                    put("dismissed", item.dismissed)
                },
            )
        }
        call.resolve(JSObject().put("items", arr))
    }

    @PluginMethod
    fun dismissUnparsedSms(call: PluginCall) {
        val ownerKey = resolveOwnerKey(call)
        val id = call.getLong("id") ?: -1L
        val hash = call.getString("smsHash").orEmpty()
        val ok = if (hash.isNotBlank()) db.finishTaughtSms(hash, ownerKey) else db.dismissUnparsedSms(id, ownerKey)
        call.resolve(JSObject().put("ok", ok))
    }

    @PluginMethod
    fun insertUnparsedSmsBatch(call: PluginCall) {
        val ownerKey = resolveOwnerKey(call)
        val arr = call.getArray("items")
        var inserted = 0
        if (arr != null && ownerKey.isNotBlank()) {
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val sender = obj.optString("sender", "").trim()
                val receivedAt = obj.optString("received_at", "").trim()
                val smsHash = obj.optString("sms_hash", "").trim()
                val body = obj.optString("body", "").trim()
                if (smsHash.isNotEmpty() && body.isNotEmpty()) {
                    db.insertUnparsedSms(ownerKey, sender, receivedAt, smsHash, body)
                    inserted++
                }
            }
        }
        call.resolve(JSObject().put("inserted", inserted))
    }

    @PluginMethod
    fun getLearnedTemplates(call: PluginCall) {
        val ownerKey = resolveOwnerKey(call)
        val arr = db.getLearnedTemplatesJson(ownerKey)
        call.resolve(JSObject().put("templates", JSArray(arr.toString())))
    }

    @PluginMethod
    fun saveLearnedTemplate(call: PluginCall) {
        val ownerKey = resolveOwnerKey(call)
        val tplObj = call.getObject("template")
        val ok = if (tplObj != null) {
            db.saveLearnedTemplate(JSONObject(tplObj.toString()), ownerKey)
        } else {
            false
        }
        call.resolve(JSObject().put("ok", ok))
    }

    @PluginMethod
    fun deleteLearnedTemplate(call: PluginCall) {
        val ownerKey = resolveOwnerKey(call)
        val id = call.getString("id")?.trim().orEmpty()
        val ok = if (id.isNotEmpty()) db.deleteLearnedTemplate(id, ownerKey) else false
        call.resolve(JSObject().put("ok", ok))
    }

    @PluginMethod
    fun recordTemplateHit(call: PluginCall) {
        val ownerKey = resolveOwnerKey(call)
        val id = call.getString("id")?.trim().orEmpty()
        if (id.isNotEmpty()) db.recordTemplateHit(id, ownerKey)
        call.resolve(JSObject().put("ok", id.isNotEmpty()))
    }

    /**
     * Debug-only dry run: reads up to 500 recent SMS from linked senders on-device,
     * evaluates them through HeadlessSmsEngine, and returns ONLY aggregate counts
     * per sender (parsed, review, unparsed, skipped). Zero message text returned,
     * zero DB writes, zero network calls.
     */
    @PluginMethod
    fun runInboxDryRun(call: PluginCall) {
        if (!BuildConfig.DEBUG || !BuildConfig.SUPPORTS_DIRECT_SMS ||
            !hasAndroidPermission(Manifest.permission.READ_SMS)
        ) {
            call.resolve(JSObject().put("supported", false).put("senders", JSArray()))
            return
        }
        val ownerKey = resolveOwnerKey(call)
        val ctxJson = db.buildEffectiveEngineContextJson(ownerKey)
        val (senders, _) = db.getEnabledSendersAndWatermark(ownerKey)
        if (ctxJson.isNullOrBlank() || senders.isEmpty()) {
            call.resolve(JSObject().put("supported", true).put("senders", JSArray()))
            return
        }

        CoroutineScope(Dispatchers.IO).launch {
            try {
                val inboxRes = SmsInboxReader.readMessages(
                    context = context,
                    senders = senders,
                    sinceTimestampMs = 0L,
                    limit = 500,
                    offset = 0,
                )
                val messages = inboxRes.optJSONArray("messages")
                val counts = linkedMapOf<String, IntArray>() // [total, parsed, review, unparsed, skipped]
                if (messages != null && messages.length() > 0) {
                    val engine = HeadlessSmsEngine(context)
                    val decisions = engine.processBatch(messages.toString(), ctxJson)
                    if (decisions != null) {
                        for (i in 0 until decisions.length()) {
                            val d = decisions.optJSONObject(i) ?: continue
                            val sender = FuloosLocalDb.normalizeSender(d.optString("sender", "UNKNOWN"))
                                .ifBlank { "UNKNOWN" }
                            val bucket = counts.getOrPut(sender) { IntArray(5) }
                            bucket[0]++
                            when (d.optString("action", "skip")) {
                                "auto_add" -> bucket[1]++
                                "needs_review" -> bucket[2]++
                                "unparsed" -> bucket[3]++
                                else -> bucket[4]++
                            }
                        }
                    }
                }
                val outArr = JSArray()
                for ((sender, b) in counts) {
                    outArr.put(
                        JSObject().apply {
                            put("sender", sender)
                            put("total", b[0])
                            put("parsed", b[1])
                            put("review", b[2])
                            put("unparsed", b[3])
                            put("skipped", b[4])
                        },
                    )
                }
                call.resolve(JSObject().put("supported", true).put("senders", outArr))
            } catch (e: Exception) {
                call.reject("Inbox dry run failed: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun getPendingDeepLink(call: PluginCall) {
        val event = pendingDeepLink
        pendingDeepLink = null
        val out = JSObject()
        if (event != null) {
            out.put("event", event)
        } else {
            out.put("event", JSONObject.NULL)
        }
        call.resolve(out)
    }

    private fun buildPermissionStatus(): JSObject {
        val readSms = BuildConfig.SUPPORTS_DIRECT_SMS && hasAndroidPermission(Manifest.permission.READ_SMS)
        val receiveSms = BuildConfig.SUPPORTS_DIRECT_SMS && hasAndroidPermission(Manifest.permission.RECEIVE_SMS)
        val postNotifications = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            hasAndroidPermission(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            true
        }
        return JSObject().apply {
            put("readSms", readSms)
            put("receiveSms", receiveSms)
            put("postNotifications", postNotifications)
            put("ignoringBatteryOptimizations", isIgnoringBatteryOptimizations())
            put("supportsDirectSms", BuildConfig.SUPPORTS_DIRECT_SMS)
            put("buildFlavor", BuildConfig.BUILD_FLAVOR)
            put("isDebugBuild", BuildConfig.DEBUG)
        }
    }

    private fun hasAndroidPermission(permission: String): Boolean {
        return ContextCompat.checkSelfPermission(context, permission) ==
            PackageManager.PERMISSION_GRANTED
    }

    private fun isIgnoringBatteryOptimizations(): Boolean {
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return false
        return pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    private fun dispatchDeepLink(payload: JSObject) {
        notifyListeners("deepLink", payload, true)
    }

    private fun dispatchAuthCallback(url: String) {
        notifyListeners("authCallback", JSObject().put("url", url), true)
    }

    private fun dispatchSmsProcessed(payload: JSObject) {
        notifyListeners("smsProcessed", payload, false)
    }

    companion object {
        private const val PERIODIC_CATCHUP_WORK = "fuloos_periodic_sms_catchup"

        @Volatile
        private var activeInstance: WeakReference<FuloosSmsPlugin>? = null

        @Volatile
        private var pendingDeepLink: JSObject? = null

        @Volatile
        private var pendingAuthCallback: String? = null

        @JvmStatic
        fun handleIntent(intent: Intent?) {
            val data = intent?.data ?: return
            if (data.scheme != "fuloos") return
            val host = data.host.orEmpty().lowercase()
            val firstSegment = data.pathSegments.firstOrNull().orEmpty()

            if (host == "auth-callback") {
                // Supabase OAuth / email redirect (fuloos://auth-callback?code=...).
                val url = data.toString()
                val plugin = activeInstance?.get()
                if (plugin != null) {
                    plugin.dispatchAuthCallback(url)
                } else {
                    pendingAuthCallback = url
                }
                return
            }

            val payload = when (host) {
                "review" -> JSObject().apply {
                    put("action", "open_review")
                    if (firstSegment.isNotEmpty()) put("alertId", firstSegment)
                }
                "tx" -> JSObject().apply {
                    put("action", "open_transaction")
                    if (firstSegment.isNotEmpty()) put("transactionId", firstSegment)
                }
                "sms" -> JSObject().apply {
                    put("action", "open_sms_settings")
                }
                else -> return
            }

            val plugin = activeInstance?.get()
            if (plugin != null) {
                plugin.dispatchDeepLink(payload)
            } else {
                pendingDeepLink = payload
            }
        }

        fun notifySmsProcessed(
            action: String,
            transactionId: String?,
            alertId: String?,
            accountId: String?,
        ) {
            val plugin = activeInstance?.get() ?: return
            val payload = JSObject().apply {
                put("action", action)
                if (!transactionId.isNullOrBlank()) put("transactionId", transactionId)
                if (!alertId.isNullOrBlank()) put("alertId", alertId)
                if (!accountId.isNullOrBlank()) put("accountId", accountId)
            }
            plugin.dispatchSmsProcessed(payload)
        }

        private fun schedulePeriodicCatchUpIfNeeded(context: Context, ownerKey: String) {
            val db = FuloosLocalDb.getInstance(context)
            val links = db.getLinksArray(ownerKey)
            val hasEnabled = (0 until links.length()).any { i ->
                links.optJSONObject(i)?.optBoolean("enabled", true) == true
            }
            val wm = WorkManager.getInstance(context.applicationContext)
            if (!hasEnabled) {
                wm.cancelUniqueWork(PERIODIC_CATCHUP_WORK)
                return
            }

            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val input = Data.Builder()
                .putString(SmsProcessWorker.KEY_MODE, SmsProcessWorker.MODE_CATCH_UP)
                .build()
            val request = PeriodicWorkRequestBuilder<SmsProcessWorker>(4, TimeUnit.HOURS)
                .setConstraints(constraints)
                .setInputData(input)
                .build()

            wm.enqueueUniquePeriodicWork(
                PERIODIC_CATCHUP_WORK,
                ExistingPeriodicWorkPolicy.KEEP,
                request,
            )
        }

        private fun enqueueOneOffWorker(context: Context, mode: String): Boolean {
            return try {
                val input = Data.Builder()
                    .putString(SmsProcessWorker.KEY_MODE, mode)
                    .build()
                val request = OneTimeWorkRequestBuilder<SmsProcessWorker>()
                    .setInputData(input)
                    .build()
                WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
                    "fuloos_oneoff_$mode",
                    ExistingWorkPolicy.REPLACE,
                    request,
                )
                true
            } catch (_: Exception) {
                false
            }
        }
    }
}
