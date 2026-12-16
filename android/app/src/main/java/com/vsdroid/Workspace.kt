package com.vsdroid

import android.content.Context
import java.io.File

/** Prepara el workspace por defecto en el almacenamiento privado de la app. */
object Workspace {
    fun prepare(context: Context): File {
        val base = context.getExternalFilesDir(null) ?: context.filesDir
        val root = File(base, "workspace")
        if (!root.exists() && !root.mkdirs()) return root
        if (root.list().isNullOrEmpty()) {
            try {
                val src = File(root, "src")
                src.mkdirs()
                File(root, "welcome.md").writeText(WELCOME)
                File(src, "main.rs").writeText(SAMPLE_RUST)
            } catch (_: Exception) {
                // El workspace de ejemplo es opcional; la UI mostrará lo que exista.
            }
        }
        return root
    }

    private val WELCOME = """
        # vsdroid

        Editor Android con frontend TypeScript y núcleo Rust. Sin extensiones.

        - **Files**: explora y abre archivos del workspace.
        - **Search**: búsqueda literal o regex; toca un resultado para saltar a la línea.
        - **Guardar**: escribe de forma atómica a través del núcleo Rust.

        Este workspace vive en el almacenamiento privado de la app.
    """.trimIndent() + "\n"

    private val SAMPLE_RUST = """
        // Archivo de ejemplo del workspace de vsdroid.
        fn main() {
            let core = "vsdroid-core";
            println!("hola desde {core}");
        }
    """.trimIndent() + "\n"
}
