# NutriX RAG — Frontend

Next.js (App Router) chat interface for the NutriX RAG backend.

## Run locally

```bash
cd frontend
npm install
cp .env.example .env.local      # point NEXT_PUBLIC_API_URL at the backend
npm run dev                     # http://localhost:3000
```

The backend must be running (see the root README) and must list this origin
in `CORS_ORIGINS`.

## Structure

| Path | Purpose |
|---|---|
| `src/app/` | Root layout and the single chat page |
| `src/components/chat/` | Question input, answer card, loading / error / empty states |
| `src/components/results/` | Retrieved USDA records shown under each answer |
| `src/services/api.js` | The only place that talks to the backend (`POST /api/query`) |
| `src/lib/utils.js` | Nutrient labels/units for all 25 nutrients, key normalisation, formatting |

## Behaviour

* Sends the question plus the last five questions of the conversation
  (`history`), so the backend can resolve follow-ups like "What about iron?".
  When it does, the question is shown with "Interpreted as: …".
* The answer card says how the answer was produced (`answer_source`):
  computed from USDA records, AI explanation checked against the records,
  retrieved values only, or no matching records.
* Questions are limited to 500 characters (the backend limit); requests time
  out after 35 s with a clear message.

## Deploy (Vercel)

Set the project root to `frontend/` and add `NEXT_PUBLIC_API_URL` as an
environment variable. Add the Vercel URL to the backend's `CORS_ORIGINS`.
