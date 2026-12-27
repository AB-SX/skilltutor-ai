# Free deployment options for SkillTutor AI

The app = one Node/Fastify server (API + static web client) + object storage for videos.
Everything below has a usable free tier for a beta/demo.

## Backend + web client (single service, easiest)
| Platform | Free tier | Notes |
|---|---|---|
| **Render** | free web service (spins down after 15 min idle) | easiest: connect GitHub repo, env var SARVAM_API_KEY, auto HTTPS |
| **Railway** | $5 free credit/month | good for always-on demo; add a tiny Postgres on same account |
| **Fly.io** | 3 shared-cpu-1x 256MB VMs free | best for low-latency India (has Chennai region, `maa`) |
| **Koyeb** | 1 free web service | simple, repo-connected deploys |
| **Oracle Cloud (Always Free)** | 2 AMD VMs free forever | most generous Always Free tier; needs a VM + manual setup, region ap-mumbai-1 for India latency |

## Vercel (web client, API and videos)
`vercel.json` and `api/index.ts` run the Fastify server as a Vercel Function. The lesson videos go to Vercel Blob.

1. Import the GitHub repo at vercel.com/new. Under Environment Variables add `SARVAM_API_KEY`, `BASIC_AUTH_USER`,
   `BASIC_AUTH_PASS` and `DAILY_SPEND_LIMIT_INR`.
2. In the Vercel dashboard open Storage and create a **Blob** store with **Public** access (this can't be changed later).
3. Connect the store to the project and tick **Add a read-write token env var to this connection**. Copy
   `BLOB_READ_WRITE_TOKEN` into your local `.env`. Never commit it.
4. Run `npm run video:upload`, then commit `config/videos.json` and push. Repeat after re-rendering a video.
   For a different store, reset `config/videos.json` to `{}` first.

Good to know:
- Anyone who has a video's address can watch it. Basic auth covers the API, not the page files or the videos.
- The free Hobby plan includes 1 GB of Blob storage and 10 GB of video traffic a month (about 2,700 full lesson views).
  Above that, Blob is blocked for 30 days rather than billed.
- Chat memory and submissions are still per instance.

## Daily quotas

Connect Upstash Redis to Production and Preview before deploying. Supply `KV_REST_API_URL` and the server-side write token `KV_REST_API_TOKEN` (or the `UPSTASH_REDIS_REST_*` equivalents). Never expose these values to browser code. The same database shares the budget between deployments, including previews. Check `/api/spend` for `storage` equal to `redis`. The first Redis day starts at zero because historical instance totals cannot be combined reliably.

- Site budget follows `DAILY_SPEND_LIMIT_INR` (₹50 fallback). Browser and public IP limits default to ₹15 and ₹60 via `USER_DAILY_LIMIT_INR` and `NETWORK_DAILY_LIMIT_INR`. Set the latter with shared classroom networks in mind. A user who changes browsers or networks can have more than one identity.
- The counter stores daily pseudonymous keys and integer millionths of a rupee. A Redis script checks all three limits before reserving funds. Chat and Prism settle reported usage. Audio input reserves a 30-second clip and speech and translation charge by character. This estimates provider charges. Unknown outcomes can retain reservations, and unexpectedly high token usage can exceed an estimate. Keep provider-side spending controls enabled.
- A new day starts at midnight in `SPEND_TZ` (default Asia/Kolkata). Old counters expire one hour later to allow pending settlements. Each budget error includes the reset time. An unavailable meter blocks new paid operations while prebuilt videos remain available.
- Local development without Redis uses `SPEND_FILE` for one process only. CLI jobs have no learner identity. Production and Vercel never fall back to that file.

## Frontend separately (if you split later)
- **Vercel** / **Netlify** / **Cloudflare Pages** — free static hosting with GitHub integration; point API calls at the backend URL (CORS needed).

## Database / storage
- **Supabase** — free Postgres (500 MB) + storage (1 GB) + auth; replaces the in-memory seed for real users.
- **Cloudflare R2** — free 10 GB/month object storage, zero egress fees (best for lesson videos; S3-compatible).
- **Neon** — free serverless Postgres (0.5 GB).

## Mobile app later
- **Expo EAS** — free tier builds for iOS/Android from the same React codebase.

## Recommended free stack for the beta
Render (or Fly.io Chennai) for the Fastify server · Supabase free Postgres · Cloudflare R2 for videos · Vercel if you split the web client. Set SARVAM_API_KEY as a platform secret, never in the repo.
