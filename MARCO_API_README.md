# Marco API

Marco API is a private-key authenticated API gateway for Marco Assistant.

## Endpoints

- `GET /api/health` — public health check.
- `POST /api/v1/chat` — authenticated chat completion.

Example request:

```json
{
  "messages": [
    { "role": "system", "content": "Reply only in Hindi." },
    { "role": "user", "content": "Namaste Marco" }
  ]
}
```

Send the API key as `Authorization: Bearer YOUR_MARCO_API_KEY`.
Successful response contains `text`, `provider`, `model`, and `fallbackUsed`.

## Provider fallback

The gateway tries providers in `AI_PROVIDER_ORDER`. Only configured providers can respond.
Supported providers: Groq, Gemini, OpenAI, and an optional self-hosted OpenAI-compatible endpoint.

## Deploy

1. Import this repository into Vercel.
2. Add environment variables from `.env.example` in Vercel Project Settings. Never add real keys to GitHub or the Android app.
3. Deploy and test `/api/health`.
4. Test `POST /api/v1/chat` with the bearer key.
5. Put only the Marco API base URL and a revocable client credential in Marco Assistant. Prefer per-device keys in a later hardening step.

## Self-hosted model phase

Vercel Functions are the gateway, not the GPU/model host. For a self-hosted model, run an OpenAI-compatible inference server (for example, vLLM or Ollama on suitable hardware) separately, then set `SELF_HOSTED_BASE_URL`, `SELF_HOSTED_MODEL`, and optionally `SELF_HOSTED_API_KEY`.

## Security notes

- Provider keys remain server-side in Vercel environment variables.
- Do not commit `.env.local`, provider keys, or the Marco API master key.
- Current first version authenticates requests but does not yet include persistent per-user quotas, billing, or database-backed rate limiting.
