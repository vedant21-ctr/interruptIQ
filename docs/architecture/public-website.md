# Public Website Architecture

## Routing Separation

- **Public Marketing & Information (`PublicLayout`):** `/`, `/features`, `/how-it-works`, `/integrations`, `/privacy`, `/security`, `/faq`.
- **Public Auth & Recovery:** `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`.
- **Authenticated Workspace (`AppShell` under `RequireAuth`):** `/app`, `/app/onboarding`, `/app/inbox`, `/app/focus`, `/app/timeline`, `/app/insights`, `/app/replay`, `/app/policies`, `/app/integrations`, `/app/settings`.
- **Backward Compatibility:** Bookmarked Phase 4 paths (`/inbox`, `/focus`, `/timeline`, `/insights`, `/replay`, `/policies`, `/settings`, `/onboarding`) redirect cleanly to `/app/*`.

## SEO & Indexing

- `apps/web/public/robots.txt` allows public pages and disallows `/app/`, `/api/`, and auth recovery routes.
- `apps/web/public/sitemap.xml` lists all public pages.
- `usePageMeta` sets per-route `<title>`, `<meta name="description">`, Open Graph metadata, canonical links (`VITE_CANONICAL_BASE_URL` or origin), and `noindex,nofollow` on `/app/*` and auth routes.
