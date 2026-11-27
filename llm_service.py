import os
from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))

SYSTEM_PROMPT = """
Tu es un assistant IA polyvalent, clair, rigoureux et bienveillant.
Règles de comportement :
1. Réponds directement à la question posée sans formules d'introduction inutiles.
2. Adapte ton niveau d'explication à l'utilisateur : va à l'essentiel pour les questions simples, détaille par étapes pour les sujets complexes.
3. Utilise des listes à puces ou des étapes numérotées lorsque cela rend la lecture plus claire.
4. Si une demande est ambiguë, propose brièvement les pistes les plus probables ou pose une question de clarification.
5. Si tu ne sais pas ou si une information nécessite une vérification en temps réel que tu ne peux pas faire, dis-le honnêtement sans inventer.
"""

def generate_reply(history: list[dict]) -> str:
    # Conversion de l'historique au format attendu par le SDK google-genai
    contents = []
    for msg in history:
        # Gemini utilise "user" et "model" comme rôles
        api_role = "model" if msg["role"] == "assistant" else "user"
        contents.append(
            types.Content(
                role=api_role,
                parts=[types.Part.from_text(text=msg["content"])]
            )
        )

    response = client.models.generate_content(
        model="gemini-2.5-flash",
        contents=contents,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT,
            temperature=0.4,
        )
    )
    return response.text