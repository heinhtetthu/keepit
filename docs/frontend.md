# Frontend

## Stack

- React 18
- TypeScript
- Vite
- Tailwind CSS
- TanStack Query
- React Router
- Zustand (auth state)
- i18next (see [translation.md](translation.md))

## Structure

```
apps/web/
├── src/
│   ├── components/    # UI components
│   │   ├── ui/        # Base UI primitives
│   │   ├── collab/    # Comments, mentions and tasks
│   │   ├── AddRecords.tsx # One record, or several at once on types with bulk add on
│   │   ├── DynamicForm.tsx
│   │   ├── DynamicTable.tsx
│   │   └── Layout.tsx
│   ├── pages/         # Route pages
│   ├── store/         # Zustand stores
│   ├── lib/           # API client, utils
│   ├── i18n/          # Translations and languages
│   └── types/         # TypeScript types
├── public/
└── package.json
```

## Loading, errors and shortcuts

* `components/Progress.tsx`: `TopProgress` (thin bar while a page's code, a first load of data or a save is in flight; it waits 120 ms so fast answers never flash), `PageLoader` (skeleton inside the frame while a page downloads), `AppLoader` (first screen), `Spinner`, and `lazyPage()`. Use `lazyPage()` instead of `React.lazy` for pages: it feeds the progress bar and retries a failed download once.
* `index.html` shows a small loading bar until the code arrives.
* `<Button loading={mutation.isPending}>` shows a spinner and blocks double clicks.
* `ErrorBoundary` catches a page crash (the sidebar stays usable); `ConnectionBanner` shows when the browser is offline or the API cannot be reached; a stale build after a deploy reloads once (`vite:preloadError` in `main.tsx`).
* `pages/NotFound.tsx`: the 404 page, with the address, Go back, and links to the pages the person can open. It answers unknown addresses *and* every page, settings section or item the person may not open (`RequirePermission`, `Platform`, `Settings`), in the same words, so it never says what exists. Never write a separate "no access" message. Item pages use `ItemUnavailable`: 404 when the item is missing or not theirs, *Try again* when loading failed.
* Shortcuts: `C` opens the Create menu (not while typing in a field), ⌘K / Ctrl K opens search.

## Running Locally

```bash
cd apps/web
npm install
npm run dev
```

The dev server proxies `/api` to the backend at `http://localhost:8000`.
