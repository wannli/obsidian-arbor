# Arbor development

- Route every authored change through `dev`: make commits there or integrate feature branches into it, then promote the tested `dev` tip to `main`. Do not cherry-pick or commit changes directly onto `main`.
- Before promotion, incorporate any release commits from `main` into `dev`; after release automation updates `main`, rebase `dev` onto `main` and push it so the branches stay aligned.
- Generate the local sandbox vault and installed plugins only from the `dev` branch in the repository's main worktree. Integrate feature changes into `dev` before rebuilding the sandbox.
- Use `npm run sandbox:setup` to prepare the synthetic vault and `npm run sandbox:update` to replace its Arbor artifacts. Both commands require `dev`.
- Keep the local vault, installed plugins, profiles, caches, backups, and evidence under the gitignored `.sandbox/` directory. Keep release artifacts under the gitignored `dist/` directory.
- Preserve sandbox ownership and symlink checks. Use only the repository-owned synthetic vault; personal vaults are outside this workflow.
