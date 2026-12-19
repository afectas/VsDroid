package com.vsdroid

import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.nio.file.FileVisitResult
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.SimpleFileVisitor
import java.nio.file.StandardCopyOption
import java.nio.file.attribute.BasicFileAttributes
import java.util.UUID

/**
 * File system operations for the VS Code workbench (`file` scheme provider).
 *
 * Every incoming path is canonicalized and confined to the workspace root.
 * Results use the JSON envelope understood by VsdroidFileSystemProvider:
 *   success -> {"ok":true,"value":...}
 *   failure -> {"ok":false,"code":"<FileSystemProviderErrorCode>","message":"..."}
 */
class WorkspaceFs(workspaceRoot: String) {
    private val root: Path = File(workspaceRoot).canonicalFile.toPath()

    fun dispatch(op: String, argsJson: String): String {
        return try {
            val args = if (argsJson.isBlank()) JSONObject() else JSONObject(argsJson)
            when (op) {
                "fsStat" -> ok(stat(args.getString("path")))
                "fsReaddir" -> ok(readdir(args.getString("path")))
                "fsMkdir" -> {
                    mkdir(args.getString("path"))
                    okNone()
                }
                "fsDelete" -> {
                    delete(args.getString("path"), args.optBoolean("recursive", false))
                    okNone()
                }
                "fsRename" -> {
                    rename(args.getString("path"), args.getString("target"), args.optBoolean("overwrite", false))
                    okNone()
                }
                "fsCopy" -> {
                    copy(args.getString("path"), args.getString("target"), args.optBoolean("overwrite", false))
                    okNone()
                }
                "fsReadFile" -> ok(readFile(args.getString("path")))
                "fsSnapshot" -> ok(
                    snapshot(
                        args.getString("path"),
                        args.optInt("maxEntries", 8000),
                    ),
                )
                "fsWriteFile" -> {
                    val created = writeFile(
                        args.getString("path"),
                        args.getString("data"),
                        args.optBoolean("create", true),
                        args.optBoolean("overwrite", true),
                    )
                    ok(JSONObject().put("created", created))
                }
                else -> error("Unknown", "unsupported fs operation: $op")
            }
        } catch (e: FsException) {
            error(e.code, e.message ?: e.code)
        } catch (e: Throwable) {
            error("Unknown", e.message ?: e.javaClass.simpleName)
        }
    }

    private fun ok(value: Any?): String {
        val json = JSONObject().put("ok", true)
        if (value != null) {
            json.put("value", value)
        }
        return json.toString()
    }

    private fun okNone(): String = ok(null)

