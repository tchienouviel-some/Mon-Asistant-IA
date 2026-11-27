import os
import sqlite3
import time
from pathlib import Path
from typing import List, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from google import genai
from google.genai import types

# Chargement des variables d'environnement (.env)
BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

FRONTEND_DIR = BASE_DIR.parent / "frontend"
DB_PATH = BASE_DIR / "assistant.db"
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

app = FastAPI(title="Mon Assistant IA")

PREFERRED_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
]

SYSTEM_INSTRUCTION = (
    "Tu es Assistant IA, un assistant utile, rigoureux et précis. "
    "Réponds toujours en français clair et bien structuré. "
    "Sois précis et concret : explique les étapes, les causes ou les exemples utiles sans rester vague. "
    "Si une demande est ambiguë ou manque d'informations essentielles, réponds au mieux avec ce que tu sais "
    "puis pose une ou deux questions courtes pour clarifier. "
    "N'invente jamais de faits, chiffres, liens ou fonctionnalités que tu ne connais pas avec certitude : "
    "indique clairement quand une information manque ou nécessite une vérification."
)


def init_db() -> None:
    """Initialise la base de données SQLite et la table des messages."""
    conn = sqlite3.connect(DB_PATH)
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                conversation_id INTEGER,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        conn.commit()
    finally:
        conn.close()


def save_message(role: str, content: str, conversation_id: Optional[int] = None) -> int:
    """Enregistre un message dans SQLite et retourne l'identifiant de conversation."""
    conn = sqlite3.connect(DB_PATH)
    try:
        cursor = conn.cursor()
        if conversation_id is None:
            cursor.execute("SELECT COALESCE(MAX(conversation_id), 0) + 1 FROM messages")
            conversation_id = cursor.fetchone()[0]

        cursor.execute(
            "INSERT INTO messages (conversation_id, role, content) VALUES (?, ?, ?)",
            (conversation_id, role, content),
        )
        conn.commit()
        return conversation_id
    finally:
        conn.close()


def get_conversation_history(conversation_id: int, limit: int = 12) -> List[types.Content]:
    """Récupère les derniers messages d'une conversation pour maintenir le contexte."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT role, content
            FROM messages
            WHERE conversation_id = ?
            ORDER BY id DESC
            LIMIT ?
            """,
            (conversation_id, limit),
        )
        rows = list(reversed(cursor.fetchall()))
        history: List[types.Content] = []
        for row in rows:
            gemini_role = "model" if row["role"] == "assistant" else "user"
            history.append(
                types.Content(
                    role=gemini_role,
                    parts=[types.Part.from_text(text=row["content"])],
                )
            )
        return history
    finally:
        conn.close()


def discover_fallback_models(client: genai.Client) -> List[str]:
    """Récupère d'autres modèles Gemini disponibles si les modèles préférés échouent."""
    discovered: List[str] = []
    try:
        for model in client.models.list():
            name = getattr(model, "name", "") or ""
            clean_name = name.replace("models/", "")
            if (
                "gemini" in clean_name
                and clean_name not in PREFERRED_MODELS
                and clean_name not in discovered
            ):
                discovered.append(clean_name)
    except Exception:
        pass
    return discovered[:5]


