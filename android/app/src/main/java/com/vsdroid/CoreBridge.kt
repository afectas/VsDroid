package com.vsdroid

import com.vsdroid.core.NativeCore
import org.json.JSONObject

/** Traduce una operación del frontend a una llamada de [NativeCore]. */
object CoreBridge {
    fun dispatch(op: String, argsJson: String): String {
        return try {
            val args = if (argsJson.isBlank()) JSONObject() else JSONObject(argsJson)
            when (op) {
                "version" -> NativeCore.version()
                "listTree" -> NativeCore.listTree(
                    args.getString("root"),
                    args.optInt("maxDepth", 4),
                )
                "readFile" -> NativeCore.readFile(args.getString("path"))
                "writeFile" -> NativeCore.writeFile(
                    args.getString("path"),
                    args.getString("content"),
                )
                "search" -> NativeCore.search(
                    args.getString("root"),
                    args.getString("query"),
                    args.optBoolean("caseSensitive", false),
                    args.optBoolean("useRegex", false),
                    args.optInt("maxResults", 500),
                )
                "language" -> NativeCore.language(args.getString("path"))
                else -> errorEnvelope("operación desconocida: $op")
            }
        } catch (t: Throwable) {
            errorEnvelope(t.message ?: t.javaClass.simpleName)
        }
    }

    private fun errorEnvelope(message: String): String =
        JSONObject().put("ok", false).put("error", message).toString()
}