    private fun error(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()

    private class FsException(val code: String, message: String) : Exception(message)

    /** Resolve the path canonically and reject anything outside the workspace root. */
    private fun resolve(rawPath: String): File {
        val file = try {
            File(rawPath).canonicalFile
        } catch (e: IOException) {
            throw FsException("Unknown", "cannot resolve path: ${e.message}")
        }
        val path = file.toPath()
        if (path != root && !path.startsWith(root)) {
            throw FsException("NoPermissions", "path outside workspace: $rawPath")
        }
        return file
    }

    private fun stat(rawPath: String): JSONObject {
        val file = resolve(rawPath)
        if (!file.exists()) {
            throw FsException("EntryNotFound", "not found: $rawPath")
        }
        val isDirectory = file.isDirectory
        val modified = file.lastModified()
        return JSONObject()
            .put("kind", if (isDirectory) "directory" else "file")
            .put("mtime", modified)
            .put("ctime", modified)
            .put("size", if (isDirectory) 0L else file.length())
    }

    private fun readdir(rawPath: String): JSONArray {
        val file = resolve(rawPath)
        if (!file.exists()) {
            throw FsException("EntryNotFound", "not found: $rawPath")
        }
        if (!file.isDirectory) {
            throw FsException("EntryNotADirectory", "not a directory: $rawPath")
        }
        val children = file.listFiles() ?: throw FsException("Unavailable", "cannot list directory: $rawPath")
        val result = JSONArray()
        for (child in children.sortedBy { it.name }) {
            result.put(
                JSONObject()
                    .put("name", child.name)
                    .put("kind", if (child.isDirectory) "directory" else "file"),
            )
        }
        return result
    }

    private fun mkdir(rawPath: String) {
        val file = resolve(rawPath)
        if (file.exists()) {
            throw FsException("EntryExists", "already exists: $rawPath")
        }
        val parent = file.parentFile ?: throw FsException("EntryNotFound", "parent directory not found: $rawPath")
        if (!parent.isDirectory) {
            throw FsException("EntryNotFound", "parent directory not found: $rawPath")
        }
        if (!file.mkdir() && !file.isDirectory) {
            throw FsException("Unknown", "cannot create directory: $rawPath")
        }
    }

    private fun delete(rawPath: String, recursive: Boolean) {
        val file = resolve(rawPath)
        if (file.toPath() == root) {
            throw FsException("NoPermissions", "cannot delete workspace root")
        }
        if (!file.exists()) {
            throw FsException("EntryNotFound", "not found: $rawPath")
        }
        try {
            if (file.isDirectory) {
                if (!recursive) {
                    val children = file.list()
                    if (children != null && children.isNotEmpty()) {
                        throw FsException("EntryIsADirectory", "directory not empty: $rawPath")
                    }
                    Files.delete(file.toPath())
                } else {
                    deleteTree(file.toPath())
                }
            } else {
                Files.delete(file.toPath())
            }
        } catch (e: FsException) {
            throw e
        } catch (e: IOException) {
            throw mapIo(e, "delete failed: $rawPath")
        }
    }

    private fun deleteTree(path: Path) {
        Files.walkFileTree(path, object : SimpleFileVisitor<Path>() {
            override fun visitFile(file: Path, attrs: BasicFileAttributes): FileVisitResult {
                Files.delete(file)
                return FileVisitResult.CONTINUE
            }

            override fun postVisitDirectory(dir: Path, exc: IOException?): FileVisitResult {
                if (exc != null) throw exc
                Files.delete(dir)
                return FileVisitResult.CONTINUE
            }
        })
    }

    private fun deleteTreeOrFile(file: File) {
        if (file.isDirectory) deleteTree(file.toPath()) else Files.delete(file.toPath())
    }

    private fun rename(rawPath: String, rawTarget: String, overwrite: Boolean) {
        val from = resolve(rawPath)
        val to = resolve(rawTarget)
        if (from.toPath() == to.toPath()) return
        if (from.toPath() == root) {
            throw FsException("NoPermissions", "cannot move workspace root")
        }
        if (!from.exists()) {
            throw FsException("EntryNotFound", "not found: $rawPath")
        }
        val parent = to.parentFile ?: throw FsException("EntryNotFound", "target parent not found: $rawTarget")
        if (!parent.isDirectory) {
            throw FsException("EntryNotFound", "target parent not found: $rawTarget")
        }
        if (from.isDirectory && to.toPath().startsWith(from.toPath())) {
            throw FsException("NoPermissions", "cannot move directory into itself")
        }
        if (to.exists()) {
            if (!overwrite) {
                throw FsException("EntryExists", "already exists: $rawTarget")
            }
            deleteTreeOrFile(to)
        }
        try {
            Files.move(from.toPath(), to.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
        } catch (_: Exception) {
            try {
                Files.move(from.toPath(), to.toPath(), StandardCopyOption.REPLACE_EXISTING)
            } catch (e: Exception) {
                // Some Android FUSE mounts reject rename; fall back to copy + delete.
                try {
                    copyTree(from.toPath(), to.toPath())
                    if (from.isDirectory) deleteTree(from.toPath()) else Files.delete(from.toPath())
                } catch (e2: Exception) {
                    throw mapIo(e2, "rename failed: $rawPath -> $rawTarget")
                }
            }
        }
    }

    private fun copy(rawPath: String, rawTarget: String, overwrite: Boolean) {
        val from = resolve(rawPath)
        val to = resolve(rawTarget)
        if (!from.exists()) {
            throw FsException("EntryNotFound", "not found: $rawPath")
        }
        if (from.toPath() == to.toPath()) return
        if (from.isDirectory && to.toPath().startsWith(from.toPath())) {
            throw FsException("NoPermissions", "cannot copy directory into itself")
        }
        val parent = to.parentFile ?: throw FsException("EntryNotFound", "target parent not found: $rawTarget")
        if (!parent.isDirectory) {
            throw FsException("EntryNotFound", "target parent not found: $rawTarget")
        }
        if (to.exists()) {
            if (!overwrite) {
                throw FsException("EntryExists", "already exists: $rawTarget")
            }
            deleteTreeOrFile(to)
        }
        try {
            copyTree(from.toPath(), to.toPath())
        } catch (e: FsException) {
            throw e
        } catch (e: Exception) {
            throw mapIo(e, "copy failed: $rawPath -> $rawTarget")
        }
    }

    private fun copyTree(source: Path, target: Path) {
        Files.walkFileTree(source, object : SimpleFileVisitor<Path>() {
            override fun preVisitDirectory(dir: Path, attrs: BasicFileAttributes): FileVisitResult {
                val dest = target.resolve(source.relativize(dir))
                Files.createDirectories(dest)
                return FileVisitResult.CONTINUE
            }

            override fun visitFile(file: Path, attrs: BasicFileAttributes): FileVisitResult {
                val dest = target.resolve(source.relativize(file))
                dest.parent?.let { Files.createDirectories(it) }
                Files.copy(file, dest, StandardCopyOption.REPLACE_EXISTING)
                return FileVisitResult.CONTINUE
            }
        })
    }

    private fun snapshot(rawPath: String, maxEntries: Int): JSONObject {
        val dir = resolve(rawPath)
        if (!dir.exists()) {
            throw FsException("EntryNotFound", "not found: $rawPath")
        }
        if (!dir.isDirectory) {
            throw FsException("EntryNotADirectory", "not a directory: $rawPath")
        }
        val base = dir.toPath()
        val entries = JSONArray()
        val limit = maxEntries.coerceIn(1, MAX_SNAPSHOT_ENTRIES)
        var truncated = false
        Files.walkFileTree(base, object : SimpleFileVisitor<Path>() {
            override fun preVisitDirectory(subject: Path, attrs: BasicFileAttributes): FileVisitResult {
                if (subject == base) {
                    return FileVisitResult.CONTINUE
                }
                if (attrs.isSymbolicLink) {
                    return FileVisitResult.SKIP_SUBTREE
                }
                val name = subject.fileName?.toString() ?: ""
                if (name in SNAPSHOT_SKIP_DIRS) {
                    return FileVisitResult.SKIP_SUBTREE
                }
                if (entries.length() >= limit) {
                    truncated = true
                    return FileVisitResult.TERMINATE
                }
                entries.put(snapshotEntry(base, subject, true, attrs))
                return FileVisitResult.CONTINUE
            }

            override fun visitFile(subject: Path, attrs: BasicFileAttributes): FileVisitResult {
                if (attrs.isSymbolicLink) {
                    return FileVisitResult.CONTINUE
                }
                if (entries.length() >= limit) {
                    truncated = true
                    return FileVisitResult.TERMINATE
                }
                entries.put(snapshotEntry(base, subject, false, attrs))
                return FileVisitResult.CONTINUE
            }

            override fun visitFileFailed(subject: Path, exc: IOException): FileVisitResult =
                FileVisitResult.CONTINUE
        })
        return JSONObject().put("entries", entries).put("truncated", truncated)
    }

    private fun snapshotEntry(base: Path, subject: Path, isDirectory: Boolean, attrs: BasicFileAttributes): JSONObject {
        val relative = base.relativize(subject).toString().replace(File.separatorChar, '/')
        return JSONObject()
            .put("path", relative)
            .put("kind", if (isDirectory) "directory" else "file")
            .put("mtime", attrs.lastModifiedTime().toMillis())
            .put("size", if (isDirectory) 0L else attrs.size())
    }

    private fun readFile(rawPath: String): String {
        val file = resolve(rawPath)
        if (!file.exists()) {
            throw FsException("EntryNotFound", "not found: $rawPath")
        }
        if (file.isDirectory) {
            throw FsException("EntryIsADirectory", "is a directory: $rawPath")
        }
        if (file.length() > MAX_FILE_BYTES) {
            throw FsException("EntryTooLarge", "file too large: $rawPath")
        }
        return try {
            Base64.encodeToString(file.readBytes(), Base64.NO_WRAP)
        } catch (e: IOException) {
            throw mapIo(e, "read failed: $rawPath")
        }
    }

    private fun writeFile(rawPath: String, encoded: String, create: Boolean, overwrite: Boolean): Boolean {
        val data = try {
            Base64.decode(encoded, Base64.DEFAULT)
        } catch (_: IllegalArgumentException) {
            throw FsException("Unknown", "invalid base64 payload")
        }
        if (data.size > MAX_FILE_BYTES) {
            throw FsException("EntryTooLarge", "payload too large")
        }
        val file = resolve(rawPath)
        if (file.toPath() == root) {
            throw FsException("NoPermissions", "cannot write workspace root")
        }
        val exists = file.exists()
        if (exists && file.isDirectory) {
            throw FsException("EntryIsADirectory", "is a directory: $rawPath")
        }
        if (!exists && !create) {
            throw FsException("EntryNotFound", "not found: $rawPath")
        }
        if (exists && !overwrite) {
            throw FsException("EntryExists", "already exists: $rawPath")
        }
        val parent = file.parentFile ?: throw FsException("EntryNotFound", "parent directory not found: $rawPath")
        if (!parent.isDirectory) {
            throw FsException("EntryNotFound", "parent directory not found: $rawPath")
        }
        val temp = File(parent, ".${file.name}.vsdroid-${UUID.randomUUID()}.tmp")
        try {
            temp.outputStream().use { out ->
                out.write(data)
                out.flush()
                out.fd.sync()
            }
            try {
                Files.move(temp.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
            } catch (_: Exception) {
                Files.move(temp.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING)
            }
        } catch (e: IOException) {
            throw mapIo(e, "write failed: $rawPath")
        } finally {
            temp.delete()
        }
        return !exists
    }

    private fun mapIo(e: Throwable, fallback: String): FsException {
        val message = e.message ?: e.javaClass.simpleName
        val lower = message.lowercase()
        val code = when {
            lower.contains("no space left") || lower.contains("enospc") || lower.contains("disk full") -> "EntryExceedsStorageQuota"
            lower.contains("permission denied") || lower.contains("eacces") || lower.contains("eperm") || lower.contains("erofs") -> "NoPermissions"
            e is java.nio.file.NoSuchFileException || lower.contains("enoent") -> "EntryNotFound"
            e is java.nio.file.FileAlreadyExistsException || lower.contains("eexist") -> "EntryExists"
            e is java.nio.file.NotDirectoryException || lower.contains("enotdir") -> "EntryNotADirectory"
            e is java.nio.file.DirectoryNotEmptyException -> "EntryIsADirectory"
            else -> "Unknown"
        }
        return FsException(code, "$fallback: $message")
    }

    private companion object {
        const val MAX_FILE_BYTES = 64 * 1024 * 1024
        const val MAX_SNAPSHOT_ENTRIES = 20000
        val SNAPSHOT_SKIP_DIRS = setOf(".git", "node_modules", ".gradle", ".build")
    }
}