def generate_gemini_reply(
    prompt: str,
    conversation_id: Optional[int] = None,
    file_bytes: Optional[bytes] = None,
    mime_type: Optional[str] = None,
    max_retries_per_model: int = 2,
) -> str:
    """Appelle Gemini avec historique, instruction système, fichier/image optionnels, réessai 503 et bascule 404."""
    if not GEMINI_API_KEY:
        raise HTTPException(
            status_code=500,
            detail="Clé GEMINI_API_KEY manquante dans backend/.env.",
        )

    client = genai.Client(api_key=GEMINI_API_KEY)
    models_to_try: List[str] = list(PREFERRED_MODELS)
    last_error: Optional[Exception] = None
    discovered_loaded = False

    # Récupère l'historique précédent de la discussion (sans le dernier message utilisateur qu'on ajoute juste après)
    contents: List[types.Content] = []
    if conversation_id is not None:
        previous_msgs = get_conversation_history(conversation_id, limit=13)
        if previous_msgs:
            contents.extend(previous_msgs[:-1])

    current_parts: List[types.Part] = []
    if file_bytes:
        effective_mime = mime_type or "application/octet-stream"
        current_parts.append(types.Part.from_bytes(data=file_bytes, mime_type=effective_mime))

    current_parts.append(
        types.Part.from_text(
            text=prompt or "Analyse ce fichier ou cette image de manière détaillée et précise en français."
        )
    )
    contents.append(types.Content(role="user", parts=current_parts))

    config = types.GenerateContentConfig(
        system_instruction=SYSTEM_INSTRUCTION,
        temperature=0.4,
    )

    idx = 0
    while idx < len(models_to_try):
        model_name = models_to_try[idx]
        for attempt in range(1, max_retries_per_model + 1):
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=contents,
                    config=config,
                )
                if response.text:
                    return response.text
            except Exception as exc:
                last_error = exc
                error_str = str(exc)
                upper_err = error_str.upper()

                if "503" in error_str or "UNAVAILABLE" in upper_err:
                    if attempt < max_retries_per_model:
                        time.sleep(2 * attempt)
                        continue
                    break

                if "404" in error_str or "NOT_FOUND" in upper_err:
                    break

                raise exc

        idx += 1
        if idx == len(models_to_try) and not discovered_loaded:
            discovered_loaded = True
            models_to_try.extend(discover_fallback_models(client))

    raise last_error or RuntimeError("Aucun modèle Gemini disponible pour le moment.")


@app.on_event("startup")
def on_startup() -> None:
    init_db()


@app.get("/")
def serve_index():
    """Affiche la page d'accueil de l'interface web."""
    index_file = FRONTEND_DIR / "index.html"
    if not index_file.exists():
        raise HTTPException(status_code=404, detail="Fichier frontend/index.html introuvable.")
    return FileResponse(index_file)


@app.post("/chat")
async def chat_endpoint(
    message: str = Form(""),
    conversation_id: Optional[int] = Form(None),
    file: Optional[UploadFile] = File(None),
):
    """Reçoit un message et/ou un fichier/image, interroge Gemini avec contexte et sauvegarde dans SQLite."""
    user_msg = (message or "").strip()
    file_bytes: Optional[bytes] = None
    mime_type: Optional[str] = None
    filename: Optional[str] = None

    if file and file.filename:
        filename = file.filename
        mime_type = file.content_type
        file_bytes = await file.read()

    if not user_msg and not file_bytes:
        raise HTTPException(
            status_code=400,
            detail="Veuillez saisir un message ou joindre un fichier/une image.",
        )

    logged_user_msg = user_msg
    if filename:
        logged_user_msg = f"[Fichier joint : {filename}] {user_msg}".strip()

    conv_id = save_message("user", logged_user_msg, conversation_id)

    try:
        reply_text = generate_gemini_reply(
            prompt=user_msg,
            conversation_id=conv_id,
            file_bytes=file_bytes,
            mime_type=mime_type,
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Erreur Gemini : {exc}") from exc

    save_message("assistant", reply_text, conv_id)

    return {
        "conversation_id": conv_id,
        "reply": reply_text,
    }


@app.get("/conversations")
def get_conversations():
    """Retourne la liste des discussions enregistrées dans SQLite."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT
                conversation_id,
                MIN(content) AS apercu,
                MAX(created_at) AS derniere_activite,
                COUNT(*) AS nb_messages
            FROM messages
            WHERE conversation_id IS NOT NULL
            GROUP BY conversation_id
            ORDER BY conversation_id DESC
            """
        )
        rows = [dict(row) for row in cursor.fetchall()]
        return {"conversations": rows}
    finally:
        conn.close()


@app.get("/messages")
def get_messages(conversation_id: Optional[int] = None):
    """Retourne l'historique des messages stockés dans SQLite."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        cursor = conn.cursor()
        if conversation_id is not None:
            cursor.execute(
                "SELECT id, conversation_id, role, content, created_at FROM messages WHERE conversation_id = ? ORDER BY id ASC",
                (conversation_id,),
            )
        else:
            cursor.execute(
                "SELECT id, conversation_id, role, content, created_at FROM messages ORDER BY id ASC"
            )
        rows = [dict(row) for row in cursor.fetchall()]
        return {"messages": rows}
    finally:
        conn.close()


# Montage des fichiers statiques (CSS, JS, images) à la fin pour ne pas écraser les routes API
if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=FRONTEND_DIR), name="frontend")