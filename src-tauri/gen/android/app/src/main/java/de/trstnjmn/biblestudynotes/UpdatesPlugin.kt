// Android-Update-Plugin (address-feedback-round-3, Design D10).
//
// Der Rust-Teil (`android_updates.rs`) prüft GitHub und lädt das
// Universal-APK in den app-privaten Cache. Diese Klasse prüft vor der
// Übergabe an den System-Installer Paketname und Signaturzertifikat gegen
// die installierte App, fragt bei fehlender Berechtigung die
// „Unbekannte Apps installieren“-Seite an und startet sonst per
// FileProvider-URI den `ACTION_VIEW`-Intent. Kein stilles Selbst-Update.

package de.trstnjmn.biblestudynotes

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.security.MessageDigest

@TauriPlugin
class UpdatesPlugin(private val activity: Activity) : Plugin(activity) {
  private fun packageFlags(): Int =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      PackageManager.GET_SIGNING_CERTIFICATES
    } else {
      @Suppress("DEPRECATION")
      PackageManager.GET_SIGNATURES
    }

  /** SHA-256-Fingerabdruck des ersten Signaturzertifikats als Hex. */
  @Suppress("DEPRECATION")
  private fun signingSha256(info: PackageInfo): String? {
    val signatures =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        val signing = info.signingInfo
        if (signing == null) {
          null
        } else if (signing.hasMultipleSigners()) {
          signing.apkContentsSigners
        } else {
          signing.signingCertificateHistory
        }
      } else {
        info.signatures
      }
    val signature = signatures?.firstOrNull() ?: return null
    val digest = MessageDigest.getInstance("SHA-256").digest(signature.toByteArray())
    return digest.joinToString("") { "%02x".format(it) }
  }

  /** Prüft Signatur/Paket und öffnet den System-Installer oder die
   *  Berechtigungsseite. Liefert `{ status, message }`. */
  @Command
  fun installApk(invoke: Invoke) {
    val path = invoke.getArgs().getString("path")
    if (path.isNullOrBlank()) {
      invoke.reject("Keine Update-Datei übergeben.")
      return
    }
    val file = File(path)
    // PackageManager-Abfragen laufen im Hintergrund; der Intent-Start
    // braucht den UI-Thread.
    Thread {
      try {
        if (!file.isFile) {
          invoke.reject("Die heruntergeladene Update-Datei ist nicht mehr vorhanden.")
          return@Thread
        }
        val pm = activity.packageManager
        val flags = packageFlags()
        val installed = pm.getPackageInfo(activity.packageName, flags)
        val archive = pm.getPackageArchiveInfo(file.absolutePath, flags)
        if (archive == null || archive.packageName != activity.packageName) {
          invoke.reject("Die Update-Datei gehört nicht zu dieser App.")
          return@Thread
        }
        val installedCert = signingSha256(installed)
        val archiveCert = signingSha256(archive)
        if (
          installedCert == null ||
            archiveCert == null ||
            !installedCert.equals(archiveCert, ignoreCase = true)
        ) {
          invoke.reject("Die Update-Signatur ist ungültig — das Update wurde nicht installiert.")
          return@Thread
        }
        activity.runOnUiThread {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !pm.canRequestPackageInstalls()) {
            try {
              val intent =
                Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${activity.packageName}"),
                  )
                  .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
              activity.startActivity(intent)
              val result = JSObject()
              result.put("status", "needs-permission")
              result.put(
                "message",
                "Bitte erlaube „Unbekannte Apps installieren“ für Bible Study Notes und tippe danach auf „Erneut installieren“.",
              )
              invoke.resolve(result)
            } catch (e: Exception) {
              invoke.reject("Die Berechtigungsseite konnte nicht geöffnet werden: ${e.message}")
            }
            return@runOnUiThread
          }
          try {
            val uri =
              FileProvider.getUriForFile(
                activity,
                "${activity.packageName}.fileprovider",
                file,
              )
            val intent =
              Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(intent)
            val result = JSObject()
            result.put("status", "installer-opened")
            result.put("message", "Installer geöffnet — Installation dort bestätigen.")
            invoke.resolve(result)
          } catch (e: Exception) {
            invoke.reject("Der System-Installer konnte nicht geöffnet werden: ${e.message}")
          }
        }
      } catch (e: Exception) {
        invoke.reject("Die Update-Datei konnte nicht geprüft werden: ${e.message}")
      }
    }.start()
  }
}
