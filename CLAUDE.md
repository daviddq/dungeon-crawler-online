# Dungeon Crawler Online

The Obsidian vault in `docs/` and the code are the source of truth for this project.

- Before working on a feature, read `docs/README.md` and the notes it links for the area you touch. Start with `docs/10-Vision/current-state.md` and `docs/10-Vision/roadmap.md`.
- Follow `docs/50-Operations/conventions.md`:
  - work on `main`;
  - make small commits with no co-author line;
  - ask before pushing;
  - write docs in English.
- Keep the vault in sync with the code, in the same commit:
  - update the notes a change affects;
  - add an ADR for new decisions;
  - add a session note to `docs/60-History/` at the end of a work session.
- Rules live in `packages/shared` and must stay free of DOM and Node. Rule changes come with a test.
- Before committing, `npm run build` and `npm test` must pass.
- This is a personal project: no company resources. Deployment is described in `docs/50-Operations/deployment.md`.
