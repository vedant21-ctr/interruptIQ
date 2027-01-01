# User Experience & Product Flows

- **Authentication:** Unprefilled login & registration forms with show/hide password toggle, client validation matching bcrypt 72-byte bounds, and `HttpOnly` session cookies.
- **Onboarding (`/onboarding`):** 4-step guided flow (timezone & working hours → attention policy preset → privacy boundaries → integration connection) allowing users to proceed with limited functionality when integrations are not yet connected.
- **Data Honesty:** Every metric clearly distinguishes `OBSERVED`, `INFERRED`, `SIMULATED`, `ESTIMATED`, and `UNAVAILABLE`. Empty states guide users to connect real integrations or expand date ranges rather than showing synthetic demo data.
- **Keyboard Navigation:** Global `Cmd/Ctrl + K` Command Palette jumps to any route, switches themes, and searches authorized event metadata.
